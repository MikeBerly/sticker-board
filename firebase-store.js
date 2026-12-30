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
 * replace (importing a backup or removing a kid). Kids and settings are last-write-wins between devices that
 * are in touch with the server. A device that isn't may have an old list of kids, so its changes wait until it
 * hears the server's, and are then put into that one (mergeMeta in model.js).
 *
 * Keeping reads low (the free plan allows 50,000 a day): every event the board downloads from the server
 * counts as one read, and the history keeps growing (~16,000 events, a third of the day's free reads).
 * So each device keeps its own copy of the board (store.js keeps it in IndexedDB) together with the point
 * it's synced up to: `at`, the newest syncedAt (the server's time an event arrived) it has. The board opens
 * from that copy (no reads), and the listener in onChange asks only for events with a later syncedAt.
 * Events saved by an older version of the app have no syncedAt: each device, the first time it runs with
 * syncedAt, stamps its recent ones (HEAL_DAYS) so the others pick them up.
 * Events are never deleted by normal saves; when a save does delete some (importing a backup, removing a
 * kid), it changes `rev` on the family document and lists the deleted ids there (`removed`), and the other
 * devices delete them too. Only if that list is missing (a very big import) do they load everything again.
 *
 * A device with no copy (new, or its storage cleared) needs the whole history. So about once a week
 * (SNAPSHOT_DAYS) a device that is up to date also writes the whole history in a few big documents:
 *   families/{FAMILY_ID}/snapshot/info   { id, parts, count, upTo (newest syncedAt included), rev, madeAt }
 *   families/{FAMILY_ID}/snapshot/p{n}   { of: id, json: '[...events]' }
 * and such a device reads those (about a dozen reads) plus the events newer than upTo, instead of every event.
 *
 * Only ever start the board from the server's own answer (getDocFromServer, getDocsFromServer). Without
 * internet, getDoc and getDocs answer from what happens to be in Firestore's offline cache instead: that made
 * a board with last month's kids and no stickers, and it was then kept as this device's copy.
 *
 * About once a day each device checks that its copy has as many events as the server (a count: about 1 read
 * per 1,000 events). That's also when it writes the bundled copy, if one is due. If the numbers differ, it
 * starts its copy again from the bundled copy (or, with none, from every event: at most every FULL_HOURS).
 */

import { normalize, mergeMeta, kidsInHistory } from './model.js';

const SDK = 'https://www.gstatic.com/firebasejs/12.19.0';
const BATCH_LIMIT = 400;
const LOAD_WAIT_MS = 6000; // no answer from the server in this long: offline, so open with what this device has
const LOAD_MAX_MS = 90000; // the server answered, but downloading the board takes longer than this: give up
const HEAL_DAYS = 45; // stamp this device's events from the last few days that have no syncedAt
const MAX_REMOVED = 2000; // list deleted ids on the family document up to this many
const SNAPSHOT_DAYS = 7; // write a new bundled copy of the history this often
const SNAPSHOT_PART_CHARS = 600000; // per document (Firestore allows about 1 MB)
const CHECK_AFTER_MS = 20000; // once up to date, wait this long before the daily check
const CHECK_HOURS = 20; // check this device's copy against the server about this often
const FIX_HOURS = 12; // start the copy again (if it's wrong) at most this often
const FULL_HOURS = 6; // download every event at most this often (only when there's no bundled copy)
const AUTH_WAIT_MS = 3000; // no word on who is signed in after this long (a very bad connection): open the board anyway
const STALE_AFTER_MS = 8000; // not in touch with the server for this long: say how old the board is
const CLEARED_KEY = 'stickerBoard.syncCleared'; // emptied Firestore's queue once (see createFirebaseStore)
const STALE_KEY = 'stickerBoard.syncStale';
const KIDS_BEFORE_KEY = 'stickerBoard.kidsBefore'; // { [id]: { kid, at } }: kids this device had on its list, and the server's no longer has
const RETRY_MS = 15000; // nothing to show yet: try to get the board again this often
const OVERLAP_MS = 10 * 60e3; // also ask again for events from just before the sync point
const CHECK_KEY = 'stickerBoard.syncCheck'; // { family, at (last check), fixAt, wholeAt (last download of every event) }
const FIX_ONCE_KEY = 'stickerBoard.syncFix2';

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
function sessionGet(key) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
function sessionSet(key, v) {
  try {
    if (v == null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, String(v));
  } catch {}
}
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
// Only this iPad's storage. Running out of the day's free Firebase reads is also "Quota exceeded", but with
// the code resource-exhausted: that's the server, and the device itself is fine.
const isQuota = (err) =>
  err?.code !== 'resource-exhausted' && (err?.name === 'QuotaExceededError' || /quota/i.test(String(err?.message || err || '')));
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

