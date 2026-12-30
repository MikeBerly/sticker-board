/*
 * store.js — the ONLY file that decides where data is saved.
 *
 * The rest of the app talks to storage through:
 *
 *   load()            -> Promise<object|null>  the whole saved document, or null on first run
 *   save(doc, opts)   -> Promise<void>         save the whole document
 *                                              (opts.replace: also delete events no longer in doc)
 *   onChange(cb)      -> unsubscribe()         call cb(doc) when the data changes somewhere else
 *
 * Synced stores also have `auth` (sign in/out) — see firebase-store.js — and say how new the board is:
 *   stale    -> true when the server hasn't confirmed the board for a while (a 'sync-state' event says it changed)
 *   seenAt   -> when it last did (ms), or 0
 *   refused  -> true when the server doesn't let this device's sign-in read the board
 *   loadFailed -> load() had nothing to show; a 'sync-ready' event says it has now
 *
 * Every store also has `live`, small shared records for playing together (never part of the board):
 *   live.watch(name, cb, onError) -> unsubscribe()   cb(record) now and whenever it changes
 *   live.update(name, fields)     -> Promise           deep-merges fields into the record
 *   live.reset(name, record)      -> Promise           replaces the record
 *
 * Small saves that stay on this device (game progress, picks), not part of the board:
 *   device.get(name) -> value or null
 *   device.set(name, value) -> true if it was saved (false when the device is full)
 *
 * Which store is used:
 *   - firebase-config.js has no config  -> saves on this device only (createLocalStore)
 *   - firebase-config.js has a config   -> syncs through Firebase (createFirebaseStore),
 *                                          keeping a copy on this device as a backup
 */
import { firebaseConfig, FAMILY_ID } from './firebase-config.js';

const KEY = 'stickerBoard.v1'; // this device's own board (also the starting point when sync is first turned on)
const OLD_COPY_KEY = 'stickerBoard.syncCopy'; // where the synced copy used to be kept (see createSyncCopy)

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
function deepMerge(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = isObj(v) && isObj(a[k]) ? deepMerge(a[k], v) : v;
  return out;
}

// Live records for a store without sync: shared between tabs on this device only (handy for testing).
function localLive() {
  const PREFIX = 'stickerBoard.live.';
  const read = (name) => {
    try {
      return JSON.parse(localStorage.getItem(PREFIX + name) || '{}');
    } catch {
      return {};
    }
  };
  const listeners = new Map();
  const emit = (name) => listeners.get(name)?.forEach((cb) => cb(read(name)));
  window.addEventListener('storage', (e) => {
    if (e.key?.startsWith(PREFIX)) emit(e.key.slice(PREFIX.length));
  });
  const write = (name, rec) => {
    localStorage.setItem(PREFIX + name, JSON.stringify(rec));
    emit(name);
  };
  return {
    shared: false,
    watch(name, cb) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(cb);
      setTimeout(() => cb(read(name)), 0);
      return () => listeners.get(name)?.delete(cb);
    },
    async update(name, fields) {
      write(name, deepMerge(read(name), fields));
    },
    async reset(name, rec) {
      write(name, rec);
    },
  };
}

export function createLocalStore(key = KEY) {
  const KEY = key;
  // Ask the browser not to clear our data when space runs low (best effort).
  navigator.storage?.persist?.().catch(() => {});

  return {
    name: 'this device',
    live: localLive(),

    async load() {
      const raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    },

    async save(doc) {
      localStorage.setItem(KEY, JSON.stringify(doc));
    },

    onChange(cb) {
      const handler = (e) => {
        if (e.key === KEY && e.newValue) cb(JSON.parse(e.newValue));
      };
      window.addEventListener('storage', handler);
      return () => window.removeEventListener('storage', handler);
    },
  };
}

