// Opens every page on iPad-sized screens: it must draw, fit the width, and throw no errors.
// SHOTS=folder also saves a picture of each.
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { serve } from './server.mjs';

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  ({ chromium } = createRequire(execSync('npm root -g').toString().trim() + '/x.js')('playwright'));
}
const pages = ['', 'kid/shae', 'kid/shae/redeem', 'kid/shae/wishes', 'kid/shae/history', 'kid/shae/brush'];
const jobs = [['Brush teeth', '🪥', 1], ['Tidy room', '🧹', 2], ['Set the table', '🍽️', 1], ['Kind words', '💛', 1], ['Get dressed', '👕', 1], ['Feed the dog', '🐶', 2]].map(([name, emoji, stickers], i) => ({ id: `j${i}`, name, emoji, stickers }));
const kid = (id, name, avatar, color) => ({ id, name, avatar, color, sticker: '⭐', jobs, prizes: [], wishes: [] });
const board = { kids: [kid('shae', 'Shae', '🦄', '#ff5fa2'), kid('ellis', 'Ellis', '🦖', '#3fa7ff'), kid('g', 'Grandma Rosalind', '🌻', '#2ec27e')], events: ['shae', 'ellis', 'g'].map((kidId, i) => ({ id: `e${i}`, type: 'earn', kidId, amount: 14 - i, label: 'Tidy room', emoji: '🧹', at: new Date().toISOString() })) };

let site, browser;
before(async () => ((site = await serve()), (browser = await chromium.launch())));
after(async () => (await browser?.close(), site?.close()));

for (const [shape, width, height] of [['landscape', 1080, 810], ['portrait', 810, 1080]])
  test(shape, { concurrency: 4 }, async (t) => {
    await Promise.all(pages.map((p) => t.test(p || 'board', async () => {
      const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && !/404/.test(m.text()) && errors.push(m.text()));
      await page.addInitScript((d) => localStorage.setItem('stickerBoard.v1', JSON.stringify(d)), board);
      await page.goto(`${site.url}#/${p}`);
      await page.waitForFunction(() => window.__appStarted && document.querySelector('#app main'));
      await page.waitForTimeout(700);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${shape}-${p.replace(/\W+/g, '_') || 'board'}.png` });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      const at = await page.evaluate(() => location.hash);
      await ctx.close();
      assert.deepEqual(errors, []);
      assert.ok(over <= 0, `${over}px too wide`);
      if (p) assert.ok(at.startsWith('#/' + p.replace(/\/$/, '')), `went to ${at} instead`);
    })));
  });
