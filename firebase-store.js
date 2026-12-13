/*
 * firebase-store.js — the synced storage adapter (Cloud Firestore + email/password sign-in).
 * Same interface as the local store in store.js, plus `auth` for signing in.
 *
 * Firestore layout:
 *   families/{FAMILY_ID}                 { schemaVersion, settings, kids, rev, updatedAt }
 *   families/{FAMILY_ID}/events/{id}     one document per earn / redeem / undo event, plus syncedAt
 *                                        (the server's time it arrived; not part of the board)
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
 *
 * Away longer than that, Firestore charges for the whole history again, every time (it's ~16,000 events, a
 * third of the day's free reads). So the listener only asks for events with a syncedAt after the newest one
 * this iPad has (the "sync mark", kept on this device); the whole history is downloaded only by a device
 * with no saved copy. Events saved by an older version of the app have no syncedAt: each device, the first
 * time it runs this version, stamps its recent ones (HEAL_DAYS) so the others pick them up.
 * Events are never deleted by normal saves; when a save does delete some (importing a backup, removing a
 * kid), it changes `rev` on the family document and lists the deleted ids there (`removed`), and the other
 * devices delete them too. Only if that list is missing (a very big import) do they download everything.
 *
 * A device with no saved copy (new, cleared, or low on space) would still need the whole history. So about
 * once a week (SNAPSHOT_DAYS) a device that is up to date (it holds exactly as many events as the server,
 * checked with a count, ~1 read per 1,000 events) also writes the whole history in a few big documents:
 *   families/{FAMILY_ID}/snapshot/info   { id, parts, count, upTo (newest syncedAt included), rev, madeAt }
 *   families/{FAMILY_ID}/snapshot/p{n}   { of: id, json: '[...events]' }
 * and such a device reads those (about a dozen reads) plus the events newer than upTo, instead of every event.
 */

