/*
 * firebase-store.js — the synced storage adapter (Cloud Firestore + email/password sign-in).
 * Same interface as the local store in store.js, plus `auth` for signing in.
 *
 * Firestore layout:
 *   families/{FAMILY_ID}                 { schemaVersion, settings, kids, updatedAt }
 *   families/{FAMILY_ID}/events/{id}     one document per earn / redeem / undo event
 *
 * Why it can't lose stickers: events are only ever ADDED by normal saves. Two devices adding
 * events at the same time just end up with both. Events are only deleted on an explicit
 * replace (importing a backup or removing a kid). Kids and settings are last-write-wins.
 *
 * Keeping reads low (the free plan allows 50,000 a day): every event the board downloads from the server
 * counts as one read, and the history keeps growing. So the board opens from this iPad's saved copy of
 * Firestore when it has one (free), and only the live listener in onChange talks to the server. Firestore
 * resumes that listener where it left off, so reopening within about 30 minutes (say, back from the Game
 * Room) costs only what changed. Only a device with no saved copy downloads the board up front.
 */

const SDK = 'https://www.gstatic.com/firebasejs/12.19.0';
const BATCH_LIMIT = 400;
const LOAD_WAIT_MS = 6000; // after this, open with this device's last copy

// JSON with sorted keys, so the same data always compares equal.
function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}
const sameDoc = (a, b) =>
  stable({ ...a, events: [...a.events].sort((x, y) => (x.id < y.id ? -1 : 1)) }) ===
  stable({ ...b, events: [...b.events].sort((x, y) => (x.id < y.id ? -1 : 1)) });
const byTime = (a, b) => (a.at || '').localeCompare(b.at || '') || (a.id < b.id ? -1 : 1);

/*
 * Firestore's offline cache can get into a broken state on iPad ("INTERNAL ASSERTION FAILED: Unexpected
 * state"), after which nothing syncs until the app restarts. When that happens: restart once; if it happens
 * again straight away, clear this iPad's Firestore cache (the board itself is safe in the cloud) and restart.
 */
const RECOVER_KEY = 'stickerBoard.firestoreRecover';
const isBroken = (err) => /INTERNAL ASSERTION FAILED|Unexpected state/i.test(String(err?.message || err || ''));
let recovering = false;
async function recover(projectId) {
  if (recovering) return;
  let tries = 0;
  try {
    tries = Number(sessionStorage.getItem(RECOVER_KEY)) || 0;
  } catch {}
  if (tries >= 2) return; // already tried both; leave the "can't connect" message up
  recovering = true;
  try {
    sessionStorage.setItem(RECOVER_KEY, String(tries + 1));
  } catch {}
  console.warn('Firestore broke; recovering, step', tries + 1);
  if (tries === 1) {
    try {
      const dbs = (await indexedDB.databases?.()) || [{ name: `firestore/[DEFAULT]/${projectId}/main` }];
      await Promise.all(
        dbs
          .filter((d) => d.name?.startsWith('firestore/'))
          .map((d) => new Promise((res) => {
            const r = indexedDB.deleteDatabase(d.name);
            r.onsuccess = r.onerror = r.onblocked = () => res();
          }))
      );
    } catch {}
  }
  setTimeout(() => location.reload(), 300);
}

/*
 * When an iPad is out of storage space, Firestore can't keep its offline copy ("The quota has been
 * exceeded") and breaks. Then run Firestore from memory instead: syncing still works, and offline the app
 * opens with this device's last copy (the local mirror). Tried again after a few days.
 */
const MEMORY_KEY = 'stickerBoard.firestoreMemoryCache';
const MEMORY_DAYS = 3;
const LOW_SPACE = 10 * 1024 * 1024; // less free than this for the site: don't try the offline copy
const isQuota = (err) => err?.name === 'QuotaExceededError' || /quota/i.test(String(err?.message || err || ''));
function memoryFlagged() {
  for (const s of [() => localStorage, () => sessionStorage]) {
    try {
      const at = Number(s().getItem(MEMORY_KEY));
      if (at && Date.now() - at < MEMORY_DAYS * 864e5) return true;
    } catch {}
  }
  return false;
}
function flagMemory() {
  let saved = false;
  for (const s of [() => localStorage, () => sessionStorage]) {
    try {
      s().setItem(MEMORY_KEY, String(Date.now()));
      saved = true;
    } catch {}
  }
  return saved;
}
async function lowOnSpace() {
  try {
    const { quota, usage } = (await navigator.storage?.estimate?.()) || {};
    return quota > 0 && quota - (usage || 0) < LOW_SPACE;
  } catch {
    return false;
  }
}

/*
 * Some iPads (often ones with Screen Time web filters) never get a live connection to Firestore: nothing
 * arrives from the other devices, with no error. If nothing has come from the server 15 seconds after
 * loading while online, restart using long polling, a plainer connection that gets through. If even that
 * hears nothing, report it (store.disconnected and a 'sync-offline' event) so the app can say so.
 */
