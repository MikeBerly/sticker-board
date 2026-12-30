// What an iPad shows when its connection is bad, its copy is old, or it is signed in as someone else. It may show
// an older board, and says so; it may never show a board that isn't one (old kids with no stickers, the starter
// kids), and never take kids or stickers away from the others.
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { serve } from './server.mjs';
import { cloud } from './fake-cloud.mjs';
import { mergeMeta } from '../model.js';

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  ({ chromium } = createRequire(execSync('npm root -g').toString().trim() + '/x.js')('playwright'));
}
let site, browser;
before(async () => ((site = await serve()), (browser = await chromium.launch())));
after(async () => (await browser?.close(), site?.close()));

const pinHash = 'sha256:' + createHash('sha256').update('sticker-board:1234').digest('hex');
const kid = (id, name) => ({ id, name, avatar: '🦄', color: '#ff5fa2', sticker: '⭐', jobs: [{ id: `j-${id}`, name: 'Brush teeth', emoji: '🪥', stickers: 1 }], prizes: [], wishes: [] });
const KIDS = [kid('a', 'Ana'), kid('l', 'Leo'), kid('m', 'Mia'), kid('z', 'Zoe')], TOTALS = [31, 24, 9, 5];
const ALL = 'Ana 31, Leo 24, Mia 9, Zoe 5', TWO = 'Ana 31, Leo 24';
const T0 = Date.now() - 864e5;
function docs(n) {
  const d = { 'families/family': { schemaVersion: 2, settings: { tiers: [], pinHash, sound: false }, kids: KIDS.slice(0, n), rev: null } };
  KIDS.slice(0, n).forEach((k, i) => (d[`families/family/events/e${i}`] = { id: `e${i}`, type: 'earn', kidId: k.id, amount: TOTALS[i], label: 'Stickers from before', emoji: '📋', at: new Date(T0).toISOString(), syncedAt: T0 }));
  return d;
}
/** An iPad: `has` is what it had saved: 'copy' (a good copy of the board when it had two kids), 'bad' (what an
 *  older version saved without internet), 'leftovers' (only the Game Room was used here), or nothing. */
async function ipad(has, net, user = 'parent', server = docs(4)) {
  const c = cloud(server), it = { net }, ctx = await browser.newContext({ viewport: { width: 1080, height: 810 } });
  await c.on(ctx, it);
  const page = await ctx.newPage(), old = docs(2), fam = old['families/family'];
  await page.goto(site.url + 'icon.svg');
  await page.evaluate(async ([has, user, fam, events, T0]) => {
    localStorage.setItem('fake.user', JSON.stringify(user));
    if (has) localStorage.setItem('fake.cache', JSON.stringify({ 'families/family': fam }));
    const board = { schemaVersion: fam.schemaVersion, settings: fam.settings, kids: fam.kids }, unsent = { id: 'mine', type: 'earn', kidId: 'a', amount: 1, label: 'x', emoji: 'x', at: new Date().toISOString() };
    const rec = has === 'copy' ? { v: 2, family: 'family', doc: { ...board, events }, synced: true, at: T0, rev: null, unsent: [], seenAt: T0 } : has === 'bad' ? { family: 'family', doc: { ...board, events: [unsent] }, synced: true, at: 0, rev: null, unsent: ['mine'], savedAt: T0 } : null;
    if (has === 'bad') localStorage.setItem('fake.queue', JSON.stringify([['families/family', fam]])); // a setting changed on that board, still to be sent
    if (has === 'bad') localStorage.setItem('stickerBoard.syncCheck', JSON.stringify({ family: 'family', fullAt: Date.now() })); // that version thought it had just downloaded everything
    if (rec) await new Promise((res, rej) => { const o = indexedDB.open('stickerBoard', 1); o.onupgradeneeded = () => o.result.createObjectStore('copies'); o.onerror = rej; o.onsuccess = () => { const t = o.result.transaction('copies', 'readwrite'); t.objectStore('copies').put(rec, 'synced'); t.oncomplete = () => (o.result.close(), res()); }; });
  }, [has, user, fam, Object.values(old).filter((d) => d.type), T0]);
  await page.goto(site.url);
  const kids = () => page.evaluate(() => [...document.querySelectorAll('.kid-card')].map((k) => `${k.querySelector('.kid-name').textContent} ${k.querySelector('.total').textContent.trim()}`).join(', '));
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 20000 });
  const shows = (text) => until((t) => [...document.querySelectorAll('.kid-card')].map((k) => `${k.querySelector('.kid-name').textContent} ${k.querySelector('.total').textContent.trim()}`).join(', ') === t, text);
  const screen = (text) => until((t) => document.querySelector('#app').textContent.includes(t), text);
  const pin = async () => { await page.waitForSelector('.pin'); for (const k of '1234') await page.click(`.pin [data-k="${k}"]`); };
  return { c, it, page, kids, shows, screen, until, pin, done: () => ctx.close() };
}

