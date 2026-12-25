// Every jar style draws at any number of stickers; the dinosaur ones react to every single sticker.
import { test } from 'node:test';
import assert from 'node:assert';
import { JAR_STYLES } from '../jars.js';

const draw = (id, bal, prevBal, costs = [5, 10, 20, 30]) => {
  const tiers = costs.map((cost, i) => ({ id: `t${i}`, cost, emoji: '🎁' })), top = costs.at(-1);
  return JAR_STYLES[id].draw({ kid: { id: 'k', name: 'K' }, y: 200, from: 0, key: 'k1', color: '#2ec27e', bal, prevBal, full: bal >= top, marks: () => '', tiers, top });
};
for (const id of Object.keys(JAR_STYLES))
  test(`${id} draws from empty to overflowing`, () => {
    for (const [now, before] of [[0, 0], [1, 0], [5, 4], [12, 12], [30, 29], [45, 44], [3, 13]]) assert.doesNotMatch(draw(id, now, before), /undefined|NaN/, `${before} to ${now}`);
  });
for (const [id, sign] of [['dinoparade', 'j-pop'], ['feedtrex', 'j-feed'], ['volcano', 'j-float']])
  test(`${id}: every sticker does something, even when prizes cost a lot`, () => {
    for (const costs of [[5, 10, 20, 30], [50, 100, 200, 400]])
      for (let n = 1; n <= costs.at(-1) + 5; n++) {
        assert.ok(draw(id, n, n - 1, costs).includes(sign), `sticker ${n}`);
        if (n < costs.at(-1)) assert.notEqual(draw(id, n, n, costs), draw(id, n - 1, n - 1, costs), `the picture is the same after sticker ${n}`);
      }
  });
