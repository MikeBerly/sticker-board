// Sticker totals: a total below zero never swallows new stickers.
import { test } from 'node:test';
import assert from 'node:assert';
import { balance, backToZero, normalize } from '../model.js';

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
  d.events.push(backToZero(d, 'a'));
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
