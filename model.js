/*
 * model.js — the shape of the data, starter data, and the math (totals).
 *
 * Document shape:
 * {
 *   schemaVersion: 1,
 *   settings: { tiers: [{id, name, emoji, cost}], pinHash, sound, lastBackupAt },
 *   kids: [{ id, name, avatar, sticker, color, jarStyle,
 *            jobs:   [{ id, name, emoji, stickers }],
 *            prizes: [{ id, name, emoji, tier }],
 *            wishes: [{ id, name, emoji, tier?, at }] }],   ideas a kid suggested, waiting for a grown-up
 *   events: [ { id, type: 'earn' | 'redeem', kidId, amount, label, emoji, tier?, at }
 *           | { id, type: 'undo', ref, kidId, at }
 *           | { id, type: 'pref', kidId, key, value, at }
 *           | { id, type: 'adjust', kidId, amount (+ or −), label, emoji, at } ]   a parent setting the count   a kid setting (e.g. jarStyle); the latest wins
 * }
 *
 * Totals are never stored: a kid's total = earned − redeemed, skipping undone events.
 */

export const SCHEMA_VERSION = 2;
// v1 had 3 tiers (small 5, medium 10, large 20). v2 adds a tier at the bottom:
// treat 5, small 10, medium 20, large 30. Old tier ids shift down so costs stay the same.
const V1_TIER_RENAME = { small: 'treat', medium: 'small', large: 'medium' };

export const uid = () =>
  crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);

const DEFAULT_TIERS = [
  { id: 'treat', name: 'Treat', emoji: '🍬', cost: 5 },
  { id: 'small', name: 'Small', emoji: '🎈', cost: 10 },
  { id: 'medium', name: 'Medium', emoji: '🎁', cost: 20 },
  { id: 'large', name: 'Large', emoji: '🏆', cost: 30 },
];

export function defaultData() {
  const job = (name, emoji, stickers) => ({ id: uid(), name, emoji, stickers });
  const prize = (name, emoji, tier) => ({ id: uid(), name, emoji, tier });
  const starterPrizes = () => [
    prize('Treat', '🍭', 'treat'),
    prize('Small toy', '🪀', 'small'),
    prize('Bigger toy', '🧸', 'medium'),
    prize('Big toy', '🚂', 'large'),
  ];
  const kids = [
      {
        id: uid(), name: 'Shae', startingStickers: 15, avatar: '🌈', sticker: '⭐', color: '#8b5cf6',
        jobs: [
          job('Brush teeth – morning ☀️', '🪥', 1),
          job('Brush teeth – night 🌙', '🪥', 1),
          job('Go to before care', '🏫', 3),
        ],
        prizes: starterPrizes(),
        wishes: [],
      },
      {
        id: uid(), name: 'Ellis', startingStickers: 22, avatar: '🚀', sticker: '🌟', color: '#0ea5e9',
        jobs: [
          job('Brush teeth – morning ☀️', '🪥', 2),
          job('Brush teeth – night 🌙', '🪥', 2),
          job('Go to before care', '🏫', 3),
        ],
        prizes: starterPrizes(),
        wishes: [],
      },
  ];
  const at = new Date().toISOString();
  // Stickers each kid already had on the old paper chart.
  const events = kids.map((k) => ({
    id: uid(), type: 'earn', kidId: k.id, amount: k.startingStickers, label: 'Stickers from before', emoji: '📋', at,
  }));
  kids.forEach((k) => delete k.startingStickers);
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: { tiers: DEFAULT_TIERS.map((t) => ({ ...t })), pinHash: null, sound: true, lastBackupAt: null },
    kids,
    events,
  };
}