test('bad connections', { concurrency: 4 }, async (t) => {
  await Promise.all([
    ...['leftovers', 'bad', null].map((has) => t.test(`no connection, ${has || 'nothing'} saved: it asks for the internet, and comes up by itself`, async () => {
      const p = await ipad(has, 'off');
      await p.screen('needs the internet');
      await p.page.reload();
      await p.screen('needs the internet');
      assert.equal(await p.kids(), '');
      p.it.net = 'ok';
      // a sticker given on the wrong board counts all the same
      await p.shows(has === 'bad' ? ALL.replace('31', '32') : ALL);
      await p.page.waitForTimeout(600);
      assert.equal(p.c.docs['families/family'].kids.length, 4, 'nobody was taken off the list');
      if (has === 'bad') assert.ok(p.c.docs['families/family/events/mine']);
      await p.done();
    })),
    t.test('the library cannot load: no starter kids', async () => {
      const p = await ipad(null, 'nosdk');
      await p.screen('needs the internet');
      assert.equal(await p.kids(), '');
      await p.done();
    }),
    t.test('an older board says how old it is, and a sticker given on it takes no kids away', async () => {
      const p = await ipad('copy', 'off');
      await p.shows(TWO);
      await p.page.waitForSelector('.stale');
      assert.match(await p.page.textContent('.stale'), /Not connected\. These are the stickers from \w+day, /);
      await p.page.click('.kid-card');
      await p.page.click('.job');
      await p.pin();
      await p.until(() => document.querySelector('.big-total b')?.textContent === '32');
      await p.page.goto(site.url + '#/');
      p.it.net = 'ok';
      await p.shows(ALL.replace('31', '32'));
      await p.until(() => !document.querySelector('.stale'));
      assert.deepEqual(p.c.docs['families/family'].kids.map((k) => k.name), ['Ana', 'Leo', 'Mia', 'Zoe']);
      await p.done();
    }),
    t.test('a kid added while out of touch joins the others', async () => {
      const p = await ipad('copy', 'off');
      await p.shows(TWO);
      await p.page.click('[data-action="open-settings"]');
      await p.pin();
      await p.page.click('[data-action="add-kid"]');
      await p.page.waitForTimeout(900);
      await p.page.goto(site.url); // closed and opened again, still without a connection
      await p.page.reload();
      await p.shows(`${TWO}, New kid 0`);
      p.it.net = 'ok';
      await p.shows(`${ALL}, New kid 0`);
      await p.until(() => true);
      for (let i = 0; i < 40 && p.c.docs['families/family'].kids.length < 5; i++) await p.page.waitForTimeout(100);
      assert.deepEqual(p.c.docs['families/family'].kids.map((k) => k.name), ['Ana', 'Leo', 'Mia', 'Zoe', 'New kid']);
      await p.done();
    }),
    t.test('signed in as a guest (by the Game Room): a grown-up signs in, and the board is there', async () => {
      const p = await ipad('copy', 'ok', 'guest');
      await p.page.waitForSelector('#signin-form');
      await p.page.fill('[name=email]', 'parent@example.com');
      await p.page.fill('[name=password]', 'x');
      await p.page.click('#signin-form .btn');
      await p.shows(ALL);
      await p.done();
    }),
    t.test('signed in as someone who may not read the board: it says so', async () => {
      const p = await ipad('copy', 'ok', 'stranger');
      await p.page.waitForSelector('.stale [data-action="sign-in-again"]');
      assert.equal(await p.kids(), TWO);
      await p.done();
    }),
    t.test('everything in order: the board, and no notice', async () => {
      const p = await ipad('copy', 'ok');
      await p.shows(ALL);
      await p.page.waitForTimeout(500);
      assert.equal(await p.page.$('.stale'), null);
      await p.done();
    }),
  ]);
});