/*
 * Once, with this version: older versions mistook the day's free reads running out for this iPad being full
 * (and so ran Firestore in memory, which downloaded the board at every start) or for a blocked connection
 * (and so switched to long polling). Both were set when the reads ran out, so start this iPad fresh. Real
 * problems set them again within seconds.
 */
function fixOnce() {
  try {
    if (localStorage.getItem(FIX_ONCE_KEY)) return;
    localStorage.removeItem(MEMORY_KEY);
    localStorage.removeItem(POLL_KEY);
    localStorage.setItem(FIX_ONCE_KEY, String(Date.now()));
  } catch {}
  try {
    sessionStorage.removeItem(MEMORY_KEY);
  } catch {}
}

const kept = {
  get(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  },
  set(key, v) {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {}
  },
};

export async function createFirebaseStore(config, familyId, { copy, preSync }) {
  fixOnce();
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
    // The server answered, it just said no: the connection itself works.
    if (/resource-exhausted|permission-denied/.test(String(err?.code || ''))) heardServer = true;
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
  // This device had kept a board that wasn't the real one (see soundCopy in store.js). Changes made on it may
  // still be waiting in Firestore's own queue, with that old list of kids, which would replace everybody's. So
  // empty that queue, once, before anything is sent. The stickers given on it are sent again from our copy.
  if (!kept.get(CLEARED_KEY) && (await copy.read().catch(() => null))?.pending) {
    await F.clearIndexedDbPersistence(db)
      .then(() => kept.set(CLEARED_KEY, Date.now()))
      .catch((err) => console.warn('Could not empty the old queue', err)); // open in another tab: next time
  }
  const familyRef = F.doc(db, 'families', familyId);
  const eventsCol = F.collection(familyRef, 'events');
  const snapCol = F.collection(familyRef, 'snapshot');
  const snapInfo = F.doc(snapCol, 'info');

  let meta = null; // { schemaVersion, settings, kids }
  let metaBase = null; // changed here while out of touch: what it was before that (null: nothing waiting)
  const events = new Map(); // id -> event, as this device knows them (including its own unconfirmed saves)
  let lastSeen = null; // the board as the app last had it (loaded, saved or reported)
  let knownRev = null; // the family document's rev, as last seen
  let knownRemoved = null; // { rev, ids }: what that rev deleted
  let famHeard = false; // the family document has come from the server since starting
  let unstamped = []; // ids of recent events in this device's copy with no syncedAt (see HEAL_DAYS)
  // Where this device's copy is synced up to: { at (the newest syncedAt it has, in ms), rev (the family
  // document's rev it has applied) }. null while showing a copy without one (offline, from an older version).
  let sync = null;
  let unsent = new Set(); // ids of events saved here that the server hasn't confirmed yet
  let report = null; // the app's onChange callback
  let stopEvents = () => {};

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
  // The same as the app has it, with every default filled in. Without this, a sticker given on a device with an
  // old list of kids could count as a change to that list, and send the old one to everybody.
  const asApp = (m) => {
    try {
      return metaOf(normalize({ ...m, events: [] }));
    } catch {
      return m;
    }
  };
  const checks = () => {
    const c = kept.get(CHECK_KEY);
    return c?.family === familyId ? c : {};
  };
  const noteCheck = (fields) => kept.set(CHECK_KEY, { ...checks(), ...fields, family: familyId });
  const hoursSince = (t) => (Date.now() - (t || 0)) / 3600e3;

  // How new the board is: `stale` when either listener has had no answer from the server for a while.
  let famLive = false;
  let evLive = false;
  let staleTimer = null;
  const tellState = () => window.dispatchEvent(new CustomEvent('sync-state'));
  function freshness() {
    if (famLive && evLive) {
      clearTimeout(staleTimer);
      staleTimer = null;
      const first = !store.fresh;
      store.fresh = true;
      sessionSet(STALE_KEY, null);
      if (first) saveCopy(); // with the time
      if (first || store.stale) {
        store.stale = false;
        tellState();
      }
      return;
    }
    if (store.fresh) store.seenAt = Date.now();
    store.fresh = false;
    if (store.stale || staleTimer) return;
    const now = () => {
      staleTimer = null;
      store.stale = true;
      sessionSet(STALE_KEY, 1); // still so after the app restarts itself (see checkConnection)
      tellState();
    };
    if (navigator.onLine === false || sessionGet(STALE_KEY)) now();
    else staleTimer = setTimeout(now, STALE_AFTER_MS);
  }
  // A listener stopped with an error. Refused: this device is signed in as someone who may not read the board.
  function onStopped(err) {
    onBroken(err);
    if (err?.code === 'permission-denied') {
      store.refused = true;
      store.stale = true;
      tellState();
    } else {
      famLive = false;
      freshness();
    }
  }

  // This device's copy (store.js keeps it): saved a moment after each change, and straight away when the
  // app goes to the background. Quick changes in a row are saved once.
  let copyTimer = null;
  function saveCopy(now = false) {
    clearTimeout(copyTimer);
    copyTimer = null;
    const write = () => {
      const doc = current();
      if (!doc) return;
      if (store.fresh) store.seenAt = Date.now();
      copy
        .write({ family: familyId, doc, synced: !!sync, at: sync?.at || 0, rev: sync?.rev ?? null, unsent: [...unsent], ...(metaBase ? { metaBase } : {}), savedAt: Date.now(), seenAt: store.seenAt })
        .catch((err) => console.warn('Could not save this device’s copy', err));
    };
    if (now) write();
    else copyTimer = setTimeout(write, 500);
  }
  const saveNow = () => copyTimer && saveCopy(true);
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => document.hidden && saveNow());

  // Starts this device's board from `doc`, synced up to `s` ({ at, rev }; null: unknown).
  function adopt(doc, s) {
    meta = metaOf(doc);
    events.clear();
    for (const e of doc.events || []) events.set(e.id, e);
    sync = s ? { at: s.at || 0, rev: s.rev ?? null } : null;
    if (sync) knownRev = sync.rev;
  }
  // Entries without a syncedAt never reach a device that asks for what's new, so its totals differ from the
  // others'. After downloading every entry, stamp those.
  function stampOld() {
    if (!unstamped.length || !report) return;
    const list = unstamped;
    unstamped = [];
    return commitOps(list.map((id) => (b) => b.update(F.doc(eventsCol, id), { syncedAt: F.serverTimestamp() }))).catch((err) => console.warn('Could not stamp recent events', err));
  }
  // The server's list of kids replaces this device's. Kids who are gone from it are kept here for a while, whole: if
  // it was a mistake (an old list sent by another device), they can be put back.
  function keepKids(mine, theirs) {
    const gone = (mine || []).filter((k) => !(theirs || []).some((x) => x.id === k.id));
    if (!gone.length) return gone;
    const old = Object.entries(kept.get(KIDS_BEFORE_KEY) || {}).filter(([, k]) => Date.now() - k.at < 90 * 864e5);
    kept.set(KIDS_BEFORE_KEY, { ...Object.fromEntries(old), ...Object.fromEntries(gone.map((k) => [k.id, { kid: k, at: Date.now() }])) });
    return gone;
  }
  // The whole history as the server has it ({ fam, list, at, rev }), keeping what this device saved that the
  // server hasn't confirmed yet. Then listens for newer events from there, and tells the app.
  function adoptServer(got) {
    if (got.fam) keepKids(meta?.kids, got.fam.kids);
    const mine = [...unsent].map((id) => events.get(id)).filter(Boolean);
    adopt({ ...(got.fam ? metaOf(got.fam) : meta), events: got.list }, got);
    for (const e of mine) events.set(e.id, e);
    if (!store.fresh) store.seenAt = Date.now();
    saveCopy();
    if (report) {
      startEvents();
      emit();
    } else if (store.loadFailed) {
      store.loadFailed = false;
      window.dispatchEvent(new CustomEvent('sync-ready')); // app.js is showing "needs the internet"
    }
  }
  // Tells the app when the board differs from what it has.
  function emit() {
    const doc = current();
    if (!doc || !report || (lastSeen && sameDoc(doc, lastSeen))) return;
    lastSeen = doc;
    saveCopy();
    report(doc);
  }

  // The bundled copy of the history, if there is a current one: { list, upTo }, or null.
  async function readSnapshot() {
    try {
      const info = (await F.getDocFromServer(snapInfo)).data();
      if (!info?.parts || (info.rev ?? null) !== knownRev) return null; // missing, or events deleted since
      const parts = await Promise.all(Array.from({ length: info.parts }, (_, i) => F.getDocFromServer(F.doc(snapCol, `p${i}`))));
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

  // About once a week: write the bundled copy. Only called just after a count showed this device has exactly
  // as many events as the server.
  async function writeSnapshotIfDue() {
    if (!sync || !famHeard || knownRev !== sync.rev) return;
    const info = (await F.getDocFromServer(snapInfo)).data();
    if (info && (info.rev ?? null) === knownRev && Date.now() - (info.madeAt || 0) < SNAPSHOT_DAYS * 864e5) return;
    const ops = snapshotOps();
    if (!ops) return;
    const b = F.writeBatch(db); // all at once: a device never sees half of a copy
    ops.forEach((op) => op(b));
    await b.commit();
  }
  // The writes for a bundled copy of this device's history, as it is now (parts first, then info: a device
  // reading it checks each part belongs to the info it read). null if it's too big.
  function snapshotOps() {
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
    if (parts.length >= BATCH_LIMIT) return null;
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const info = { id, parts: parts.length, count: all.length, upTo: sync?.at || 0, rev: knownRev, madeAt: Date.now() };
    return [...parts.map((p, i) => (b) => b.set(F.doc(snapCol, `p${i}`), { of: id, json: JSON.stringify(p) })), (b) => b.set(snapInfo, info)];
  }

  // The board from the server: the bundled copy (about a dozen reads) or, with none, every event.
  // Resolves with null when there's no board on the server yet. Starts this device's copy from it.
  let reached = false; // the server has answered since starting
  async function fromServer() {
    const f = await F.getDocFromServer(familyRef);
    heard(f);
    reached = true;
    if (!f.exists()) return null;
    famSeen(f.data());
    const s = await readSnapshot();
    if (s) return { fam: f.data(), list: s.list, at: s.upTo, rev: knownRev };
    if (hoursSince(checks().wholeAt) < FULL_HOURS) throw new Error('Downloaded the whole board a short while ago; not again yet');
    const all = await F.getDocsFromServer(eventsCol);
    noteCheck({ wholeAt: Date.now() });
    findUnstamped(all.docs);
    return { fam: f.data(), list: all.docs.map(eventOf), at: newest(all.docs), rev: knownRev };
  }
  let downloading = null;
  const download = () =>
    (downloading ||= fromServer()
      .then((got) => (got && adoptServer(got), got))
      .finally(() => (downloading = null)));

  // Listens for events that reached the server after this device's sync point (its copy has the rest).
  function startEvents() {
    stopEvents();
    if (!report || !sync) return;
    const since = Math.max(0, sync.at - OVERLAP_MS);
    const q = F.query(eventsCol, F.where('syncedAt', '>', F.Timestamp.fromMillis(since)));
    stopEvents = F.onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
      heard(snap);
      evLive = !snap.metadata.fromCache;
      freshness();
      for (const c of snap.docChanges()) {
        if (c.type === 'removed') events.delete(c.doc.id);
        else events.set(c.doc.id, eventOf(c.doc));
      }
      if (!snap.metadata.fromCache) {
        for (const d of snap.docs) if (d.metadata && !d.metadata.hasPendingWrites) unsent.delete(d.id);
        const at = newest(snap.docs, sync.at);
        if (at !== sync.at) {
          sync.at = at;
          saveCopy();
        }
        if (!snap.metadata.hasPendingWrites) scheduleCheck();
      }
      if (!snap.metadata.hasPendingWrites) emit();
    }, onStopped);
  }

  // About once a day: does this device have as many events as the server (a count, ~1 read per 1,000)?
  // Then write the bundled copy if one is due. If not, start this device's copy again.
  let checkTimer = null;
  let verifying = false;
  function scheduleCheck(soon = false) {
    if (soon) noteCheck({ at: 0 }); // kept, so it still happens if the app closes first
    if (checkTimer || verifying || hoursSince(checks().at) < CHECK_HOURS) return;
    checkTimer = setTimeout(() => {
      checkTimer = null;
      verify().catch((err) => console.warn('Could not check this device’s copy', err));
    }, CHECK_AFTER_MS);
  }
  async function verify() {
    if (verifying || !sync || unsent.size || !famHeard) return; // asked again once things settle
    verifying = true;
    try {
      const count = async () => (await F.getCountFromServer(eventsCol)).data().count;
      let n = await count();
      if (n !== events.size) {
        await new Promise((r) => setTimeout(r, 15000)); // an event may have been on its way
        if (!sync || unsent.size) return;
        n = await count();
      }
      noteCheck({ at: Date.now() });
      if (n === events.size) await writeSnapshotIfDue();
      else await rebuild(`it has ${events.size} events and the server ${n}`);
    } finally {
      verifying = false;
    }
  }
  // Starts this device's copy again from the server: from the bundled copy, or from every event if there's
  // none (or a copy started from it was still wrong).
  // `force`: entries were deleted elsewhere and this copy still has them, so it must start again now; the
  // device that deleted them writes a new bundled copy straight after, so wait a few minutes for that.
  let rebuilding = false;
  async function rebuild(why, force = false) {
    if (rebuilding) return;
    const c = checks();
    // Not again so soon (and after starting from every event, not for a week: it can't get better than that).
    if (!force && hoursSince(c.fixAt) < (c.fixWith === 'all' ? 7 * 24 : FIX_HOURS)) return console.warn('Not starting this device’s copy again yet:', why);
    console.warn('Starting this device’s copy again:', why);
    rebuilding = true;
    try {
      let s = !force && c.fixWith === 'bundle' && hoursSince(c.fixAt) < 30 ? null : await readSnapshot();
      for (let i = 0; force && !s && i < 6; i++) {
        await new Promise((r) => setTimeout(r, 40000));
        s = await readSnapshot();
      }
      noteCheck({ fixAt: Date.now(), fixWith: s ? 'bundle' : 'all', at: 0 }); // and check again once it's in
      if (s) return adoptServer({ list: s.list, at: s.upTo, rev: knownRev });
      if (!force && hoursSince(c.wholeAt) < FULL_HOURS) return;
      const all = await F.getDocsFromServer(eventsCol);
      noteCheck({ wholeAt: Date.now() });
      findUnstamped(all.docs);
      adoptServer({ list: all.docs.map(eventOf), at: newest(all.docs), rev: knownRev });
      stampOld();
    } finally {
      rebuilding = false;
    }
  }

  // All batches are queued at once: Firestore sends them in order, and keeps the ones not sent yet if the
  // app closes (they go when it opens again), so a big save (a tidy-up) can't stop halfway.
  async function commitOps(ops) {
    const commits = [];
    for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
      const batch = F.writeBatch(db);
      ops.slice(i, i + BATCH_LIMIT).forEach((op) => op(batch));
      commits.push(batch.commit());
    }
    await Promise.all(commits);
  }
  const sendEvents = (list) => list.map((e) => (b) => b.set(F.doc(eventsCol, e.id), { ...e, syncedAt: F.serverTimestamp() }));
  if (inMemory) console.info('Firestore is running in memory on this device (low storage space)');
  const store = {
    name: 'synced',
    inMemory,
    longPoll,
    disconnected: false,
    remoteEmpty: false,
    fresh: false, // both listeners are in touch with the server right now
    stale: false,
    seenAt: 0,
    refused: false,

    auth: {
      /**
       * Resolves with the signed-in user, or null. A guest doesn't count: the Game Room shares this app's
       * sign-in, and a friend's device joins it as a guest, who may not read the board.
       * With someone signed in, Firebase first asks the server about them. On a connection that never answers
       * that took half a minute of blank screen, so then the board opens meanwhile ('sync-signed-out' if the
       * answer turns out to be nobody).
       */
      ready: () =>
        new Promise((resolve) => {
          let late = false;
          const stop = A.onAuthStateChanged(auth, (user) => {
            stop();
            const parent = user && !user.isAnonymous ? user : null;
            if (late && !parent) window.dispatchEvent(new CustomEvent('sync-signed-out'));
            resolve(parent);
          });
          setTimeout(() => {
            late = true;
            resolve({ pending: true });
          }, AUTH_WAIT_MS);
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

    /** Entries of kids who aren't on the list (see kidsInHistory in model.js). The app never shows these. */
    strays() {
      const listed = new Set((meta?.kids || []).map((k) => k.id));
      return kidsInHistory([...events.values()]).filter((k) => !listed.has(k.id));
    },

    /** Every entry of one kid, also of one who isn't on the list. */
    entriesOf: (id) => [...events.values()].filter((e) => e.kidId === id),

    /** What is stored online, to find out where stickers went. Only reads (some twenty, more if this device's copy is incomplete). */
    async inspect() {
      const tell = (err) => ({ problem: String(err?.code || err?.message || err).slice(0, 80) });
      const had = events.size;
      const f = await F.getDocFromServer(familyRef);
      const fam = f.data() || {};
      const count = (await F.getCountFromServer(eventsCol)).data().count;
      // If this device doesn't have them all, it gets them all now (only this device changes).
      let absent = null;
      if (count !== events.size) {
        const got = await F.getDocsFromServer(eventsCol);
        const mine = got.docs.filter((d) => !events.has(d.id));
        absent = { count: mine.length, unstamped: mine.filter((d) => !d.get('syncedAt')).length, first: mine.map((d) => d.get('at') || '').sort()[0] || '', last: mine.map((d) => d.get('at') || '').sort().pop() || '', extra: [...events.keys()].filter((id) => !got.docs.some((d) => d.id === id)).length };
        noteCheck({ wholeAt: Date.now() });
        findUnstamped(got.docs);
        if (sync && knownRev === sync.rev) adoptServer({ list: got.docs.map(eventOf), at: newest(got.docs), rev: knownRev });
      }
      const all = [...events.values()];
      // The weekly bundled copy, whatever state it is in.
      const bundle = await (async () => {
        const info = (await F.getDocFromServer(snapInfo)).data();
        if (!info) return null;
        const parts = await Promise.all(Array.from({ length: info.parts || 0 }, (_, i) => F.getDocFromServer(F.doc(snapCol, `p${i}`))));
        const list = parts.flatMap((p) => (p.data()?.of === info.id ? JSON.parse(p.data().json) : []));
        return { madeAt: info.madeAt || 0, count: info.count || 0, read: list.length, kids: kidsInHistory(list) };
      })().catch(tell);
      // The Game Room's players were made from this board's kids, with the same ids: who is who.
      const live = async (...path) => (await F.getDocFromServer(F.doc(...path))).data() || {};
      const names = {};
      const players = await (async () => {
        const club = (await live(familyRef, 'live', 'gameclub').catch(() => ({}))).id;
        for (const rec of [await live(familyRef, 'live', 'players').catch(() => ({})), club ? await live(db, 'clubs', club, 'live', 'players').catch(() => ({})) : {}])
          for (const p of Object.values(rec.list || {})) if (p?.id && p.name) names[p.id] = { name: p.name, avatar: p.avatar, color: p.color, sticker: p.sticker, ...(p.fish ? { fish: p.fish } : {}) };
        return Object.keys(names).length;
      })().catch(tell);
      const before = Object.fromEntries(Object.entries(kept.get(KIDS_BEFORE_KEY) || {}).map(([id, k]) => [id, k.kid]));
      return {
        exists: f.exists(),
        updatedAt: fam.updatedAt?.toMillis?.() || 0,
        rev: fam.rev ?? null,
        schemaVersion: fam.schemaVersion ?? null,
        lastBackupAt: fam.settings?.lastBackupAt || null,
        kids: (fam.kids || []).map((k) => ({ id: k.id, name: k.name, jobs: k.jobs?.length || 0, prizes: k.prizes?.length || 0 })),
        count,
        here: { count: had, at: sync?.at || 0, rev: sync?.rev ?? null },
        absent,
        history: kidsInHistory(all),
        bundle,
        players,
        names,
        before,
      };
    },

    /** The copy saved on this device before syncing was turned on (used for the first upload). */
    localCopy: () => preSync.load(),

    async load() {
      if (sync && meta) return (lastSeen = current()); // the download finished after the first try gave up
      const saved = await copy.read().catch((err) => (console.warn('Could not read this device’s copy', err), null));
      const ours = !!saved && (!saved.family || saved.family === familyId);
      if (ours) store.seenAt = saved.seenAt || saved.savedAt || 0;
      // 1. This device's own copy: no reads. The listener in onChange brings anything newer.
      if (ours && saved.synced && saved.doc?.events) {
        checkConnection();
        adopt(saved.doc, saved);
        unsent = new Set((saved.unsent || []).filter((id) => events.has(id)));
        metaBase = saved.metaBase || null;
        if (!saved.v) scheduleCheck(true); // made by an older version: compare it with the server soon
        lastSeen = current();
        return lastSeen;
      }
      // A copy that wasn't the whole board (see store.js): keep only what it hadn't sent.
      if (ours) for (const e of saved.pending || []) events.set(e.id, e), unsent.add(e.id);
      // 2. Download it. With no answer at all in LOAD_WAIT_MS (offline), open with what this device has.
      checkConnection();
      const timers = [];
      const giveUp = new Promise((_, reject) => {
        timers.push(
          setTimeout(() => {
            if (!reached) reject(new Error('Sync is slow to answer'));
            else window.dispatchEvent(new CustomEvent('sync-loading')); // app.js says it's getting the board
          }, LOAD_WAIT_MS),
          setTimeout(() => reject(new Error('Sync took too long')), LOAD_MAX_MS)
        );
      });
      try {
        const got = await Promise.race([download(), giveUp]);
        if (!got) {
          store.remoteEmpty = true;
          return null;
        }
        lastSeen = current();
        return lastSeen;
      } catch (err) {
        console.warn('Sync unavailable, using this device’s copy', err);
        onBroken(err);
        // A copy with no sync point (made offline, or by an older version): shown until the download
        // finishes (see onChange). Changes made meanwhile are kept.
        if (!ours || !saved.doc?.events) {
          // Nothing to show yet: app.js asks to connect instead of starting fresh. Keep trying.
          store.loadFailed = true;
          store.refused = err?.code === 'permission-denied';
          const again = () => store.loadFailed && !store.refused && download().catch(() => {});
          const every = setInterval(() => (store.loadFailed ? again() : clearInterval(every)), RETRY_MS);
          // Firestore only notices that the connection is back while something is listening.
          const stop = F.onSnapshot(familyRef, { includeMetadataChanges: true }, (snap) => {
            if (!store.loadFailed) stop();
            else if (!snap.metadata.fromCache) again();
          }, onBroken);
          return null;
        }
        adopt(saved.doc, null);
        unsent = new Set((saved.unsent || []).filter((id) => events.has(id)));
        lastSeen = current();
        return lastSeen;
      } finally {
        timers.forEach(clearTimeout);
      }
    },

    /**
     * Saves the document. Normally only ADDS events; pass { replace: true } to also delete
     * events that are no longer in the document (import, removing a kid).
     * Returns once queued on this device; Firestore uploads in the background (works offline).
     */
    async save(doc, { replace = false } = {}) {
      const added = [];
      const newMeta = metaOf(doc);
      const ids = new Set();
      for (const e of doc.events) {
        ids.add(e.id);
        if (!events.has(e.id)) {
          events.set(e.id, e);
          added.push(e);
          unsent.add(e.id);
        }
      }
      const ops = [];
      const deleted = [];
      if (replace) {
        // Entries of a kid who is on neither list are never deleted: the app doesn't show them, so nobody asked for it.
        const listed = new Set([...(meta?.kids || []), ...(newMeta.kids || [])].map((k) => k.id));
        const hidden = (e) => ((id) => id && !listed.has(id))(e.kidId || events.get(e.ref)?.kidId);
        for (const id of [...events.keys()]) {
          if (!ids.has(id) && !hidden(events.get(id))) {
            events.delete(id);
            unsent.delete(id);
            deleted.push(id);
            ops.push((b) => b.delete(F.doc(eventsCol, id)));
          }
        }
      }
      ops.push(...sendEvents(added)); // after the deletions: other devices never see new entries alongside deleted ones
      if (deleted.length) {
        // Tell the other devices which events to delete (they can't see deletions otherwise).
        knownRev = Date.now();
        knownRemoved = deleted.length <= MAX_REMOVED ? { rev: knownRev, ids: deleted } : null;
        if (sync) sync.rev = knownRev;
        // The bundled copy still has them: write a new one once these saves have reached the server.
        scheduleCheck(true);
      }
      // Many entries deleted (a tidy-up): the new bundled copy goes in before the family document says so,
      // so the other devices start again from it straight away (about a dozen reads).
      if (deleted.length > MAX_REMOVED && sync) ops.push(...(snapshotOps() || []));
      const changed = !meta || stable(newMeta) !== stable(asApp(meta));
      if (changed && meta && !famLive && !deleted.length) {
        metaBase ||= asApp(meta); // out of touch: goes when the server's list is here (see onChange)
        meta = newMeta;
      } else if (changed || deleted.length) {
        meta = newMeta;
        metaBase = null;
        const fam = { ...newMeta, rev: knownRev, updatedAt: F.serverTimestamp() };
        if (knownRemoved) fam.removed = knownRemoved;
        ops.push((b) => b.set(familyRef, fam));
      }
      store.remoteEmpty = false;
      lastSeen = doc;
      saveCopy();
      if (ops.length)
        commitOps(ops)
          .then(() => {
            added.forEach((e) => unsent.delete(e.id));
            saveCopy();
            // Entries were deleted: write a new bundled copy now, so the other devices start from it
            // (about a dozen reads) instead of downloading every entry.
            if (deleted.length) writeSnapshotIfDue().catch((err) => console.warn('Could not write the bundled copy', err));
          })
          .catch((err) => {
            console.error('Sync write failed', err);
            onBroken(err);
            window.dispatchEvent(new CustomEvent('sync-error', { detail: err })); // app.js shows a message
          });
    },

    /** Calls cb(doc) when another device changes the board. */
    onChange(cb) {
      report = cb;
      freshness();
      const stopMeta = F.onSnapshot(familyRef, { includeMetadataChanges: true }, (snap) => {
        heard(snap);
        famLive = !snap.metadata.fromCache;
        freshness();
        // From this device's own saves, or Firestore's offline copy (this device's copy is as new): skip.
        if (snap.metadata.hasPendingWrites || snap.metadata.fromCache || !snap.exists()) return;
        const theirs = metaOf(snap.data());
        const gone = keepKids(meta?.kids, theirs.kids);
        famSeen(snap.data());
        famHeard = true;
        // Removing a kid also deletes their entries, and says so with a new rev. A list without a kid whose entries
        // are all still there comes from a device with an old list (an older version of the app): put the kid back.
        const lost = sync && knownRev === sync.rev && !metaBase ? gone.filter((k) => [...events.values()].some((e) => e.kidId === k.id && e.type !== 'pref')) : [];
        if (lost.length) {
          theirs.kids = [...(theirs.kids || []), ...lost];
          const fam = { ...theirs, rev: knownRev, updatedAt: F.serverTimestamp() };
          if (knownRemoved) fam.removed = knownRemoved;
          commitOps([(b) => b.set(familyRef, fam)]).catch((err) => console.warn('Could not put a kid back', err));
        }
        if (metaBase && meta) {
          // Changes made here while out of touch: put them into the server's list, and send that.
          meta = mergeMeta(metaBase, meta, theirs);
          metaBase = null;
          const fam = { ...meta, rev: knownRev, updatedAt: F.serverTimestamp() };
          if (knownRemoved) fam.removed = knownRemoved;
          if (stable(meta) !== stable(theirs)) commitOps([(b) => b.set(familyRef, fam)]).catch((err) => console.warn('Could not send earlier changes', err));
          saveCopy();
        } else meta = theirs;
        if (sync && knownRev !== sync.rev) {
          if (knownRemoved?.rev === knownRev) {
            // Events were deleted on another device: delete the same ones here.
            knownRemoved.ids.forEach((id) => events.delete(id));
            sync.rev = knownRev;
            saveCopy();
          } else rebuild('events were deleted on another device', true).catch((err) => console.warn(err)); // too many to list
        }
        emit();
        scheduleCheck();
        if (!sync) download().catch(() => {}); // back online: get the board now
      }, onStopped);

      if (sync) startEvents();
      else {
        // Showing a copy with no sync point (or the download is still going): get the board, then listen.
        const retry = () => setTimeout(() => report && !sync && download().catch(retry), 60000);
        download().catch(retry);
      }
      emit(); // the download may have finished between load() and now

      // Stamp recent events saved by the older version, so the other devices get them (writes, no reads).
      stampOld();
      // Changes saved here last time that the server never confirmed (the app closed while offline): send again.
      const again = [...unsent].map((id) => events.get(id)).filter(Boolean);
      if (again.length)
        commitOps(sendEvents(again))
          .then(() => {
            again.forEach((e) => unsent.delete(e.id));
            saveCopy();
          })
          .catch((err) => console.warn('Could not send earlier changes', err));
      return () => {
        report = null;
        stopMeta();
        stopEvents();
      };
    },
  };
  return store;
}