/** Cleans up a saved or imported document so the app can trust it. Throws if it isn't one. */
export function normalize(raw) {
  if (!raw || typeof raw !== 'object') throw new Error("That isn't a sticker board backup.");
  const d = raw.app === 'sticker-board' && raw.data ? raw.data : raw;
  if (!Array.isArray(d.kids)) throw new Error("That isn't a sticker board backup.");

  const str = (v, fallback = '') => (typeof v === 'string' && v.trim() ? v : fallback);
  const int = (v, min, fallback) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n >= min ? n : fallback;
  };

  const version = Number(d.schemaVersion) || 1;
  const fixTier = (id) => (version < 2 && V1_TIER_RENAME[id]) || id;
  const tiersIn = (Array.isArray(d.settings?.tiers) ? d.settings.tiers : [])
    .filter((t) => t && typeof t === 'object')
    .map((t) => ({ ...t, id: fixTier(t.id) }));
  const tiers = DEFAULT_TIERS.map((t) => {
    const saved = tiersIn.find((x) => x && x.id === t.id);
    return { ...t, cost: int(saved?.cost, 1, t.cost) };
  });
  const tierIds = new Set(tiers.map((t) => t.id));
  const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

  // Fields this version doesn't know about are kept (the `...k`, `...j` and so on below), so a device running an
  // older copy of the app never erases settings a newer copy added when it saves.
  const kids = list(d.kids).map((k) => ({
    ...k,
    id: str(k.id, uid()),
    name: str(k.name, 'Kid'),
    avatar: str(k.avatar, '🙂'),
    sticker: str(k.sticker, '⭐'),
    color: /^#[0-9a-f]{6}$/i.test(k.color) ? k.color : '#8b5cf6',
    jarStyle: /^[a-z]{1,20}$/.test(k.jarStyle) ? k.jarStyle : 'potion', // see jars.js
    jobs: list(k.jobs).map((j) => ({
      ...j,
      id: str(j.id, uid()), name: str(j.name, 'Job'), emoji: str(j.emoji, '✅'), stickers: int(j.stickers, 1, 1),
      ...(j.autoEmoji === true ? { autoEmoji: true } : {}),
    })),
    prizes: list(k.prizes).map((p) => ({
      ...p,
      id: str(p.id, uid()), name: str(p.name, 'Prize'), emoji: str(p.emoji, '🎁'),
      tier: tierIds.has(fixTier(p.tier)) ? fixTier(p.tier) : 'treat',
      ...(p.autoEmoji === true ? { autoEmoji: true } : {}),
    })),
    wishes: list(k.wishes).map((w) => {
      const { tier, ...rest } = w;
      return {
        ...rest,
        id: str(w.id, uid()), name: str(w.name, 'Idea'), emoji: str(w.emoji, '🎁'),
        ...(tierIds.has(tier) ? { tier } : {}),
        at: str(w.at, new Date().toISOString()),
      };
    }),
  }));

  const kidIds = new Set(kids.map((k) => k.id));
  const events = list(d.events)
    .filter((e) =>
      e.type === 'undo'
        ? typeof e.ref === 'string'
        : e.type === 'pref'
          ? kidIds.has(e.kidId) && typeof e.key === 'string' && typeof e.value === 'string'
          : (e.type === 'earn' || e.type === 'redeem' || e.type === 'adjust') && kidIds.has(e.kidId)
    )
    .map((e) =>
      e.type === 'adjust'
        ? { id: str(e.id, uid()), type: 'adjust', kidId: e.kidId, amount: Math.round(Number(e.amount)) || 0, label: str(e.label, 'Adjustment'), emoji: str(e.emoji, '⚖️'), at: str(e.at, new Date().toISOString()) }
        : e.type === 'pref'
        ? { id: str(e.id, uid()), type: 'pref', kidId: e.kidId, key: e.key, value: e.value, at: str(e.at, new Date().toISOString()) }
        : e.type === 'undo'
        ? { id: str(e.id, uid()), type: 'undo', ref: e.ref, kidId: str(e.kidId), at: str(e.at, new Date().toISOString()) }
        : {
            id: str(e.id, uid()), type: e.type, kidId: e.kidId, amount: int(e.amount, 0, 0),
            label: str(e.label), emoji: str(e.emoji), ...(e.tier ? { tier: fixTier(String(e.tier)) } : {}),
            at: str(e.at, new Date().toISOString()),
          }
    );

  return {
    schemaVersion: SCHEMA_VERSION,
    settings: {
      ...(d.settings && typeof d.settings === 'object' ? d.settings : {}),
      tiers,
      pinHash: typeof d.settings?.pinHash === 'string' ? d.settings.pinHash : null,
      sound: d.settings?.sound !== false,
      lastBackupAt: str(d.settings?.lastBackupAt) || null,
      brushSeconds: Math.min(300, int(d.settings?.brushSeconds, 30, 60)), // toothbrush timer length
    },
    kids,
    events,
  };
}

export const undoneIds = (d) => new Set(d.events.filter((e) => e.type === 'undo').map((e) => e.ref));