// The list of kids online was replaced by an old one with other ids: everybody at 0, and the real kids nowhere.
const swapped = () => {
  const d = docs(4);
  d['families/family'] = { ...d['families/family'], kids: [kid('x1', 'Ana'), kid('x2', 'Leo')] };
  d['families/family/live/players'] = { list: Object.fromEntries(KIDS.map((k) => [k.id, { id: k.id, name: k.name, avatar: k.avatar }])) };
  return d;
};
test('kids gone from the list', { concurrency: 3 }, async (t) => {
  await Promise.all([
    t.test('the board says something may be missing, and shows what is stored, without changing anything', async () => {
      const p = await ipad(null, 'ok', 'parent', swapped()), was = JSON.stringify(p.c.docs);
      await p.shows('Ana 0, Leo 0');
      await p.page.click('.stale [data-action="check-stored"]');
      await p.page.waitForSelector('.stored');
      const text = await p.page.textContent('.stored');
      for (const [i, k] of KIDS.entries()) assert.match(text, new RegExp(`${k.id} NOT ON THE LIST \\(${k.name}\\): ${TOTALS[i]} stickers, 1 entries`));
      assert.match(text, /Entries online: 4\. On this device: 4/);
      assert.equal(JSON.stringify(p.c.docs), was);
      await p.done();
    }),
    t.test('an iPad that had the real kids remembers them, and puts them back', async () => {
      const p = await ipad('copy', 'ok', 'parent', swapped());
      await p.shows('Ana 0, Leo 0, Ana 31, Leo 24');
      const before = await p.page.evaluate(() => JSON.parse(localStorage.getItem('stickerBoard.kidsBefore')));
      assert.deepEqual(Object.values(before).map((k) => [k.kid.id, k.kid.name, k.kid.jobs.length]), [['a', 'Ana', 1], ['l', 'Leo', 1]]);
      await p.done();
    }),
    t.test('removing a kid deletes only that kid’s entries, not those of kids who are not shown', async () => {
      const p = await ipad(null, 'ok', 'parent', swapped());
      p.c.docs['families/family/events/x'] = { id: 'x', type: 'earn', kidId: 'x2', amount: 2, label: 'x', emoji: 'x', at: new Date().toISOString(), syncedAt: Date.now() };
      await p.shows('Ana 0, Leo 2');
      await p.page.click('[data-action="open-settings"]');
      await p.pin();
      await p.page.click('[data-action="del-kid"][data-kid="x2"]');
      await p.page.click('[data-k="yes"]');
      for (let i = 0; i < 50 && p.c.docs['families/family'].kids.length > 1; i++) await p.page.waitForTimeout(100);
      assert.deepEqual(p.c.docs['families/family'].kids.map((k) => k.name), ['Ana']);
      assert.deepEqual(Object.keys(p.c.docs).filter((d) => d.includes('/events/')).map((d) => d.split('/').pop()).sort(), ['e0', 'e1', 'e2', 'e3']);
      await p.done();
    }),
  ]);
});