/*
 * This device's copy of the synced board, kept in IndexedDB. It used to be in localStorage, but Safari allows
 * only about 5 MB there (2.5 million characters) and the history grew past that, so the copy stopped
 * updating and the full localStorage could make other small saves fail.
 *
 * The record: { v, family, doc, synced, at, rev, unsent, savedAt, seenAt } (see firebase-store.js). A copy moved
 * over from localStorage is kept as { json } until the first save replaces it.
 *
 * Copies without `v` are from before COPY_VERSION 2. Those versions could take what was left in Firestore's
 * offline cache for the whole board (opened without internet: an old list of kids, with no stickers at all)
 * and save that. Such a copy is never shown: only what this device hadn't sent yet is kept from it.
 */
const COPY_VERSION = 2;
const soundCopy = (rec) => rec.v >= COPY_VERSION || (rec.doc?.events?.length > 0 && (!rec.synced || rec.at > 0));
function createSyncCopy() {
  const DB = 'stickerBoard', STORE = 'copies', ID = 'synced';
  let opening = null;
  const open = () =>
    (opening ||= new Promise((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error('The saved copy is busy'));
    }).catch((err) => {
      opening = null;
      throw err;
    }));
  async function run(mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = t.onabort = () => reject(t.error || new Error('Could not save the copy'));
    });
  }
  let next = null; // the newest record waiting to be written
  let writing = null;
  async function flush() {
    while (next) {
      const rec = next;
      next = null;
      await run('readwrite', (s) => s.put(rec, ID));
    }
  }
  return {
    /** The saved record, or null. */
    async read() {
      const rec = await run('readonly', (s) => s.get(ID));
      if (!rec) return null;
      const copy = rec.json ? { doc: JSON.parse(rec.json) } : rec; // moved from localStorage: no sync details
      if (soundCopy(copy)) return copy;
      const unsent = new Set(copy.unsent || []);
      return { family: copy.family, pending: (copy.doc?.events || []).filter((e) => unsent.has(e.id)) };
    },
    /** Saves the record. Saves made while one is being written are combined (only the newest is kept). */
    write(rec) {
      next = { ...rec, v: COPY_VERSION };
      writing ||= flush().finally(() => (writing = null));
      return writing;
    },
    /** Moves a copy saved by an older version out of localStorage (once), freeing that space. */
    async moveOld() {
      let json = null;
      try {
        json = localStorage.getItem(OLD_COPY_KEY);
      } catch {}
      if (json == null) return;
      if (!(await run('readonly', (s) => s.count(ID)))) await run('readwrite', (s) => s.put({ json }, ID));
      localStorage.removeItem(OLD_COPY_KEY);
    },
  };
}

export const device = {
  get(name) {
    try {
      return JSON.parse(localStorage.getItem('stickerBoard.' + name) || 'null');
    } catch {
      return null;
    }
  },
  set(name, value) {
    try {
      localStorage.setItem('stickerBoard.' + name, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
};

async function pickStore() {
  const local = createLocalStore();
  if (!firebaseConfig) return local;
  const copy = createSyncCopy();
  // Before Firebase starts: it needs a little localStorage space of its own.
  await copy.moveOld().catch((err) => console.warn('Could not move the old copy', err));
  try {
    const { createFirebaseStore } = await import('./firebase-store.js');
    return await createFirebaseStore(firebaseConfig, FAMILY_ID, { copy, preSync: local });
  } catch (err) {
    // The sync library couldn't load (e.g. first launch with no internet).
    // Show the last synced copy, but don't let changes pile up that would never sync.
    console.error('Sync could not start', err);
    const offline = {
      name: 'offline',
      syncUnavailable: true,
      stale: true,
      seenAt: 0,
      live: local.live,
      async load() {
        const saved = await copy.read().catch(() => null);
        offline.loadFailed = !saved?.doc; // nothing to show: app.js asks to connect
        offline.seenAt = saved?.seenAt || saved?.savedAt || 0;
        return saved?.doc || null;
      },
      async save() {
        throw new Error('Sync is unavailable right now. Connect to the internet and reopen the app.');
      },
      onChange: () => () => {},
    };
    return offline;
  }
}

const store = await pickStore();
export default store;
