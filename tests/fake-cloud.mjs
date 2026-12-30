// A pretend Firebase for the tests: the few calls firebase-store.js makes, answering the way Google's library
// does (checked against the real one with its emulator). What matters here is what it does without a connection:
//   getDoc            the copy in the offline cache, or an error if there is none
//   getDocs           whatever is in the offline cache, even if that is nothing at all. Never an error
//   get…FromServer    an error
//   onSnapshot        the cache, marked fromCache; then the server, once there is a connection
// The server's records and the connection live on the test's side (cloud.docs, cloud.net), so several pages can
// share them; the offline cache and the sign-in are in the page's localStorage, like an iPad's own.
export function cloud(docs = {}) {
  const c = {
    docs, // path -> record
    async on(ctx, ipad) {
      // ipad: { net: 'ok' | 'off' | 'nosdk' }
      await ctx.exposeFunction('cloudCall', (what, arg) => {
        if (ipad.net !== 'ok') return { off: true };
        if (arg?.user !== 'parent') return { refused: true };
        if (what === 'write') for (const [path, rec] of arg.ops) rec ? (c.docs[path] = JSON.parse(JSON.stringify(rec).replaceAll('"@now"', Date.now()))) : delete c.docs[path];
        return { docs: Object.fromEntries(Object.entries(c.docs).filter(([p]) => p.startsWith('families/'))) };
      });
      await ctx.route('https://www.gstatic.com/firebasejs/**', (r) => (ipad.net === 'nosdk' ? r.abort() : r.fulfill({ contentType: 'text/javascript', body: `(${lib})();\n${NAMES.map((n) => `export const ${n} = window.fakeFirebase.${n};`).join('\n')}` })));
      await ctx.route('**/firebase-config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const firebaseConfig = { projectId: 'test' }; export const FAMILY_ID = 'family';" }));
    },
  };
  return c;
}
const NAMES = 'initializeApp getAuth onAuthStateChanged signInWithEmailAndPassword signOut sendPasswordResetEmail initializeFirestore memoryLocalCache persistentLocalCache persistentMultipleTabManager doc collection query where Timestamp serverTimestamp getDoc getDocs getDocFromServer getDocsFromServer getDocFromCache getDocsFromCache getCountFromServer onSnapshot writeBatch setDoc clearIndexedDbPersistence'.split(' ');

function lib() {
  if (window.fakeFirebase) return;
  const get = (k) => JSON.parse(localStorage.getItem(k) || 'null'), set = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const cache = () => get('fake.cache') || {}, queue = () => get('fake.queue') || [];
  const user = () => get('fake.user'); // 'parent', 'guest', or null
  const userObj = () => user() && { isAnonymous: user() === 'guest', email: user() === 'guest' ? null : 'parent@example.com' };
  const fail = (code, text) => Object.assign(new Error(text), { code });
  const call = async (what, arg = {}) => {
    const r = await window.cloudCall(what, { ...arg, user: user() });
    if (r.refused) throw fail('permission-denied', 'Missing or insufficient permissions.');
    return r;
  };
  const inCol = (col, docs) => Object.keys(docs).filter((p) => p.startsWith(col.path + '/') && !p.slice(col.path.length + 1).includes('/') && (!col.after || (docs[p].syncedAt || 0) > col.after)).sort();
  const snapOf = (path, rec, fromCache) => ({ id: path.split('/').pop(), exists: () => !!rec, data: () => rec && { ...rec }, get: (f) => (f === 'syncedAt' && rec.syncedAt ? { toMillis: () => rec.syncedAt } : rec[f]), metadata: { fromCache, hasPendingWrites: false } });
  const read = (ref, docs, fromCache) => (ref.col ? { docs: inCol(ref, docs).map((p) => snapOf(p, docs[p], fromCache)), metadata: { fromCache, hasPendingWrites: false }, get empty() { return !this.docs.length; } } : snapOf(ref.path, docs[ref.path], fromCache));
  const keep = (ref, docs) => { const c = cache(); for (const p of ref.col ? inCol(ref, docs) : [ref.path]) if (docs[p]) c[p] = docs[p]; set('fake.cache', c); };
  const server = async (ref) => {
    const r = await call('read');
    if (r.off) throw fail('unavailable', 'Failed to get document because the client is offline.');
    keep(ref, r.docs);
    return read(ref, r.docs, false);
  };
  const anywhere = async (ref) => {
    try {
      return await server(ref);
    } catch (err) {
      const s = read(ref, cache(), true);
      if (err.code !== 'unavailable' || (!ref.col && !s.exists())) throw err;
      return s;
    }
  };
  // Writes are kept until there's a connection, also when the app closes.
  const send = async () => {
    const ops = queue();
    if (!ops.length || (await call('write', { ops })).off) return false;
    set('fake.queue', queue().slice(ops.length));
    return true;
  };
  const write = async (ops) => {
    set('fake.queue', [...queue(), ...ops]);
    while (!(await send()) && queue().length) await new Promise((r) => setTimeout(r, 100));
  };
  const F = {
    initializeApp: () => ({}), getAuth: () => ({ get currentUser() { return userObj(); } }),
    onAuthStateChanged: (a, cb) => (setTimeout(() => cb(userObj()), 5), () => {}),
    signInWithEmailAndPassword: async () => set('fake.user', 'parent'), signOut: async () => set('fake.user', null), sendPasswordResetEmail: async () => {},
    initializeFirestore: () => ({ path: '' }), memoryLocalCache: () => 0, persistentLocalCache: () => 0, persistentMultipleTabManager: () => 0,
    doc: (at, ...p) => ({ path: [at.path, ...p].filter(Boolean).join('/') }), collection: (at, ...p) => ({ col: true, path: [at.path, ...p].filter(Boolean).join('/') }),
    where: (f, op, v) => v, query: (col, after) => ({ ...col, after }), Timestamp: { fromMillis: (n) => n }, serverTimestamp: () => '@now',
    getDoc: anywhere, getDocs: anywhere, getDocFromServer: server, getDocsFromServer: server,
    getDocFromCache: async (ref) => read(ref, cache(), true), getDocsFromCache: async (ref) => read(ref, cache(), true),
    getCountFromServer: async (ref) => { const n = (await server(ref)).docs.length; return { data: () => ({ count: n }) }; },
    onSnapshot(ref, opts, cb, onError) {
      let was = null, seen = new Map(), stopped = false;
      const tell = (docs, fromCache) => {
        const s = read(ref, docs, fromCache), now = JSON.stringify([fromCache, ref.col ? s.docs.map((d) => [d.id, d.data()]) : s.data()]);
        if (now === was) return;
        was = now;
        if (ref.col) {
          const ids = new Map(s.docs.map((d) => [d.id, JSON.stringify(d.data())])), changes = [];
          for (const d of s.docs) if (seen.get(d.id) !== ids.get(d.id)) changes.push({ type: seen.has(d.id) ? 'modified' : 'added', doc: d });
          seen = ids;
          s.docChanges = () => changes;
        }
        cb(s);
      };
      (async () => {
        while (!stopped) {
          try {
            const r = await call('read');
            if (stopped) return;
            if (r.off) tell(cache(), true);
            else if (!queue().length) keep(ref, r.docs), tell(r.docs, false);
            else send();
          } catch (err) {
            stopped = true;
            onError?.(err);
          }
          await new Promise((x) => setTimeout(x, 100));
        }
      })();
      return () => (stopped = true);
    },
    writeBatch() { const ops = []; return { set: (ref, v) => ops.push([ref.path, v]), update: (ref, v) => ops.push([ref.path, { ...cache()[ref.path], ...v }]), delete: (ref) => ops.push([ref.path, null]), commit: () => write(ops) }; },
    clearIndexedDbPersistence: async () => (set('fake.queue', []), set('fake.cache', {})),
    setDoc: async (ref, v) => write([[ref.path, v]]),
  };
  window.fakeFirebase = F;
  setTimeout(send, 50);
}