const POLL_KEY = 'stickerBoard.firestoreLongPolling';
const POLL_DAYS = 14;
const POLL_TRIED = 'stickerBoard.firestoreLongPollingTried';
function pollFlagged() {
  try {
    const at = Number(localStorage.getItem(POLL_KEY));
    return !!at && Date.now() - at < POLL_DAYS * 864e5;
  } catch {
    return false;
  }
}

export async function createFirebaseStore(config, familyId, { mirror: localMirror, preSync }) {
  const inMemory = memoryFlagged() || (await lowOnSpace());
  const longPoll = pollFlagged();
  let heardServer = false;
  const heard = (snap) => {
    if (snap?.metadata && !snap.metadata.fromCache) heardServer = true;
  };
  let checking = false;
  function checkConnection() {
    if (checking) return;
    checking = true;
    setTimeout(() => {
      if (heardServer || !navigator.onLine) return;
      let tried = false;
      try {
        tried = !!sessionStorage.getItem(POLL_TRIED);
      } catch {}
      if (!longPoll && !tried) {
        try {
          localStorage.setItem(POLL_KEY, String(Date.now()));
          sessionStorage.setItem(POLL_TRIED, '1');
          console.warn('No live connection to Firestore; restarting with long polling');
          location.reload();
          return;
        } catch {}
      }
      store.disconnected = true;
      window.dispatchEvent(new CustomEvent('sync-offline'));
    }, 15000);
  }
  let switching = false;
  const onBroken = (err) => {
    if (isQuota(err) && !inMemory) {
      // Out of space: restart with Firestore in memory (once).
      if (!switching && flagMemory()) {
        switching = true;
        console.warn('Storage is full; restarting with Firestore in memory');
        setTimeout(() => location.reload(), 300);
      }
      return;
    }
    if (isBroken(err)) recover(config.projectId);
  };
  window.addEventListener('error', (e) => onBroken(e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => onBroken(e.reason));
  // Running fine for a minute: forget earlier recovery attempts.
  setTimeout(() => {
    try {
      sessionStorage.removeItem(RECOVER_KEY);
    } catch {}
  }, 60000);

  const [{ initializeApp }, A, F] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);

  const app = initializeApp(config);
  const auth = A.getAuth(app);
  const db = F.initializeFirestore(app, {
    ignoreUndefinedProperties: true, // an empty field must never stop a save
    // Keeps a copy on the device so the board opens and works offline, then syncs later.
    // On an iPad that's out of storage space, keep it in memory instead (see MEMORY_KEY above).
    localCache: inMemory ? F.memoryLocalCache() : F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }),
    ...(longPoll ? { experimentalForceLongPolling: true } : {}),
  });
  if (longPoll) console.info('Firestore is using long polling on this device');
  const familyRef = F.doc(db, 'families', familyId);
  const eventsCol = F.collection(familyRef, 'events');

  let meta = null; // { schemaVersion, settings, kids }
  const events = new Map(); // id -> event, as known in Firestore (including our own pending writes)
  let lastSeen = null; // the last document we loaded, saved or reported

  const current = () => (meta ? { ...meta, events: [...events.values()].sort(byTime) } : null);
  const metaOf = (d) => ({ schemaVersion: d.schemaVersion, settings: d.settings, kids: d.kids });

  async function commitOps(ops) {
    for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
      const batch = F.writeBatch(db);
      ops.slice(i, i + BATCH_LIMIT).forEach((op) => op(batch));
      await batch.commit();
    }
  }

  if (inMemory) console.info('Firestore is running in memory on this device (low storage space)');
  const store = {
    name: 'synced',
    inMemory,
    longPoll,
    disconnected: false,
    remoteEmpty: false,

    auth: {
      /** Resolves with the signed-in user, or null. */
      ready: () =>
        new Promise((resolve) => {
          const stop = A.onAuthStateChanged(auth, (user) => {
            stop();
            resolve(user);
          });
        }),
      get user() {
        return auth.currentUser;
      },
      signIn: (email, password) => A.signInWithEmailAndPassword(auth, email.trim(), password),
      signOut: () => A.signOut(auth),
      sendReset: (email) => A.sendPasswordResetEmail(auth, email.trim()),
    },

    /**
     * Small shared records for playing together, in families/{FAMILY_ID}/live/{name}.
     * Separate from the board, so games can never change stickers or settings.
     */
    live: {
      shared: true,
      // Never throws: if sync is broken on this iPad, errors go to onError (or the returned promise)
      // so a game can still start and play against the robot.
      watch(name, cb, onError) {
        try {
          return F.onSnapshot(
            F.doc(familyRef, 'live', name),
            (snap) => (heard(snap), cb(snap.exists() ? snap.data() : {})),
            (err) => (onBroken(err), onError?.(err))
          );
        } catch (err) {
          onBroken(err);
          setTimeout(() => onError?.(err), 0);
          return () => {};
        }
      },
      async update(name, fields) {
        try {
          return await F.setDoc(F.doc(familyRef, 'live', name), fields, { merge: true });
        } catch (err) {
          onBroken(err);
          throw err;
        }
      },
      async reset(name, rec) {
        try {
          return await F.setDoc(F.doc(familyRef, 'live', name), rec);
        } catch (err) {
          onBroken(err);
          throw err;
        }
      },
    },

    /** The copy saved on this device before syncing was turned on (used for the first upload). */
    localCopy: () => preSync.load(),

    async load() {
      let famSnap, evSnap;
      // This iPad's saved copy first: no reads. The listener in onChange brings anything newer.
      if (!inMemory) {
        try {
          const [f, e] = await Promise.all([F.getDocFromCache(familyRef), F.getDocsFromCache(eventsCol)]);
          if (f.exists() && !e.empty) {
            checkConnection();
            meta = metaOf(f.data());
            events.clear();
            e.forEach((d) => events.set(d.id, d.data()));
            lastSeen = current();
            store.openedFromCache = true;
            return lastSeen;
          }
        } catch {
          // nothing saved on this iPad yet: download it below
        }
      }
      try {
        // Offline, Firestore can take a long time to give up; don't keep the kids waiting.
        const slow = new Promise((_, reject) => setTimeout(() => reject(new Error('Sync is slow to answer')), LOAD_WAIT_MS));
        checkConnection();
        [famSnap, evSnap] = await Promise.race([Promise.all([F.getDoc(familyRef), F.getDocs(eventsCol)]), slow]);
        heard(famSnap);
      } catch (err) {
        // Offline (or very slow): show this device's last copy. Live updates arrive once it reconnects.
        console.warn('Sync unavailable, using this device’s copy', err);
        onBroken(err);
        const mirror = await localMirror.load();
        if (mirror) lastSeen = mirror;
        else store.loadFailed = true; // nothing to show yet: app.js asks to connect instead of starting fresh
        return mirror;
      }
      if (!famSnap.exists()) {
        store.remoteEmpty = true;
        return null;
      }
      meta = metaOf(famSnap.data());
      events.clear();
      evSnap.forEach((d) => events.set(d.id, d.data()));
      lastSeen = current();
      localMirror.save(lastSeen).catch(() => {});
      return lastSeen;
    },

    /**
     * Saves the document. Normally only ADDS events; pass { replace: true } to also delete
     * events that are no longer in the document (import, removing a kid).
     * Returns once queued on this device; Firestore uploads in the background (works offline).
     */
    async save(doc, { replace = false } = {}) {
      localMirror.save(doc).catch(() => {});
      const ops = [];
      const newMeta = metaOf(doc);
      if (!meta || stable(newMeta) !== stable(meta)) {
        meta = newMeta;
        ops.push((b) => b.set(familyRef, { ...newMeta, updatedAt: F.serverTimestamp() }));
      }
      const ids = new Set();
      for (const e of doc.events) {
        ids.add(e.id);
        if (!events.has(e.id)) {
          events.set(e.id, e);
          ops.push((b) => b.set(F.doc(eventsCol, e.id), e));
        }
      }
      if (replace) {
        for (const id of [...events.keys()]) {
          if (!ids.has(id)) {
            events.delete(id);
            ops.push((b) => b.delete(F.doc(eventsCol, id)));
          }
        }
      }
      store.remoteEmpty = false;
      lastSeen = doc;
      if (ops.length)
        commitOps(ops).catch((err) => {
          console.error('Sync write failed', err);
          onBroken(err);
          window.dispatchEvent(new CustomEvent('sync-error', { detail: err })); // app.js shows a message
        });
    },

    /** Calls cb(doc) when another device changes the board. */
    onChange(cb) {
      const emit = () => {
        const doc = current();
        if (!doc || (lastSeen && sameDoc(doc, lastSeen))) return;
        lastSeen = doc;
        localMirror.save(doc).catch(() => {});
        cb(doc);
      };
      const opts = { includeMetadataChanges: true };
      const stopMeta = F.onSnapshot(familyRef, opts, (snap) => {
        heard(snap);
        if (snap.metadata.hasPendingWrites || !snap.exists()) return; // our own write, already applied
        meta = metaOf(snap.data());
        emit();
      }, onBroken);
      const stopEvents = F.onSnapshot(eventsCol, opts, (snap) => {
        heard(snap);
        if (snap.metadata.hasPendingWrites) return;
        events.clear();
        snap.forEach((d) => events.set(d.id, d.data()));
        emit();
      }, onBroken);
      return () => {
        stopMeta();
        stopEvents();
      };
    },
  };
  return store;
}