/*
 * How many stickers a kid has. "Set to 40" means 40, whatever came before it: devices can miss some of each other's
 * entries for a while, so the difference it was saved with (`amount`) is only right on the device that made it. Added
 * up everywhere, two of those took the same stickers away twice.
 */
export const setCount = (e) => (e.type === 'adjust' && /^Set to \d+$/.test(e.label || '') ? Number(e.label.slice(7)) : null);
/** All entries simply added up, as versions before 53 do. A new "Set to" is saved with the difference from this, so it's right on those too. */
export function addedUp(d, kidId) {
  const undone = undoneIds(d);
  return d.events.reduce((n, e) => (e.kidId !== kidId || undone.has(e.id) ? n : e.type === 'earn' || e.type === 'adjust' ? n + e.amount : e.type === 'redeem' ? n - e.amount : n), 0);
}
const isBackToZero = (e) => e.type === 'adjust' && String(e.id).startsWith('zero-');
export function balance(d, kidId) {
  const undone = undoneIds(d);
  const mine = d.events.filter((e) => e.kidId === kidId && (e.type === 'earn' || e.type === 'adjust' || e.type === 'redeem') && !undone.has(e.id));
  // In the order they happened. Of two at the same moment, a "back to zero" goes first (see backToZero).
  mine.sort((a, b) => (a.at || '').localeCompare(b.at || '') || isBackToZero(b) - isBackToZero(a) || (a.id < b.id ? -1 : 1));
  let total = 0;
  for (const e of mine) {
    if (setCount(e) != null) total = setCount(e);
    else if (isBackToZero(e)) total = Math.max(total, 0);
    else total += e.type === 'redeem' ? -e.amount : e.amount; // an adjustment can be negative
  }
  return total;
}

/*
 * A total can drop below zero (stickers undone after they were spent, or two iPads setting the count at once),
 * and shows as 0. New stickers would then seem to do nothing until they made up the difference, so an award adds
 * this entry first: it brings the total back to zero. Null when the total isn't below zero.
 * Its id comes from the kid's latest entry, so two iPads doing this at once make the same entry, not two.
 */
export function backToZero(d, kidId, at = new Date().toISOString()) {
  const total = balance(d, kidId);
  if (total >= 0) return null;
  const last = d.events.filter((e) => e.kidId === kidId && e.type !== 'pref').reduce((a, e) => (!a || `${e.at}${e.id}` > `${a.at}${a.id}` ? e : a), null);
  return { id: `zero-${last.id}`, type: 'adjust', kidId, amount: -total, label: 'Back to zero', emoji: '⚖️', at };
}

/*
 * Kids and settings changed on a device that was out of touch (`mine`, which was `base` before), put into what
 * the server has now (`theirs`): only what really changed here goes in. So a device with an old list of kids
 * can't take away a kid that was added elsewhere.
 */
export function mergeMeta(base, mine, theirs) {
  const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
  const settings = { ...theirs.settings };
  for (const [k, v] of Object.entries(mine.settings || {})) if (!same(v, base.settings?.[k])) settings[k] = v;
  const was = new Map((base.kids || []).map((k) => [k.id, k]));
  const now = new Map((mine.kids || []).map((k) => [k.id, k]));
  const kids = (theirs.kids || []).filter((k) => now.has(k.id) || !was.has(k.id)).map((k) => {
    const m = now.get(k.id), b = was.get(k.id);
    if (!m || !b) return k;
    const out = { ...k };
    for (const [f, v] of Object.entries(m)) if (!same(v, b[f])) out[f] = v;
    return out;
  });
  for (const k of mine.kids || []) if (!was.has(k.id) && !kids.some((x) => x.id === k.id)) kids.push(k);
  return { schemaVersion: Math.max(mine.schemaVersion || 1, theirs.schemaVersion || 1), settings, kids };
}
const sorted = (v) =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;

/*
 * What the history says about every kid in it, also the ones who aren't on the list of kids: each kid's total, how
 * many entries, from when to when, and their jobs, prizes, corrections and jar as the entries name them (newest first).
 * [{ id, total, entries, first, last, jobs: [{ name, emoji, stickers, times }], prizes: [{ name, emoji, tier }], fixes: [{ label, amount, at }], jarStyle }]
 */
