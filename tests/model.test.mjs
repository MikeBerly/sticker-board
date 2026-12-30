// Sticker totals: a total below zero never swallows new stickers.
import { test } from 'node:test';
import assert from 'node:assert';
import { balance, backToZero, normalize, tidyHistory, kidsInHistory, kidFromHistory } from '../model.js';

const at = (n) => new Date(Date.UTC(2026, 0, n)).toISOString();
const board = (...events) => ({ kids: [{ id: 'a' }, { id: 'b' }], events: events.map((e, i) => ({ id: `e${i}`, kidId: 'a', at: at(i + 1), ...e })) });
const earn = (d, n) => d.events.push({ id: `new${d.events.length}`, type: 'earn', kidId: 'a', amount: n, at: at(20) });

test('a total at or above zero is left alone', () => {
  assert.equal(backToZero(board(), 'a'), null);
  assert.equal(backToZero(board({ type: 'earn', amount: 3 }), 'a'), null);
});
test('stickers undone after they were spent: the next sticker still shows', () => {
  const d = board({ type: 'earn', amount: 20 }, { type: 'redeem', amount: 20 }, { type: 'undo', ref: 'e0' });
  assert.equal(balance(d, 'a'), -20);
  d.events.push(backToZero(d, 'a', at(19)));
  assert.equal(balance(d, 'a'), 0);
  earn(d, 1);
  assert.equal(balance(d, 'a'), 1);
  assert.equal(balance(normalize(d), 'a'), 1);
  assert.equal(backToZero(d, 'a'), null);
});
test('two iPads fixing the same total make one entry', () => {
  const d = board({ type: 'earn', amount: 5 }, { type: 'adjust', amount: -5 }, { type: 'adjust', amount: -5 });
  const other = { ...d, events: [...d.events].reverse() };
  assert.equal(backToZero(d, 'a').id, backToZero(other, 'a').id);
});
test('"Set to 40" means 40, also when two devices set it, each with a difference of its own', () => {
  const d = board({ type: 'earn', amount: 2900 }, { type: 'adjust', label: 'Set to 40', amount: -2860 }, { type: 'adjust', label: 'Set to 40', amount: -2860 }, { type: 'earn', amount: 3 }, { type: 'redeem', amount: 10 });
  assert.equal(balance(d, 'a'), 33);
  assert.equal(balance({ ...d, events: [...d.events].reverse() }, 'a'), 33);
  assert.equal(balance(normalize(d), 'a'), 33);
  // entries from before that arrive later, or are undone later, don't change what was set
  d.events.push({ id: 'late', type: 'earn', kidId: 'a', amount: 50, at: at(1) }, { id: 'u', type: 'undo', ref: 'e0', kidId: 'a', at: at(9) });
  assert.equal(balance(d, 'a'), 33);
  // the last one undone: the one before counts
  d.events.push({ id: 'u2', type: 'undo', ref: 'e2', kidId: 'a', at: at(9) });
  assert.equal(balance(d, 'a'), 33);
  d.events.push({ id: 'u3', type: 'undo', ref: 'e1', kidId: 'a', at: at(9) });
  assert.equal(balance(d, 'a'), 50 + 3 - 10);
});
test('tidying keeps every total, wherever the counts were set', () => {
  const E = [{ type: 'earn', amount: 90 }, { type: 'adjust', label: 'Set to 12', amount: -500 }, { type: 'earn', amount: 4 }, { type: 'redeem', amount: 30 }, { type: 'adjust', id: 'zero-e3', amount: 14, label: 'Back to zero' }, { type: 'earn', amount: 6 }, { type: 'adjust', label: 'Set to 20', amount: 7 }, { type: 'earn', amount: 1 }];
  for (let cut = 1; cut <= E.length + 1; cut++) {
    const d = { ...board(...E), kids: [{ id: 'a' }] }, t = tidyHistory(d, at(cut));
    assert.equal(balance(d, 'a'), 21);
    assert.ok(t, `cut before ${cut}`);
    assert.equal(balance(t.doc, 'a'), 21);
  }
});
test('a kid who is not on the list any more can be put back from the history', () => {
  const d = board({ type: 'earn', amount: 2, label: 'Tidy up', emoji: '🧺' }, { type: 'earn', amount: 3, label: 'Tidy up', emoji: '🧺' }, { type: 'redeem', amount: 1, label: 'Sticker book', emoji: '📚', tier: 'small' }, { type: 'pref', key: 'jarStyle', value: 'castle' }, { type: 'earn', amount: 1, kidId: 'b', label: 'Dishes', emoji: '🍽️' });
  const [a, b] = kidsInHistory(d.events), k = kidFromHistory(a, { name: 'Ana', color: '#112233' });
  assert.deepEqual([a.id, a.total, a.entries, b.id, b.total], ['a', 4, 3, 'b', 1]);
  assert.deepEqual([k.id, k.name, k.jarStyle, k.jobs.map((j) => `${j.name} ${j.stickers}`), k.prizes.map((p) => `${p.name} ${p.tier}`)], ['a', 'Ana', 'castle', ['Tidy up 3'], ['Sticker book small']]);
  assert.equal(kidFromHistory(b, { name: 'Leo' }).prizes.length, 4, 'the starter prizes, if none are known');
  assert.equal(balance(normalize({ ...d, kids: [k] }), 'a'), 4);
});