const SDK = 'https://www.gstatic.com/firebasejs/12.19.0';
const BATCH_LIMIT = 400;
const LOAD_WAIT_MS = 6000; // after this, open with this device's last copy
const HEAL_DAYS = 3; // stamp this device's events from the last few days that have no syncedAt
const MAX_REMOVED = 2000; // list deleted ids on the family document up to this many
const SNAPSHOT_DAYS = 7; // write a new bundled copy of the history this often
const SNAPSHOT_PART_CHARS = 600000; // per document (Firestore allows about 1 MB)
const SNAPSHOT_AFTER_MS = 20000; // wait this long after opening before checking whether one is due
const OVERLAP_MS = 10 * 60e3; // also ask again for events from just before the sync mark
const MARK_KEY = 'stickerBoard.syncMark';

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
  const snapCol = F.collection(familyRef, 'snapshot');
  const snapInfo = F.doc(snapCol, 'info');

  let meta = null; // { schemaVersion, settings, kids }
  const events = new Map(); // id -> event, as known in Firestore (including our own pending writes)
  let lastSeen = null; // the last document we loaded, saved or reported
  let knownRev = null; // the family document's rev, as last seen
  let knownRemoved = null; // { rev, ids }: what that rev deleted
  let unstamped = []; // ids of recent events in this device's copy with no syncedAt (see HEAL_DAYS)

  // The sync mark: { family, at (newest syncedAt seen, ms), full (last whole download, ms), rev,
  //   gone (ids deleted on other devices, still in this device's saved copy) }.
  const readMark = () => {
    try {
      const m = JSON.parse(localStorage.getItem(MARK_KEY));
      return m && m.family === familyId ? m : null;
    } catch {
      return null;
    }
  };
  const saveMark = (m) => {
    try {
      localStorage.setItem(MARK_KEY, JSON.stringify({ ...m, family: familyId }));
    } catch {}
  };
  const eventOf = (d) => {
    const { syncedAt, ...e } = d.data();
    return e;
  };
  const newest = (docs, after = 0) =>
    docs.reduce((n, d) => Math.max(n, d.get('syncedAt')?.toMillis?.() || 0), after);
  const revOf = (d) => d.rev ?? null;
  const famSeen = (d) => {
    knownRev = revOf(d);
    knownRemoved = d.removed || null;
  };
  const findUnstamped = (docs) => {
    const since = new Date(Date.now() - HEAL_DAYS * 864e5).toISOString();
    unstamped = docs.filter((d) => !d.get('syncedAt') && (d.get('at') || '') >= since).map((d) => d.id);
  };

  const current = () => (meta ? { ...meta, events: [...events.values()].sort(byTime) } : null);
  const metaOf = (d) => ({ schemaVersion: d.schemaVersion, settings: d.settings, kids: d.kids });

  // The bundled copy of the history, if there is a current one: { list, upTo }, or null.
  async function readSnapshot() {
    try {
      const info = (await F.getDoc(snapInfo)).data();
      if (!info?.parts || (info.rev ?? null) !== knownRev) return null; // missing, or events deleted since
      const parts = await Promise.all(Array.from({ length: info.parts }, (_, i) => F.getDoc(F.doc(snapCol, `p${i}`))));
      const list = [];
      for (const p of parts) {
        if (p.data()?.of !== info.id) return null; // half of an older copy: don't trust it
        list.push(...JSON.parse(p.data().json));
      }
      return list.length === info.count ? { list, upTo: info.upTo || 0 } : null;
    } catch (err) {
      console.warn('No bundled copy of the history', err);
      return null;
    }
  }

  // About once a week: write the bundled copy, but only from a device that has exactly what the server has.
  let snapshotChecked = false;
  async function maybeWriteSnapshot() {
    if (snapshotChecked) return;
    snapshotChecked = true;
    try {
      const info = (await F.getDoc(snapInfo)).data();
      if (info && (info.rev ?? null) === knownRev && Date.now() - (info.madeAt || 0) < SNAPSHOT_DAYS * 864e5) return;
      const mark = readMark();
      if (!mark) return;
      const onServer = (await F.getCountFromServer(eventsCol)).data().count;
      if (onServer !== events.size) return; // not fully in step with the server right now: leave it to later
      const all = [...events.values()].sort(byTime);
      const parts = [];
      let cur = [];
      let size = 2;
      for (const e of all) {
        const n = JSON.stringify(e).length + 1;
        if (cur.length && size + n > SNAPSHOT_PART_CHARS) {
          parts.push(cur);
          cur = [];
          size = 2;
        }
        cur.push(e);
        size += n;
      }
      if (cur.length) parts.push(cur);
      if (parts.length >= BATCH_LIMIT) return;
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
      const b = F.writeBatch(db); // all at once: a device never sees half of a copy
      parts.forEach((p, i) => b.set(F.doc(snapCol, `p${i}`), { of: id, json: JSON.stringify(p) }));
      b.set(snapInfo, { id, parts: parts.length, count: all.length, upTo: mark.at, rev: knownRev, madeAt: Date.now() });
      await b.commit();
    } catch (err) {
      console.warn('Bundled copy not written', err);
    }
  }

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
            famSeen(f.data());
            events.clear();
            e.forEach((d) => events.set(d.id, eventOf(d)));
            // Deleted on another device: this saved copy can't know, so the mark remembers them.
            (readMark()?.gone || []).forEach((id) => events.delete(id));
            if (!readMark()) {
              // First time with this version: this saved copy is the starting point (no download).
              saveMark({ at: newest(e.docs), full: 0, rev: knownRev });
              findUnstamped(e.docs);
            }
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
        let snap = null;
        [famSnap, snap, evSnap] = await Promise.race([
          (async () => {
            const f = await F.getDoc(familyRef);
            if (!f.exists()) return [f, null, null];
            famSeen(f.data());
            // The bundled copy (a dozen reads) if there's a current one; otherwise every event.
            const s = await readSnapshot();
            return [f, s, s ? null : await F.getDocs(eventsCol)];
          })(),
          slow,
        ]);
        heard(famSnap);
        if (snap) {
          meta = metaOf(famSnap.data());
          events.clear();
          snap.list.forEach((e) => events.set(e.id, e));
          saveMark({ at: snap.upTo, full: 0, rev: knownRev }); // the listener brings anything newer
          lastSeen = current();
          localMirror.save(lastSeen).catch(() => {});
          return lastSeen;
        }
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
      famSeen(famSnap.data());
      events.clear();
      evSnap.forEach((d) => events.set(d.id, eventOf(d)));
      if (!evSnap.metadata.fromCache) saveMark({ at: newest(evSnap.docs), full: Date.now(), rev: knownRev });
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
      const ids = new Set();
      for (const e of doc.events) {
        ids.add(e.id);
        if (!events.has(e.id)) {
          events.set(e.id, e);
          ops.push((b) => b.set(F.doc(eventsCol, e.id), { ...e, syncedAt: F.serverTimestamp() }));
        }
      }
      const deleted = [];
      if (replace) {
        for (const id of [...events.keys()]) {
          if (!ids.has(id)) {
            events.delete(id);
            deleted.push(id);
            ops.push((b) => b.delete(F.doc(eventsCol, id)));
          }
        }
      }
      if (deleted.length) {
        // Tell the other devices which events to delete (they can't see deletions otherwise).
        knownRev = Date.now();
        knownRemoved = deleted.length <= MAX_REMOVED ? { rev: knownRev, ids: deleted } : null;
        const mark = readMark();
        if (mark) saveMark({ ...mark, rev: knownRev });
        // The bundled copy still has them: write a new one once these saves have reached the server.
        snapshotChecked = false;
        setTimeout(() => maybeWriteSnapshot(), SNAPSHOT_AFTER_MS);
      }
      if (deleted.length || !meta || stable(newMeta) !== stable(meta)) {
        meta = newMeta;
        const fam = { ...newMeta, rev: knownRev, updatedAt: F.serverTimestamp() };
        if (knownRemoved) fam.removed = knownRemoved;
        ops.push((b) => b.set(familyRef, fam));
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
      let stopEvents = () => {};
      let mode = null; // 'all': the whole history; 'new': only events after the sync mark

      // The whole history (first time on this device, once a day, or after another device deleted events).
      const listenAll = () => {
        stopEvents();
        mode = 'all';
        stopEvents = F.onSnapshot(eventsCol, opts, (snap) => {
          heard(snap);
          if (snap.metadata.hasPendingWrites) return;
          events.clear();
          snap.forEach((d) => events.set(d.id, eventOf(d)));
          if (!snap.metadata.fromCache) saveMark({ at: newest(snap.docs), full: Date.now(), rev: knownRev });
          emit();
        }, onBroken);
      };
      // Only events that reached the server after the sync mark (this iPad's saved copy has the rest).
      const listenNew = (since) => {
        stopEvents();
        mode = 'new';
        const q = F.query(eventsCol, F.where('syncedAt', '>', F.Timestamp.fromMillis(Math.max(0, since - OVERLAP_MS))));
        stopEvents = F.onSnapshot(q, opts, (snap) => {
          heard(snap);
          for (const c of snap.docChanges()) {
            if (c.type === 'removed') events.delete(c.doc.id);
            else events.set(c.doc.id, eventOf(c.doc));
          }
          if (!snap.metadata.fromCache) {
            const mark = readMark();
            if (mark) saveMark({ ...mark, at: newest(snap.docs, mark.at) });
            if (!snapshotChecked) setTimeout(() => mode === 'new' && maybeWriteSnapshot(), SNAPSHOT_AFTER_MS);
          }
          if (!snap.metadata.hasPendingWrites) emit();
        }, onBroken);
      };

      const stopMeta = F.onSnapshot(familyRef, opts, (snap) => {
        heard(snap);
        if (snap.metadata.hasPendingWrites || !snap.exists()) return; // our own write, already applied
        meta = metaOf(snap.data());
        famSeen(snap.data());
        if (!snap.metadata.fromCache) {
          const mark = readMark();
          if (mode === 'new' && mark && knownRev !== (mark.rev ?? null)) {
            // Events were deleted on another device: delete the same ones here.
            if (knownRemoved?.rev === knownRev) {
              knownRemoved.ids.forEach((id) => events.delete(id));
              saveMark({ ...mark, rev: knownRev, gone: [...new Set([...(mark.gone || []), ...knownRemoved.ids])] });
            } else listenAll(); // too many to list: download everything once
          } else if (mode === 'all' && mark) saveMark({ ...mark, rev: knownRev });
        }
        emit();
      }, onBroken);

      const mark = readMark();
      if (mark) listenNew(mark.at);
      else listenAll(); // no saved copy at all (load() normally downloads it and sets the mark)
      // Stamp recent events saved by the older version, so the other devices get them (writes, no reads).
      if (unstamped.length) {
        const list = unstamped;
        unstamped = [];
        commitOps(list.map((id) => (b) => b.update(F.doc(eventsCol, id), { syncedAt: F.serverTimestamp() }))).catch(
          (err) => console.warn('Could not stamp recent events', err)
        );
      }
      return () => {
        stopMeta();
        stopEvents();
      };
    },
  };
  return store;
}