// What an old version of the app left behind: an old list without Mia, a count set twice (so the total is far below
// zero), entries without a time stamp (which the other devices never get), and a job gone from the list.
const muddle = () => {
  const d = docs(3), now = Date.now(), ev = (id, kidId, hoursAgo, o, stamped = true) => (d[`families/family/events/${id}`] = { id, kidId, type: 'earn', amount: 1, label: 'Brush teeth', emoji: '🪥', at: new Date(now - hoursAgo * 36e5).toISOString(), ...(stamped ? { syncedAt: now - hoursAgo * 36e5 } : {}), ...o });
  d['families/family'].kids = KIDS.slice(0, 2);
  ev('s1', 'a', 20, { amount: 900 }, false);
  ev('c1', 'a', 19, { type: 'adjust', amount: -891, label: 'Set to 40', emoji: '⚖️' });
  ev('c2', 'a', 18, { type: 'adjust', amount: -891, label: 'Set to 40', emoji: '⚖️' });
  ev('p1', 'a', 17, { amount: 2, label: 'Tidy up', emoji: '🧺' }, false);
  ev('m1', 'm', 5, { amount: 3, label: 'Set the table', emoji: '🍽️' });
  return d;
};
const plain = (c, id) => Object.entries(c.docs).filter(([p, e]) => p.includes('/events/') && e.kidId === id).reduce((n, [, e]) => n + (e.type === 'redeem' ? -e.amount : e.amount), 0);
test('putting it right', { concurrency: 3 }, async (t) => {
  await Promise.all([
    t.test('the kid is back with everything, the totals are right on every version, and nothing was deleted', async () => {
      const p = await ipad('copy', 'ok', 'parent', muddle()), had = Object.keys(p.c.docs);
      await p.page.click('.stale [data-action="check-stored"]');
      await p.page.waitForSelector('[data-action="put-right"]');
      assert.match(await p.page.textContent('.stored'), /missing 2 \(2 without a time stamp\)/);
      assert.deepEqual(await p.page.$$eval('.put-count', (l) => l.map((x) => +x.value)), [42, 24, 12]);
      await p.page.click('[data-action="put-right"]');
      assert.equal(p.c.docs['families/family'].kids.length, 2, 'not without a name');
      await p.page.fill('#put-name-m', 'Mia');
      await p.page.fill('#put-n-l', '25');
      await p.page.click('[data-action="put-right"]');
      await p.pin();
      await p.shows('Ana 42, Leo 25, Mia 12');
      for (let i = 0; i < 50 && p.c.docs['families/family'].kids.length < 3; i++) await p.page.waitForTimeout(100);
      await p.page.waitForTimeout(500);
      assert.deepEqual(p.c.docs['families/family'].kids.map((k) => `${k.name}: ${k.jobs.map((j) => j.name).join(', ')}`), ['Ana: Brush teeth, Tidy up', 'Leo: Brush teeth', 'Mia: Set the table']);
      assert.deepEqual(['a', 'l', 'm'].map((id) => plain(p.c, id)), [42, 25, 12], 'also for a version that just adds up');
      assert.ok(had.every((d) => p.c.docs[d]), 'nothing deleted');
      assert.equal(await p.page.$('.stale'), null);
      await p.page.reload();
      await p.shows('Ana 42, Leo 25, Mia 12');
      await p.done();
    }),
    t.test('an old list without a kid who still has stickers: the kid is put back by itself', async () => {
      const p = await ipad('copy', 'ok', 'parent', docs(2));
      await p.shows(TWO);
      await p.until(() => !document.querySelector('.stale'));
      p.c.docs['families/family'] = { ...p.c.docs['families/family'], kids: KIDS.slice(0, 1), updatedAt: 1 };
      for (let i = 0; i < 50 && p.c.docs['families/family'].kids.length < 2; i++) await p.page.waitForTimeout(100);
      assert.deepEqual(p.c.docs['families/family'].kids.map((k) => k.name), ['Ana', 'Leo']);
      assert.equal(await p.kids(), TWO);
      await p.done();
    }),
    t.test('a kid removed on purpose stays removed', async () => {
      const p = await ipad('copy', 'ok', 'parent', docs(2));
      await p.shows(TWO);
      delete p.c.docs['families/family/events/e1'];
      p.c.docs['families/family'] = { ...p.c.docs['families/family'], kids: KIDS.slice(0, 1), rev: 77, removed: { rev: 77, ids: ['e1'] } };
      await p.shows('Ana 31');
      await p.page.waitForTimeout(1200);
      assert.deepEqual([await p.kids(), p.c.docs['families/family'].kids.length, await p.page.$('.stale')], ['Ana 31', 1, null]);
      await p.done();
    }),
  ]);
});

test('changes made out of touch go into the list as it is now', () => {
  const base = { schemaVersion: 2, settings: { sound: true, brushSeconds: 60 }, kids: [kid('a', 'Ana'), kid('l', 'Leo'), kid('m', 'Mia')] };
  const mine = { ...base, settings: { sound: true, brushSeconds: 90 }, kids: [{ ...base.kids[0], avatar: '🐸' }, base.kids[1], kid('n', 'Nia')] }; // changed Ana, removed Mia, added Nia
  const theirs = { ...base, settings: { sound: false, brushSeconds: 60 }, kids: [{ ...base.kids[0], name: 'Anna' }, base.kids[2], kid('z', 'Zoe')] }; // renamed Ana, removed Leo, added Zoe
  const m = mergeMeta(base, mine, theirs);
  assert.deepEqual(m.settings, { sound: false, brushSeconds: 90 });
  assert.deepEqual(m.kids.map((k) => `${k.avatar} ${k.name}`), ['🐸 Anna', '🦄 Zoe', '🦄 Nia']);
  assert.deepEqual(mergeMeta(base, base, theirs), theirs);
});