export function kidsInHistory(events) {
  const undone = undoneIds({ events });
  const byKid = new Map();
  for (const e of [...events].sort((a, b) => (b.at || '').localeCompare(a.at || ''))) {
    if (!e.kidId || e.type === 'undo') continue;
    if (!byKid.has(e.kidId)) byKid.set(e.kidId, { id: e.kidId, total: balance({ events }, e.kidId), entries: 0, first: '', last: '', fixes: [], jobs: new Map(), prizes: new Map(), jarStyle: null });
    const k = byKid.get(e.kidId);
    if (e.type === 'pref') {
      if (e.key === 'jarStyle') k.jarStyle ??= e.value;
      continue;
    }
    k.entries++;
    k.last ||= e.at || '';
    k.first = e.at || k.first;
    if (undone.has(e.id)) continue;
    if (e.type === 'adjust') k.fixes.push({ label: e.label, amount: e.amount, at: e.at });
    if (e.type === 'earn' && e.label && e.emoji !== '📋') {
      const j = k.jobs.get(e.label);
      if (j) j.times++;
      else k.jobs.set(e.label, { name: e.label, emoji: e.emoji, stickers: e.amount, times: 1, last: e.at });
    }
    if (e.type === 'redeem' && e.label && !k.prizes.has(e.label)) k.prizes.set(e.label, { name: e.label, emoji: e.emoji, tier: e.tier });
  }
  return [...byKid.values()].filter((k) => k.entries).map((k) => ({ ...k, jobs: [...k.jobs.values()], prizes: [...k.prizes.values()] })).sort((a, b) => b.entries - a.entries);
}

/** A kid for the list again, from what the history says about them (`k`, see kidsInHistory) and who they are. */
export function kidFromHistory(k, { name, avatar, sticker, color, fish } = {}) {
  const prizes = k.prizes.length ? k.prizes : defaultData().kids[0].prizes;
  return {
    id: k.id, name, avatar: avatar || '🙂', sticker: sticker || '⭐', color: color || '#f97316',
    ...(fish ? { fish } : {}), ...(k.jarStyle ? { jarStyle: k.jarStyle } : {}),
    jobs: k.jobs.map((j) => ({ id: uid(), name: j.name, emoji: j.emoji, stickers: j.stickers })),
    prizes: prizes.map((p) => ({ id: uid(), name: p.name, emoji: p.emoji, tier: p.tier })),
    wishes: [],
  };
}

export const sortedTiers = (d) => [...d.settings.tiers].sort((a, b) => a.cost - b.cost);

/*
 * Tidies the history: keeps everything from `cutoff` (an ISO time) on as it is, and replaces the older
 * entries with one "Stickers from before" entry per kid, so every kid's total stays exactly the same.
 * Kept too: each kid's latest older setting (pref), unless a newer one replaces it. An undo is kept only
 * if what it undid is kept (otherwise both are folded in).
 * Returns { doc, removed (how many entries go), carries (the new entries) }, or null if a total would change.
 */
export function tidyHistory(d, cutoff) {
  const recent = (e) => (e.at || '') >= cutoff;
  const byId = new Map(d.events.map((e) => [e.id, e]));
  const keep = d.events.filter((e) => recent(e) && (e.type !== 'undo' || (byId.has(e.ref) && recent(byId.get(e.ref)))));
  const prefKey = (e) => `${e.kidId}|${e.key}`;
  const keptPrefs = new Set(keep.filter((e) => e.type === 'pref').map(prefKey));
  const oldPrefs = new Map();
  for (const e of d.events) {
    if (e.type !== 'pref' || recent(e) || keptPrefs.has(prefKey(e))) continue;
    const had = oldPrefs.get(prefKey(e));
    if (!had || (e.at || '') >= (had.at || '')) oldPrefs.set(prefKey(e), e);
  }
  keep.push(...oldPrefs.values());
  const before = new Date(new Date(cutoff).getTime() - 1000).toISOString();
  const carries = [];
  const older = { events: d.events.filter((e) => e.type === 'undo' || !recent(e)) };
  for (const k of d.kids) {
    const diff = balance(older, k.id); // what they had then
    if (diff) carries.push({ id: uid(), type: diff > 0 ? 'earn' : 'adjust', kidId: k.id, amount: diff, label: 'Stickers from before', emoji: '📋', at: before });
  }
  const doc = { ...d, events: [...carries, ...keep] };
  if (d.kids.some((k) => balance(doc, k.id) !== balance(d, k.id))) return null;
  return { doc, removed: d.events.length - keep.length, carries };
}
