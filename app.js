/*
 * app.js — screens and interactions. Never touches storage directly; it goes through store.js.
 */
import store from './store.js';
import { defaultData, normalize, backToZero, balance, addedUp, undoneIds, sortedTiers, uid, tidyHistory, kidFromHistory } from './model.js';
import { EMOJI_GROUPS, suggestEmoji } from './emoji.js';
import { IDEAS } from './ideas.js';
import { JAR_STYLES, JAR_FLOOR, JAR_SPAN } from './jars.js';
import { createFun } from './fun.js';
import { getAudio } from './sound.js';
import { speechOn, setSpeech, say as speak } from './speech.js';
import { FISH_LOOKS, FISH_TANKS, FISH_DECOR, fishFor, startFishFeeding } from './fish.js';

const UNLOCK_MINUTES = 5;
const GAME_ROOM_URL = '../game-room/'; // the games' own app (GitHub repo game-room, next to this one)
const RELOAD_AFTER_AWAY_MS = 10 * 60000; // reopening the app after this long loads the newest version
// Where the 🔍 button searches. The item's name goes on the end of each address.
const SEARCH_SITES = [
  ['Amazon.ca', 'https://www.amazon.ca/s?k='],
  ['Walmart.ca', 'https://www.walmart.ca/search?q='],
];
const POTION_COLORS = ['#8b5cf6', '#6366f1', '#0ea5e9', '#14b8a6', '#22c55e', '#eab308', '#f97316', '#ef4444', '#ec4899', '#a16207'];
const app = document.getElementById('app');
const modalRoot = document.getElementById('modal');
const toastEl = document.getElementById('toast');

let data;
let unlockedUntil = 0;
let lockTimer = null;
let pop = null; // { kidId, from }: animate that kid's jar from an earlier level on the next render
let selecting = null; // { kidId, ids: Set } while picking several history entries to undo at once
let play = null; // { kidId, extra }: pretend stickers in Play mode (never saved)
let showUndone = false; // history: also list entries that were undone
let historyFilter = 'all'; // which history entries are shown (and can be picked): 'all', 'earn' or 'redeem'
const isHistoryEntry = (e) => e.type === 'earn' || e.type === 'redeem' || e.type === 'adjust';
// Adjustments show with stickers earned.
const shownInHistory = (e) => isHistoryEntry(e) && (historyFilter === 'all' || (e.type === 'adjust' ? 'earn' : e.type) === historyFilter);
const signed = (e) => (e.type === 'redeem' ? -e.amount : e.amount);
const amountText = (e) => `${signed(e) >= 0 ? '+' : '−'}${Math.abs(signed(e))}`;

/* ---------- helpers ---------- */
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const TIDY_DAYS = 14; // Tidy up history keeps this many days as they are (see tidyUp)
const kidById = (id) => data.kids.find((k) => k.id === id);
const tierById = (id) => data.settings.tiers.find((t) => t.id === id);
const kidHref = (kid, sub = '') => `#/kid/${encodeURIComponent(kid.id)}${sub ? '/' + sub : ''}`;
const nowIso = () => new Date().toISOString();

function firstGrapheme(s) {
  s = String(s).trim();
  if (!s) return '';
  if (window.Intl?.Segmenter) return [...new Intl.Segmenter().segment(s)][0].segment;
  return [...s][0];
}

function toInt(v, min, max) {
  if (String(v).trim() === '') return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
}

async function commit(opts) {
  try {
    await store.save(data, opts);
  } catch (err) {
    console.error(err);
    toast(store.syncUnavailable ? `⚠️ ${err.message}` : "⚠️ Couldn't save. Try exporting a backup.");
  }
}

/* ---------- grown-up lock ---------- */
const isUnlocked = () => Date.now() < unlockedUntil;

function extendUnlock() {
  unlockedUntil = Date.now() + UNLOCK_MINUTES * 60000;
  clearTimeout(lockTimer);
  lockTimer = setTimeout(() => {
    unlockedUntil = 0;
    render();
  }, UNLOCK_MINUTES * 60000 + 50);
}

async function requireParent() {
  if (isUnlocked()) {
    extendUnlock();
    return true;
  }
  const ok = await pinPad();
  if (ok) {
    extendUnlock();
    render();
  }
  return ok;
}

async function hashPin(pin) {
  const text = 'sticker-board:' + pin;
  if (window.crypto?.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return 'sha256:' + [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 5381;
  for (const c of text) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return 'djb2:' + h.toString(16);
}

function pinPad(forceCreate = false) {
  return new Promise((resolve) => {
    const mode = forceCreate || !data.settings.pinHash ? 'create' : 'enter';
    let entry = '';
    let first = null;
    let busy = false;
    const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-k="${n}">${n}</button>`).join('');
    const s = openModal(`
      <div class="pin">
        <h2 class="pin-title"></h2>
        <p class="pin-sub"></p>
        <div class="dots"></div>
        <div class="keys">${keys}
          <button data-k="cancel" class="k-text">Cancel</button>
          <button data-k="0">0</button>
          <button data-k="del" aria-label="Delete">⌫</button>
        </div>
        ${mode === 'enter' ? '<button class="link" data-k="forgot">Forgot PIN?</button>' : ''}
      </div>`);
    const title = s.querySelector('.pin-title');
    const sub = s.querySelector('.pin-sub');
    const dots = s.querySelector('.dots');

    function paint(msg) {
      title.textContent = mode === 'enter' ? 'Grown-ups only 🔒' : first == null ? 'Make a grown-up PIN' : 'Type it again';
      sub.textContent =
        msg || (mode === 'enter' ? 'Enter the 4-digit PIN' : first == null ? "Pick 4 digits the kids won't guess" : 'Just to be sure');
      dots.innerHTML = [0, 1, 2, 3].map((i) => `<span class="${i < entry.length ? 'on' : ''}"></span>`).join('');
    }
    function shake(msg) {
      entry = '';
      paint(msg);
      dots.classList.remove('shake');
      void dots.offsetWidth;
      dots.classList.add('shake');
    }
    paint();

    s.addEventListener('click', (e) => press(e.target.closest('[data-k]')?.dataset.k));

    // Typing on a keyboard works too: digits, Backspace/Delete, Escape.
    function onKey(e) {
      if (!s.isConnected) return document.removeEventListener('keydown', onKey);
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      let k = null;
      if (/^[0-9]$/.test(e.key)) k = e.key;
      else if (e.key === 'Backspace' || e.key === 'Delete') k = 'del';
      else if (e.key === 'Escape') k = 'cancel';
      if (k == null) return;
      e.preventDefault();
      press(k);
    }
    document.addEventListener('keydown', onKey);

    async function press(k) {
      if (k == null || busy) return;
      if (k === 'cancel') {
        closeModal();
        return resolve(false);
      }
      if (k === 'forgot') {
        closeModal();
        const ok = await grownUpCheck();
        return resolve(ok ? await pinPad(true) : false);
      }
      if (k === 'del') {
        entry = entry.slice(0, -1);
        return paint();
      }
      if (entry.length >= 4) return;
      entry += k;
      paint();
      if (entry.length < 4) return;

      busy = true;
      const h = await hashPin(entry);
      busy = false;
      if (mode === 'enter') {
        if (h === data.settings.pinHash) {
          closeModal();
          resolve(true);
        } else shake('Not quite. Try again.');
      } else if (first == null) {
        first = h;
        entry = '';
        paint();
      } else if (first === h) {
        data.settings.pinHash = h;
        await commit();
        closeModal();
        resolve(true);
      } else {
        first = null;
        shake("Those didn't match. Start again.");
      }
    }
  });
}

function grownUpCheck() {
  return new Promise((resolve) => {
    const a = 6 + Math.floor(Math.random() * 4);
    const b = 6 + Math.floor(Math.random() * 4);
    const s = openModal(`
      <form class="gate">
        <h2>Grown-up check</h2>
        <p>To set a new PIN, what is ${a} × ${b}?</p>
        <input class="field wide" inputmode="numeric" autocomplete="off" required>
        <p class="err" hidden>Not quite.</p>
        <div class="row end">
          <button type="button" class="btn ghost" data-k="no">Cancel</button>
          <button class="btn">Continue</button>
        </div>
      </form>`);
    const input = s.querySelector('input');
    setTimeout(() => input.focus(), 50);
    s.querySelector('[data-k=no]').onclick = () => {
      closeModal();
      resolve(false);
    };
    s.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      if (Number(input.value) === a * b) {
        closeModal();
        resolve(true);
      } else {
        s.querySelector('.err').hidden = false;
        input.value = '';
      }
    };
  });
}

/* ---------- modals, toasts, fun ---------- */
function openModal(html, extraClass = '') {
  modalRoot.innerHTML = `<div class="backdrop"><div class="sheet ${extraClass}" role="dialog" aria-modal="true">${html}</div></div>`;
  modalRoot.hidden = false;
  return modalRoot.querySelector('.sheet');
}
function closeModal() {
  modalRoot.hidden = true;
  modalRoot.innerHTML = '';
}

function confirmDialog(title, body, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    const s = openModal(`
      <h2>${esc(title)}</h2>
      <p>${esc(body)}</p>
      <div class="row end">
        <button class="btn ghost" data-k="no">Cancel</button>
        <button class="btn ${danger ? 'danger' : 'go'}" data-k="yes">${esc(okLabel)}</button>
      </div>`);
    s.addEventListener('click', (e) => {
      const k = e.target.closest('[data-k]')?.dataset.k;
      if (!k) return;
      closeModal();
      resolve(k === 'yes');
    });
  });
}

function promptDialog(title, body, placeholder = '') {
  return new Promise((resolve) => {
    const s = openModal(`
      <form>
        <h2>${esc(title)}</h2>
        <p>${esc(body)}</p>
        <input class="field wide" placeholder="${esc(placeholder)}" maxlength="60" required>
        <div class="row end">
          <button type="button" class="btn ghost" data-k="no">Cancel</button>
          <button class="btn go">OK</button>
        </div>
      </form>`);
    const input = s.querySelector('input');
    setTimeout(() => input.focus(), 50);
    s.querySelector('[data-k=no]').onclick = () => {
      closeModal();
      resolve(null);
    };
    s.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v) return;
      closeModal();
      resolve(v);
    };
  });
}

function tierPicker(title, current) {
  return new Promise((resolve) => {
    const s = openModal(`
      <h2>${esc(title)}</h2>
      <p>Which size of prize is it?</p>
      <div class="choice-list">${sortedTiers(data)
        .map((t) => `<button class="btn${t.id === current ? '' : ' ghost'}" data-k="${t.id}">${t.emoji} ${esc(t.name)} · ${t.cost} stickers</button>`)
        .join('')}</div>
      <div class="row end"><button class="btn ghost" data-k="no">Cancel</button></div>`);
    s.addEventListener('click', (e) => {
      const k = e.target.closest('[data-k]')?.dataset.k;
      if (!k) return;
      closeModal();
      resolve(k === 'no' ? null : k);
    });
  });
}

function searchDialog(q) {
  const s = openModal(`
    <h2>🔍 ${esc(q)}</h2>
    <p>Look it up at:</p>
    <div class="choice-list">${SEARCH_SITES.map(
      ([name, url]) => `<a class="btn" href="${esc(url + encodeURIComponent(q))}" target="_blank" rel="noopener">${esc(name)}</a>`
    ).join('')}</div>
    <div class="row end"><button class="btn ghost" data-k="no">Close</button></div>`);
  s.addEventListener('click', (e) => {
    if (e.target.closest('a, [data-k]')) setTimeout(closeModal, 0); // let the link open first
  });
}

function emojiPicker(title, suggestions, current) {
  return new Promise((resolve) => {
    const btns = (list) =>
      list.map((e) => `<button type="button" class="emoji-choice${e === current ? ' on' : ''}" data-emoji="${esc(e)}">${esc(e)}</button>`).join('');
    const sugg = suggestions.length ? `<h3>Suggested</h3><div class="emoji-grid">${btns(suggestions)}</div>` : '';
    const groups = EMOJI_GROUPS.map((g) => `<h3>${esc(g.name)}</h3><div class="emoji-grid">${btns(g.list)}</div>`).join('');
    const s = openModal(
      `<div class="picker-head"><h2>${esc(title)}</h2><button type="button" class="icon-btn small" data-k="close" aria-label="Close">✕</button></div>
       <div class="picker-body">
         ${sugg}${groups}
         <h3>Or type any emoji</h3>
         <form class="row start"><input class="field emoji-in" aria-label="Type an emoji"><button class="btn small go">Use it</button></form>
       </div>`,
      'wide'
    );
    const done = (v) => {
      closeModal();
      resolve(v);
    };
    s.addEventListener('click', (e) => {
      const pick = e.target.closest('[data-emoji]');
      if (pick) return done(pick.dataset.emoji);
      if (e.target.closest('[data-k=close]')) done(null);
    });
    s.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      const v = firstGrapheme(s.querySelector('form input').value);
      if (v) done(v);
    };
  });
}

let toastTimer;
function toast(msg, undoEventId) {
  toastEl.innerHTML = `<span>${esc(msg)}</span>${
    undoEventId ? `<button data-action="undo" data-event="${esc(undoEventId)}">Undo</button>` : ''
  }`;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, undoEventId ? 7000 : 3500);
}
function hideToast() {
  toastEl.classList.remove('show');
}

function celebrate(emoji, count = 18) {
  const layer = document.createElement('div');
  layer.className = 'confetti';
  for (let i = 0; i < count; i++) {
    const s = document.createElement('span');
    s.textContent = i % 4 === 0 ? '🎉' : emoji;
    s.style.left = Math.random() * 96 + 'vw';
    s.style.fontSize = 28 + Math.random() * 30 + 'px';
    s.style.animationDelay = Math.random() * 0.5 + 's';
    s.style.animationDuration = 1.3 + Math.random() * 0.9 + 's';
    s.style.setProperty('--spin', Math.random() * 720 - 360 + 'deg');
    layer.append(s);
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 3000);
}

/* Sticker sounds: a parent picks one in Settings. Each has its own tune for a new sticker, and its own
   instrument for the other little tunes (prizes and so on). */
const SOUNDS = [
  { id: 'chime', name: '🔔 Chime', notes: [523.25, 659.25, 783.99, 1046.5], wave: 'triangle', gap: 0.09, len: 0.35, vol: 0.22 },
  { id: 'bells', name: '🛎️ Bells', notes: [1046.5, 1318.5, 1568, 2093], wave: 'sine', gap: 0.14, len: 1.1, vol: 0.18, ring: 2.76 },
  { id: 'xylo', name: '🎹 Xylophone', notes: [523.25, 587.33, 659.25, 783.99, 880, 1046.5], wave: 'sine', gap: 0.07, len: 0.22, vol: 0.26, ring: 4 },
  { id: 'pop', name: '🫧 Bubble pops', notes: [400, 520, 680], wave: 'sine', gap: 0.12, len: 0.13, vol: 0.3, sweep: 2.2 },
  { id: 'magic', name: '🪄 Magic sparkle', notes: [1318.5, 1568, 1760, 2093, 2349, 2637, 3136, 3520], wave: 'sine', gap: 0.045, len: 0.5, vol: 0.12, ring: 2 },
  { id: 'coin', name: '🪙 Coin', notes: [987.77, 1318.5], wave: 'square', gap: 0.08, len: 0.32, vol: 0.09 },
  { id: 'fanfare', name: '🎺 Ta-da!', notes: [523.25, 523.25, 523.25, 698.46], wave: 'sawtooth', gap: 0.13, len: 0.28, vol: 0.1, last: 0.7 },
];
const soundStyle = () => SOUNDS.find((s) => s.id === data?.settings.soundStyle) || SOUNDS[0];

function chime(notes, { force = false, style = soundStyle() } = {}) {
  if (!data.settings.sound && !force) return;
  const ctx = getAudio();
  if (!ctx) return;
  const s = style, list = notes || s.notes, t0 = ctx.currentTime + 0.03;
  list.forEach((f, i) => {
    const t = t0 + i * s.gap, len = i === list.length - 1 && s.last ? s.last : s.len;
    const voice = (freq, vol) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = s.wave;
      o.frequency.setValueAtTime(freq, t);
      if (s.sweep) o.frequency.exponentialRampToValueAtTime(freq * s.sweep, t + len);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + len + 0.05);
    };
    voice(f, s.vol);
    if (s.ring) voice(f * s.ring, s.vol * 0.25); // a bright overtone for bells and xylophone
  });
}

/* ---------- actions ---------- */
/* Play mode: kids tap jobs just for fun. Nothing is saved, and the jar drains back afterwards. */
function playAward(kid, job) {
  if (!kid || !job) return;
  const real = Math.max(balance(data, kid.id), 0);
  pop = { kidId: kid.id, from: real + play.extra };
  play.extra += job.stickers;
  render();
  celebrate(kid.sticker);
  chime();
}

function stopPlay() {
  if (!play) return;
  const kid = kidById(play.kidId);
  if (kid && play.extra) pop = { kidId: kid.id, from: Math.max(balance(data, kid.id), 0) + play.extra };
  play = null;
  render();
  toast('🎈 All done playing! Back to the real stickers.');
}

const setTotal = (kidId, target) => data.events.push({ id: uid(), type: 'adjust', kidId, amount: target - addedUp(data, kidId), label: `Set to ${target}`, emoji: '⚖️', at: nowIso() });

async function award(kid, job) {
  if (!kid || !job) return;
  if (!(await requireParent())) return;
  const before = Math.max(balance(data, kid.id), 0);
  const fix = backToZero(data, kid.id, nowIso());
  if (fix) data.events.push(fix);
  const ev = { id: uid(), type: 'earn', kidId: kid.id, amount: job.stickers, label: job.name, emoji: job.emoji, at: nowIso() };
  data.events.push(ev);
  await commit();
  pop = { kidId: kid.id, from: before };
  render();
  celebrate(kid.sticker);
  chime();
  toast(`${kid.sticker} +${job.stickers} for ${job.name}!`, ev.id);
}

async function redeem(kid, tier, label, emoji, { skipConfirm = false } = {}) {
  if (!kid || !tier) return;
  if (balance(data, kid.id) < tier.cost) return toast(`Not enough stickers yet`);
  if (!(await requireParent())) return;
  if (!skipConfirm) {
    const ok = await confirmDialog(
      `${emoji} ${label}`,
      `Trade ${tier.cost} stickers for this ${tier.name.toLowerCase()} prize?`,
      'Yes, get it!'
    );
    if (!ok) return;
  }
  const before = balance(data, kid.id);
  const ev = { id: uid(), type: 'redeem', kidId: kid.id, amount: tier.cost, label, emoji, tier: tier.id, at: nowIso() };
  data.events.push(ev);
  await commit();
  location.hash = kidHref(kid);
  pop = { kidId: kid.id, from: before };
  render();
  celebrate(emoji, 30);
  chime([783.99, 659.25, 783.99, 1046.5, 1318.5]);
  toast(`${kid.name} got ${label}! 🎉`, ev.id);
}

async function undo(eventId) {
  const ev = data.events.find((e) => e.id === eventId);
  if (!ev || undoneIds(data).has(eventId)) return;
  if (!(await requireParent())) return;
  const now = Math.max(balance(data, ev.kidId), 0);
  const then = Math.max(balance({ events: [...data.events, { type: 'undo', ref: eventId }] }, ev.kidId), 0);
  const what = ev.type === 'adjust' ? `the change to ${ev.amount >= 0 ? '+' : '−'}${Math.abs(ev.amount)} (“${ev.label}”)` : ev.type === 'earn' ? `+${ev.amount} for “${ev.label}”` : `the ${ev.label} prize (${ev.amount} stickers back)`;
  if (!(await confirmDialog('Undo this?', `Undo ${what}? ${kidById(ev.kidId)?.name} ${then === now ? `stays at ${now}, because the count was set after that` : `goes from ${now} to ${then}`}.`, 'Undo'))) return;
  data.events.push({ id: uid(), type: 'undo', ref: eventId, kidId: ev.kidId, at: nowIso() });
  await commit();
  hideToast();
  render();
  toast('↩️ Undone');
}

async function undoSelected() {
  if (!selecting) return;
  const kid = kidById(selecting.kidId);
  const undone = undoneIds(data);
  const evs = data.events.filter((e) => selecting.ids.has(e.id) && !undone.has(e.id) && shownInHistory(e));
  if (!kid || !evs.length) return;
  if (!(await requireParent())) return;
  const now = Math.max(balance(data, kid.id), 0);
  const then = Math.max(balance({ events: [...data.events, ...evs.map((e) => ({ type: 'undo', ref: e.id }))] }, kid.id), 0);
  const n = plural(evs.length, 'entry').replace('entrys', 'entries');
  if (!(await confirmDialog(`Undo ${n}?`, `${kid.name} ${then === now ? `stays at ${now}` : `goes from ${now} to ${then}`}. This can't be reversed.`, `Undo ${n}`, true))) return;
  const at = nowIso();
  for (const e of evs) data.events.push({ id: uid(), type: 'undo', ref: e.id, kidId: e.kidId, at });
  selecting = null;
  await commit();
  render();
  toast(`↩️ Undid ${n}`);
}

function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function download(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

async function exportData() {
  const stamp = nowIso();
  const json = JSON.stringify({ app: 'sticker-board', exportedAt: stamp, data }, null, 2);
  const file = new File([json], `sticker-board-backup-${localDate()}.json`, { type: 'application/json' });
  try {
    // On iPad, the share sheet is the reliable way to "Save to Files".
    if (isIOS() && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Sticker board backup' });
    } else {
      download(file);
    }
  } catch (err) {
    if (err?.name === 'AbortError') return false; // closed the share sheet
    download(file);
  }
  data.settings.lastBackupAt = stamp;
  await commit();
  render();
  toast('✅ Backup exported');
  return true;
}

/*
 * Tidy up the history: the last TIDY_DAYS stay as they are; older entries become one "Stickers from
 * before" entry per kid (totals stay the same). A backup is exported first. Fewer entries means less to
 * download and check on every device.
 */
function tidyCutoff() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - TIDY_DAYS);
  return d.toISOString();
}
// Changes that take things away for every device: only while in touch with the server, never from an old board.
function outOfTouch() {
  if (!store.syncUnavailable && (!store.auth || store.fresh)) return false;
  toast('📶 That needs the internet. Connect first, then try again.');
  return true;
}
async function tidyUp() {
  if (outOfTouch() || !(await requireParent())) return;
  const preview = tidyHistory(data, tidyCutoff());
  if (!preview) return toast("⚠️ Couldn't tidy: the totals wouldn't match. Nothing was changed.");
  if (preview.removed < 50) return toast('✨ The history is already tidy');
  const totals = data.kids.map((k) => `${k.name} ${balance(data, k.id)}`).join(', ');
  const ok = await confirmDialog(
    'Tidy up the history?',
    `This keeps the last ${TIDY_DAYS} days of history as it is. The ${preview.removed.toLocaleString()} older entries become one “📋 Stickers from before” entry per kid, so everyone keeps the same number of stickers (${totals}). A backup of everything is saved first. The older entries can only come back by importing that backup.`,
    'Back up & tidy',
    true
  );
  if (!ok) return;
  if (!(await exportData())) return toast('Tidy-up cancelled: the backup wasn’t saved.');
  const t = tidyHistory(data, tidyCutoff()); // again, now that the backup date is in
  if (!t) return toast("⚠️ Couldn't tidy: the totals wouldn't match. Nothing was changed.");
  data = t.doc;
  toast('🧹 Tidying… keep the app open for a minute');
  await commit({ replace: true });
  render();
  toast(`✅ Tidied: ${t.removed.toLocaleString()} old entries folded into ${plural(t.carries.length, 'entry').replace('entrys', 'entries')}`);
}

async function importFile(file) {
  if (!file || outOfTouch()) return;
  let incoming;
  try {
    incoming = normalize(JSON.parse(await file.text()));
  } catch (err) {
    return toast(err instanceof SyntaxError ? "That file isn't a sticker board backup." : err.message);
  }
  const entries = incoming.events.filter(isHistoryEntry).length;
  const names = incoming.kids.map((k) => k.name).join(' & ') || 'no kids';
  const ok = await confirmDialog(
    'Replace everything?',
    `This replaces all kids, jobs, prizes and history here with the backup (${names}, ${plural(entries, 'history entry').replace('entrys', 'entries')}). This can't be undone.`,
    'Replace',
    true
  );
  if (!ok) return;
  data = incoming;
  await commit({ replace: true });
  render();
  toast('✅ Backup imported');
}

const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const onWishList = (kid, name) => [...kid.prizes, ...kid.wishes].some((x) => sameName(x.name, name));

/** A kid adds an idea. No PIN: it waits on their wish list page until a grown-up approves it. */
async function addWish(kid, name, emoji, tier) {
  name = String(name || '').trim().slice(0, 60);
  if (!kid || !name) return false;
  if (onWishList(kid, name)) {
    toast('That one is already on the list!');
    return false;
  }
  kid.wishes.push({
    id: uid(), name, emoji: emoji || suggestEmoji(name)[0] || '🎁',
    ...(tierById(tier) ? { tier } : {}),
    at: nowIso(),
  });
  await commit();
  render();
  chime([659.25, 880]);
  toast('💡 Great idea! A grown-up will check it.');
  return true;
}

app.addEventListener('submit', async (e) => {
  if (e.target.id !== 'wish-form') return;
  e.preventDefault();
  const input = e.target.querySelector('input');
  input.blur(); // so the page can refresh
  await addWish(kidById(e.target.dataset.kid), input.value);
});

const actions = {
  'test-sound': () => chime(null, { force: true }),
  'open-settings': async () => {
    if (await requireParent()) location.hash = '#/settings';
  },
  lock: () => {
    unlockedUntil = 0;
    clearTimeout(lockTimer);
    render();
    toast('🔒 Locked');
  },
  award: ({ kid, job }) => {
    const k = kidById(kid);
    const j = k?.jobs.find((x) => x.id === job);
    if (play && play.kidId === kid) playAward(k, j);
    else award(k, j);
  },
  'toggle-undone': () => {
    showUndone = !showUndone;
    render();
  },
  'play-start': ({ kid }) => {
    const k = kidById(kid);
    if (!k) return;
    play = { kidId: k.id, extra: 0 };
    hideToast();
    render();
    toast('🎈 Play time! Tap a job to add pretend stickers.');
  },
  'play-stop': () => stopPlay(),
  undo: ({ event }) => undo(event),
  'select-mode': async ({ kid }) => {
    if (!kidById(kid) || !(await requireParent())) return;
    selecting = { kidId: kid, ids: new Set() };
    render();
  },
  'toggle-pick': ({ event }) => {
    if (!selecting) return;
    if (selecting.ids.has(event)) selecting.ids.delete(event);
    else selecting.ids.add(event);
    render();
  },
  'pick-day': ({ day }) => {
    if (!selecting) return;
    const undone = undoneIds(data);
    const live = data.events.filter(
      (e) => e.kidId === selecting.kidId && shownInHistory(e) && !undone.has(e.id) && localDate(new Date(e.at)) === day
    );
    const all = live.every((e) => selecting.ids.has(e.id));
    for (const e of live) all ? selecting.ids.delete(e.id) : selecting.ids.add(e.id);
    render();
  },
  'history-filter': ({ filter }) => {
    historyFilter = ['earn', 'redeem'].includes(filter) ? filter : 'all';
    // Never undo something that's hidden: drop picks the new filter hides.
    if (selecting) {
      for (const id of [...selecting.ids]) {
        const e = data.events.find((x) => x.id === id);
        if (!e || !shownInHistory(e)) selecting.ids.delete(id);
      }
    }
    render();
  },
  'pick-none': () => {
    if (!selecting) return;
    selecting.ids.clear();
    render();
  },
  'select-cancel': () => {
    selecting = null;
    render();
  },
  'undo-selected': () => undoSelected(),
  redeem: ({ kid, prize }) => {
    const k = kidById(kid);
    const p = k?.prizes.find((x) => x.id === prize);
    if (p) redeem(k, tierById(p.tier), p.name, p.emoji);
  },
  'redeem-other': async ({ kid, tier }) => {
    const k = kidById(kid);
    const t = tierById(tier);
    if (!k || !t || balance(data, k.id) < t.cost) return;
    if (!(await requireParent())) return;
    const name = await promptDialog(`${t.emoji} ${t.name} prize`, `What did ${k.name} pick? (${t.cost} stickers)`, 'e.g. Bouncy ball');
    if (name) redeem(k, t, name, t.emoji, { skipConfirm: true });
  },
  'add-item': async ({ kid, list }) => {
    const k = kidById(kid);
    if (!k) return;
    const item =
      list === 'jobs'
        ? { id: uid(), name: 'New job', emoji: '✅', stickers: 1, autoEmoji: true }
        : { id: uid(), name: 'New prize', emoji: '🎁', tier: 'treat', autoEmoji: true };
    k[list].push(item);
    await commit();
    render();
    const input = app.querySelector(`[data-item="${CSS.escape(item.id)}"][data-field="item-name"]`);
    input?.focus();
    input?.select();
  },
  'del-item': async ({ kid, list, item }) => {
    const k = kidById(kid);
    const it = k?.[list]?.find((x) => x.id === item);
    if (!it) return;
    const what = list === 'jobs' ? 'job' : 'prize';
    if (!(await confirmDialog(`Remove ${what}?`, `Remove “${it.name}” from ${k.name}'s ${what}s? Past history stays.`, 'Remove', true))) return;
    k[list] = k[list].filter((x) => x.id !== item);
    await commit();
    render();
  },
  'add-kid': async () => {
    data.kids.push({ id: uid(), name: 'New kid', avatar: '🙂', sticker: '⭐', color: '#f97316', jobs: [], prizes: [], wishes: [] });
    await commit();
    render();
  },
  'del-kid': async ({ kid }) => {
    const k = kidById(kid);
    if (!k || outOfTouch()) return;
    const ok = await confirmDialog(
      `Remove ${k.name}?`,
      `This removes ${k.name}, their jobs, prizes, stickers and history. It can't be undone, so export a backup first if you're unsure.`,
      `Remove ${k.name}`,
      true
    );
    if (!ok) return;
    data.kids = data.kids.filter((x) => x.id !== kid);
    data.events = data.events.filter((e) => e.kidId !== kid);
    await commit({ replace: true });
    render();
  },
  'pick-emoji': async ({ kid, list, item, target }) => {
    const k = kidById(kid);
    if (!k) return;
    const obj = target === 'item' ? k[list]?.find((x) => x.id === item) : k;
    if (!obj) return;
    const field = target === 'item' ? 'emoji' : target; // 'avatar' or 'sticker'
    const title =
      target === 'item' ? `Icon for “${obj.name}”` : target === 'avatar' ? `${k.name}'s picture` : `${k.name}'s sticker`;
    const chosen = await emojiPicker(title, target === 'item' ? suggestEmoji(obj.name) : [], obj[field]);
    if (!chosen) return;
    obj[field] = chosen;
    if (target === 'item') obj.autoEmoji = false; // a hand-picked icon is never replaced automatically
    if (isUnlocked()) extendUnlock();
    await commit();
    render();
  },
  'set-count': async ({ kid }) => {
    const k = kidById(kid);
    const input = document.getElementById(`count-${kid}`);
    if (!k || !input) return;
    const target = toInt(input.value, 0, 999);
    if (target == null) return toast('Type the number of stickers first.');
    const now = Math.max(balance(data, k.id), 0);
    if (target === balance(data, k.id)) return toast(`${k.name} already has ${target}.`);
    if (!(await requireParent())) return;
    const ok = await confirmDialog(`Set ${k.name} to ${target}?`, `${k.name} has ${now} now. The history gets a line that says so.`, `Set to ${target}`);
    if (!ok) return;
    setTotal(k.id, target);
    if (isUnlocked()) extendUnlock();
    await commit();
    render();
    toast(`⚖️ ${k.name} now has ${target} stickers`);
  },
  'set-style': async ({ kid, style }) => {
    const k = kidById(kid);
    if (!k || !JAR_STYLES[style]) return;
    k.jarStyle = style;
    if (style === 'fish' && !k.fish) k.fish = fishFor(k, data.kids.indexOf(k)); // first time: this kid's fish
    data.events.push({ id: uid(), type: 'pref', kidId: k.id, key: 'jarStyle', value: style, at: nowIso() });
    if (isUnlocked()) extendUnlock();
    await commit();
    render();
  },
  'set-color': async ({ kid, color }) => {
    const k = kidById(kid);
    if (!k) return;
    k.color = color;
    if (isUnlocked()) extendUnlock();
    await commit();
    render();
  },
  'add-idea': ({ kid, name, emoji, tier }) => addWish(kidById(kid), name, emoji, tier),
  'del-wish': async ({ kid, item }) => {
    const k = kidById(kid);
    const w = k?.wishes.find((x) => x.id === item);
    if (!w) return;
    k.wishes = k.wishes.filter((x) => x !== w);
    await commit();
    render();
    toast(`Removed “${w.name}”`);
  },
  'approve-wish': async ({ kid, item }) => {
    const k = kidById(kid);
    if (!k?.wishes.some((x) => x.id === item)) return;
    if (!(await requireParent())) return;
    const w = k.wishes.find((x) => x.id === item); // look again: the board may have synced while the PIN pad was open
    if (!w) return;
    const tier = await tierPicker(`${w.emoji} ${w.name}`, w.tier);
    if (!tier || !k.wishes.includes(w)) return;
    k.wishes = k.wishes.filter((x) => x !== w);
    k.prizes.push({ id: uid(), name: w.name, emoji: w.emoji, tier });
    await commit();
    render();
    celebrate(w.emoji, 12);
    toast(`${w.emoji} ${w.name} is on ${k.name}'s wish list!`);
  },
  search: async ({ q }) => {
    if (q && (await requireParent())) searchDialog(q);
  },
  'change-pin': async () => {
    if (await pinPad(true)) toast('🔒 New PIN saved');
  },
  export: () => exportData(),
  tidy: () => tidyUp(),
  import: () => document.getElementById('import-file')?.click(),
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || !actions[el.dataset.action]) return;
  e.preventDefault();
  actions[el.dataset.action]({ ...el.dataset }, el);
});

// Settings edits save as soon as a field changes.
app.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'import-file') {
    const file = t.files[0];
    t.value = '';
    return importFile(file);
  }
  const f = t.dataset.field;
  if (!f) return;
  const kid = t.dataset.kid ? kidById(t.dataset.kid) : null;
  const item = kid && t.dataset.list ? kid[t.dataset.list]?.find((x) => x.id === t.dataset.item) : null;

  switch (f) {
    case 'tier-cost': {
      const tier = tierById(t.dataset.tier);
      const n = toInt(t.value, 1, 999);
      if (n != null) tier.cost = n;
      t.value = tier.cost;
      break;
    }
    case 'kid-name': kid.name = t.value.trim() || kid.name; t.value = kid.name; break;
    case 'kid-avatar': kid.avatar = firstGrapheme(t.value) || kid.avatar; t.value = kid.avatar; break;
    case 'kid-sticker': kid.sticker = firstGrapheme(t.value) || kid.sticker; t.value = kid.sticker; break;
    case 'kid-color':
      kid.color = t.value;
      if (isUnlocked()) extendUnlock();
      await commit();
      return render(); // refresh swatches and the preview jar
    case 'item-name': {
      item.name = t.value.trim() || item.name;
      t.value = item.name;
      // Until a parent hand-picks an icon, keep it matched to the name.
      const guess = item.autoEmoji ? suggestEmoji(item.name)[0] : null;
      if (guess) {
        item.emoji = guess;
        const btn = t.closest('.item')?.querySelector('.emoji-btn');
        if (btn) btn.textContent = guess;
      }
      break;
    }
    case 'item-emoji': item.emoji = firstGrapheme(t.value) || item.emoji; t.value = item.emoji; break;
    case 'item-stickers': {
      const n = toInt(t.value, 1, 99);
      if (n != null) item.stickers = n;
      t.value = item.stickers;
      break;
    }
    case 'item-tier': item.tier = t.value; break;
    case 'sound': data.settings.sound = t.checked; break;
    case 'sound-style': {
      data.settings.soundStyle = t.value;
      chime(null, { force: true }); // let the parent hear it
      break;
    }
    case 'fish-name':
    case 'fish-look':
    case 'fish-tank':
    case 'fish-decor':
    case 'fish-since': {
      const fish = (kid.fish = fishFor(kid, data.kids.indexOf(kid)));
      const key = f.slice(5);
      const v = t.value.trim();
      if (key === 'since' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) break;
      fish[key] = key === 'name' ? v.slice(0, 20) : v;
      if (isUnlocked()) extendUnlock();
      await commit();
      return render(); // redraw the previews
    }
    case 'brush-seconds': data.settings.brushSeconds = toInt(t.value, 30, 300) || 60; break;
    case 'speak': setSpeech(t.checked); return; // this iPad only, not synced
    default: return;
  }
  if (isUnlocked()) extendUnlock();
  await commit();
  const panel = t.closest('.kid-panel');
  if (panel && kid) {
    panel.querySelector('h2').textContent = `${kid.avatar} ${kid.name}`;
    panel.style.setProperty('--kid', kid.color);
  }
});

/* ---------- views ---------- */
function topbar(left, title, right = '') {
  const lock = isUnlocked() ? '<button class="pill" data-action="lock">🔓 Lock</button>' : '';
  return `<header class="topbar">
    <div class="tb-left">${left}</div>
    <h1 class="fit" data-lines="2">${title}</h1>
    <div class="tb-right">${lock}${right}</div>
  </header>`;
}
const back = (href, label) => `<a class="btn ghost back" href="${href}"><span class="fit" data-lines="1">‹ ${esc(label)}</span></a>`;

/* ---------- long names: wrap, then shrink until they fit their box ---------- */
// Elements with class "fit" keep their normal size when they fit; otherwise the text gets smaller (to 45% at
// most) until it fits in data-lines lines with no word sticking out. Runs after every render and on resize.
function fitText(el) {
  el.style.fontSize = '';
  el.style.overflowWrap = '';
  const base = parseFloat(getComputedStyle(el).fontSize), lines = +el.dataset.lines || 2;
  const fits = () => {
    const lh = parseFloat(getComputedStyle(el).lineHeight) || parseFloat(el.style.fontSize || base) * 1.15;
    return el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= lh * lines + 2;
  };
  let size = base;
  while (!fits() && size > base * 0.45) {
    size *= 0.92;
    el.style.fontSize = size + 'px';
  }
  if (!fits()) el.style.overflowWrap = 'anywhere'; // one very long word: let it break
}
function fitAll() {
  for (const el of app.querySelectorAll('.fit')) fitText(el);
}
addEventListener('resize', () => requestAnimationFrame(fitAll));
document.fonts?.ready.then(fitAll);

function statusText(bal) {
  const tiers = sortedTiers(data);
  if (!tiers.length) return '';
  const canGet = tiers.filter((t) => t.cost <= bal).pop();
  const next = tiers.find((t) => t.cost > bal);
  if (!next) return `Wow! Enough for a ${canGet.name.toLowerCase()} prize ${canGet.emoji}`;
  const need = `${plural(next.cost - bal, 'more sticker')} for a ${next.name.toLowerCase()} prize ${next.emoji}`;
  return canGet ? `Can get a ${canGet.name.toLowerCase()} prize ${canGet.emoji} · ${need}` : need;
}

/* ---------- the sticker jar (each kid picks a style in Settings; drawings live in jars.js) ---------- */
// The style is saved as a 'pref' event (events are add-only, so no device, even one running an
// older copy of the app, can erase it), and on the kid as a fallback. The latest one wins.
function jarStyleOf(kid) {
  let pick = kid.jarStyle;
  let at = '';
  for (const e of data.events) {
    if (e.type === 'pref' && e.kidId === kid.id && e.key === 'jarStyle' && e.at >= at) {
      pick = e.value;
      at = e.at;
    }
  }
  return JAR_STYLES[pick] ? pick : 'potion';
}

function jarHTML(kid, bal, styleId = jarStyleOf(kid)) {
  const tiers = sortedTiers(data);
  const top = tiers.length ? tiers[tiers.length - 1].cost : 20;
  const level = (c) => JAR_FLOOR - (Math.min(Math.max(c, 0), top * 1.3) / top) * JAR_SPAN;
  const y = level(bal);
  const from = pop && pop.kidId === kid.id ? level(pop.from) - y : 0;
  const key = (kid.id.replace(/[^\w-]/g, '') || 'k') + Math.floor(Math.random() * 1e6);

  // Prize tags sit beside the jar; nudge them apart if two costs are close together.
  const marks = (lineColor) => {
    let lastTag = Infinity;
    return tiers
      .map((t) => {
        const ty = level(t.cost);
        const tagY = Math.min(ty, lastTag - 28);
        lastTag = tagY;
        const got = bal >= t.cost;
        return `<line class="tline${got ? ' got' : ''}" x1="27" x2="193" y1="${ty}" y2="${ty}"${lineColor && !got ? ` style="stroke:${lineColor}"` : ''}/>
          <g class="tag${got ? ' got' : ''}" transform="translate(204 ${tagY})">
            <rect x="0" y="-13" width="54" height="26" rx="13"/>
            <text class="te" x="15" y="1">${t.emoji}</text><text class="tn" x="38" y="1">${t.cost}</text>
          </g>`;
      })
      .join('');
  };

  const style = JAR_STYLES[styleId] || JAR_STYLES.potion;
  return `<svg class="jar" viewBox="0 0 262 272" role="img" aria-label="${esc(kid.name)}'s ${esc(style.name.toLowerCase())}: ${Math.max(bal, 0)} stickers">
    ${style.draw({ kid, y, from, key, color: kid.color, bal, full: bal >= top, marks, tiers, top, prevBal: pop && pop.kidId === kid.id ? pop.from : bal })}
  </svg>`;
}

// A line on the board when it may not be up to date (no internet, or signed in as someone else): without it,
// an old board looks just like the real one.
function staleHTML() {
  if (!store.stale) return '';
  const at = store.seenAt ? new Date(store.seenAt) : null;
  const today = at && at.toDateString() === new Date().toDateString();
  const day = at && (today ? 'today' : at.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }));
  const as = at ? ` These are the stickers from <b>${esc(day)}, ${esc(at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))}</b>.` : ' The stickers may not be up to date.';
  return store.refused
    ? `<div class="stale"><span>🔑 This iPad isn't signed in to the family's board.${as}</span><button class="btn small" data-action="sign-in-again">Sign in</button></div>`
    : `<div class="stale"><span>📶 Not connected.${as}</span><button class="btn ghost small" data-action="try-again">Try again</button></div>`;
}
actions['try-again'] = () => location.reload();
actions['sign-in-again'] = () => showSignIn();

// Stickers that seem to be gone: a way to see what is stored online, for everybody in the history (also kids who
// aren't on this board). It only looks; nothing is changed.
const missing = () => !!store.inspect && store.fresh && (store.strays().length > 0 || (data.kids.length > 0 && data.kids.every((k) => balance(data, k.id) <= 0)));
const missingHTML = () => (missing() ? '<div class="stale"><span>🔎 Are stickers or kids missing?</span><button class="btn small" data-action="check-stored">See what\'s stored</button></div>' : '');
let stored = null; // what store.inspect() found, 'busy', or { problem }
actions['check-stored'] = async () => {
  stored = 'busy';
  location.hash = '#/stored';
  render();
  stored = await store.inspect().catch((err) => ({ problem: err?.code || err?.message || 'unknown' }));
  render();
};
const when = (t) => (t ? new Date(t).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never');
function storedReport(s) {
  const listed = new Map(s.kids.map((k) => [k.id, k.name]));
  const who = (id) => listed.get(id) || `NOT ON THE LIST (${s.before[id]?.name || s.names[id]?.name || 'no name found'})`;
  const row = (k) => `  ${k.id.slice(-5)} ${who(k.id)}: ${k.total} stickers, ${k.entries} entries, ${when(k.first)} to ${when(k.last)}; jobs: ${[...k.jobs].sort((a, b) => b.times - a.times).slice(0, 4).map((j) => `${j.name} x${j.times}`).join(', ') || 'none'}`;
  return [
    `Sticker Board check, ${when(Date.now())}`,
    `List of kids (last saved ${when(s.updatedAt)}, rev ${s.rev}, version ${s.schemaVersion}, last backup ${when(s.lastBackupAt)}):`,
    ...s.kids.map((k) => `  ${k.id.slice(-5)} ${k.name}: ${k.jobs} jobs, ${k.prizes} prizes`),
    `Entries online: ${s.count}. On this device: ${s.here.count} (up to ${when(s.here.at)}, rev ${s.here.rev}).`,
    ...(s.absent ? [`  This device was missing ${s.absent.count} (${s.absent.unstamped} without a time stamp), ${when(s.absent.first)} to ${when(s.absent.last)}; ${s.absent.extra} only here. It has them all now.`] : []),
    ...s.history.map(row),
    ...s.history.filter((k) => k.fixes.length).map((k) => `  ${k.id.slice(-5)} corrections: ${k.fixes.slice(0, 40).map((f) => `${f.label} (${f.amount}) ${new Date(f.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`).join('; ')}`),
    s.bundle?.problem ? `Weekly copy: could not be read (${s.bundle.problem})` : s.bundle ? `Weekly copy: made ${when(s.bundle.madeAt)}, ${s.bundle.read} of ${s.bundle.count} entries` : 'Weekly copy: none',
    ...(s.bundle?.kids || []).map((k) => `  ${k.id.slice(-5)} ${who(k.id)}: ${k.total} stickers, ${k.entries} entries, to ${when(k.last)}`),
    `Game Room players: ${s.players?.problem || Object.entries(s.names).map(([id, p]) => `${id.slice(-5)} ${p.name}`).join(', ') || 'none'}`,
    `Kids this device remembers: ${Object.entries(s.before).map(([id, k]) => `${id.slice(-5)} ${k.name}`).join(', ') || 'none'}`,
  ].join('\n');
}
actions['copy-stored'] = async () => {
  const text = storedReport(stored);
  try {
    if (isIOS() && navigator.share) await navigator.share({ text });
    else await navigator.clipboard.writeText(text), toast('Copied');
  } catch (err) {
    if (err?.name !== 'AbortError') toast('Couldn\'t copy. A screenshot works too.');
  }
};
// What can be put right from what is stored: kids to put back on the list, their totals, and jobs that were in use
// lately but aren't on the list any more (they go too, when an old list replaces the real one).
const LATELY_MS = 21 * 864e5;
function repairs(s) {
  const back = s.history.filter((k) => !data.kids.some((x) => x.id === k.id));
  const jobs = data.kids.flatMap((kid) => (s.history.find((k) => k.id === kid.id)?.jobs || []).filter((j) => Date.now() - Date.parse(j.last) < LATELY_MS && !kid.jobs.some((x) => sameName(x.name, j.name))).map((job) => ({ kid, job })));
  const wrong = data.kids.filter((k) => Math.max(addedUp(data, k.id), 0) !== Math.max(balance(data, k.id), 0) || balance(data, k.id) < 0);
  return { back, jobs, any: back.length + jobs.length + wrong.length > 0 };
}
function repairHTML(s) {
  const r = repairs(s);
  if (!r.any) return '';
  const row = (id, avatar, name, total) => `<label class="put-row"><span class="put-face">${esc(avatar)}</span>${name}<input class="field put-count" id="put-n-${esc(id)}" type="number" inputmode="numeric" min="0" max="999" value="${Math.min(Math.max(total, 0), 999)}" aria-label="Stickers"><span>⭐</span></label>`;
  return `<section class="panel"><h2>🧩 Put it right</h2>
    <p class="hint">These are the stickers the history adds up to. Change any number that isn't right, then tap the button. Nothing is deleted.</p>
    ${data.kids.map((k) => row(k.id, k.avatar, `<b>${esc(k.name)}</b>`, balance(data, k.id))).join('')}
    ${r.back.map((k) => {
      const who = s.before[k.id] || s.names[k.id] || {};
      return row(k.id, who.avatar || '🙂', `<input class="field" id="put-name-${esc(k.id)}" maxlength="20" placeholder="Name" value="${esc(who.name || '')}" aria-label="Name">`, k.total) + `<p class="hint put-note">Not on the board now. Jobs: ${esc(k.jobs.slice(0, 3).map((j) => j.name).join(', ')) || 'none'}</p>`;
    }).join('')}
    ${r.jobs.length ? `<label class="check"><input type="checkbox" id="put-jobs" checked> Also put back these jobs: ${esc(r.jobs.map(({ kid, job }) => `${job.emoji} ${job.name} (${kid.name})`).join(', '))}</label>` : ''}
    <div class="row start"><button class="btn go" data-action="put-right">Put it right</button></div></section>`;
}
actions['put-right'] = async () => {
  const s = stored, r = repairs(s), val = (id) => document.getElementById(id)?.value ?? '';
  const names = new Map(r.back.map((k) => [k.id, val(`put-name-${k.id}`).trim()]));
  if ([...names.values()].some((n) => !n)) return toast('Type the name first.');
  const counts = new Map([...data.kids, ...r.back].map((k) => [k.id, toInt(val(`put-n-${k.id}`), 0, 999)]));
  if ([...counts.values()].some((n) => n == null)) return toast('Type the number of stickers first.');
  const jobs = document.getElementById('put-jobs')?.checked ? r.jobs.map(({ kid, job }) => [kid.id, job]) : [];
  if (outOfTouch() || !(await requireParent())) return;
  for (const k of r.back) {
    if (kidById(k.id)) continue; // another device was first
    const colour = ['#f97316', '#10b981', '#ec4899', '#eab308', '#3b82f6'].find((c) => !data.kids.some((x) => x.color === c));
    data.kids.push(normalize({ kids: [{ ...(s.before[k.id] || kidFromHistory(k, { color: colour, ...s.names[k.id] })), name: names.get(k.id) }] }).kids[0]);
    const had = new Set(data.events.map((e) => e.id));
    data.events.push(...store.entriesOf(k.id).filter((e) => !had.has(e.id)));
  }
  for (const [id, j] of jobs) {
    const k = kidById(id);
    if (k && !k.jobs.some((x) => sameName(x.name, j.name))) k.jobs.push({ id: uid(), name: j.name, emoji: j.emoji, stickers: j.stickers });
  }
  for (const [id, n] of counts) if (kidById(id) && (balance(data, id) !== n || addedUp(data, id) !== n)) setTotal(id, n);
  await commit();
  stored = null;
  location.hash = '#/';
  render();
  toast('✅ Done. The other devices get it too.');
};

function storedView() {
  const body = stored === 'busy' ? '<p class="starting">⭐</p>'
    : !stored ? '<div class="row start"><button class="btn" data-action="check-stored">🔎 Look</button></div>'
    : stored.problem ? `<p class="backup-status warn">That didn't work (${esc(stored.problem)}). Check the internet and try again.</p><div class="row start"><button class="btn" data-action="check-stored">Try again</button></div>`
    : `<p class="hint">Nothing is changed by looking.</p><pre class="stored">${esc(storedReport(stored))}</pre><div class="row start"><button class="btn" data-action="copy-stored">📤 Copy or send this</button></div>`;
  const fix = stored && stored !== 'busy' && !stored.problem ? repairHTML(stored) : '';
  return topbar('<a class="btn ghost back" href="#/">‹ Board</a>', '🔎 What\'s stored') + `<main class="settings">${fix}<section class="panel">${body}</section></main>`;
}

function boardView() {
  const cards = data.kids
    .map((kid) => {
      const bal = balance(data, kid.id);
      return `<a class="kid-card" href="${kidHref(kid)}" style="--kid:${kid.color}">
        <div class="kid-head">
          <span class="avatar">${esc(kid.avatar)}</span>
          <span class="kid-name fit" data-lines="2">${esc(kid.name)}</span>
          <span class="total"><b>${Math.max(bal, 0)}</b></span>
        </div>
        ${jarHTML(kid, bal)}
        <p class="status">${esc(statusText(Math.max(bal, 0)))}</p>
      </a>`;
    })
    .join('');
  return (
    topbar('', '⭐ Sticker Board', '<button class="icon-btn" data-action="open-settings" aria-label="Parent settings">⚙️</button>') +
    staleHTML() +
    missingHTML() +
    `<main class="board${data.kids.length > 2 ? ' many' : ''}" data-n="${Math.min(data.kids.length, 6)}">${cards || '<p class="empty">Tap ⚙️ to add a kid.</p>'}</main>`
  );
}

function jobPoints(kid, n) {
  return n <= 5 ? esc(kid.sticker).repeat(n) : `+${n} ${esc(kid.sticker)}`;
}

function kidView(kid) {
  const playing = play && play.kidId === kid.id;
  const bal = Math.max(balance(data, kid.id), 0) + (playing ? play.extra : 0);
  const jobs = kid.jobs.length
    ? kid.jobs
        .map(
          (j) => `<button class="job" data-action="award" data-kid="${esc(kid.id)}" data-job="${esc(j.id)}">
            <span class="job-emoji">${esc(j.emoji)}</span>
            <span class="job-name">${esc(j.name)}</span>
            <span class="job-pts">${jobPoints(kid, j.stickers)}</span>
          </button>`
        )
        .join('')
    : '<p class="empty">No jobs yet. Add some in ⚙️ settings.</p>';
  return (
    topbar(back('#/', 'Board'), `${esc(kid.avatar)} ${esc(kid.name)}`) +
    `<main class="kid-page${playing ? ' playing' : ''}" style="--kid:${kid.color}">
      <section class="kid-progress">
        ${playing ? `<p class="play-banner">🎈 Pretend stickers! Just for fun, they won't be saved.</p>` : ''}
        <div class="big-total"><b>${Math.max(bal, 0)}</b><span>${esc(kid.sticker)} ${playing ? 'pretend' : 'stickers'}</span></div>
        ${jarHTML(kid, bal)}
        <p class="status">${esc(statusText(bal))}</p>
      </section>
      <section class="jobs">
        ${playing ? `<div class="row kid-actions"><button class="btn go" data-action="play-stop">✅ Done playing</button></div>` : `<div class="row kid-actions">
          <a class="btn" href="${kidHref(kid, 'redeem')}">🎁 Get a prize</a>
          <a class="btn ghost" href="${kidHref(kid, 'wishes')}">💡 Wish list${kid.wishes.length ? ` <span class="badge">${kid.wishes.length}</span>` : ''}</a>
          <a class="btn ghost" href="${kidHref(kid, 'history')}">📜 History</a>
        </div>`}
        <div class="jobs-head"><h2>Jobs</h2>${
          playing
            ? ''
            : `<span class="jobs-fun"><a class="btn ghost small" href="${kidHref(kid, 'brush')}">🪥 Brush</a><button class="btn ghost small" data-action="play-start" data-kid="${esc(kid.id)}">🎈 Pretend</button><a class="btn ghost small" href="${GAME_ROOM_URL}">🎮 Games</a></span>`
        }</div>
        <div class="job-list">${jobs}</div>
      </section>
    </main>`
  );
}

function redeemView(kid) {
  const bal = Math.max(balance(data, kid.id), 0);
  const kidAttr = `data-kid="${esc(kid.id)}"`;
  const sections = sortedTiers(data)
    .map((t) => {
      const can = bal >= t.cost;
      const dis = can ? '' : 'disabled';
      const prizes = kid.prizes
        .filter((p) => p.tier === t.id)
        .map(
          (p) => `<button class="prize" data-action="redeem" ${kidAttr} data-prize="${esc(p.id)}" ${dis}>
            <span class="prize-emoji">${esc(p.emoji)}</span><span>${esc(p.name)}</span>
          </button>`
        )
        .join('');
      return `<section class="tier-card ${can ? 'can' : 'cant'}">
        <header>
          <span class="tier-emoji">${t.emoji}</span>
          <h2>${esc(t.name)} prize</h2>
          <span class="cost">${t.cost} ${esc(kid.sticker)}</span>
        </header>
        <p class="tier-status">${can ? 'You have enough! 🎉' : `${plural(t.cost - bal, 'more sticker')} to go`}</p>
        <div class="prize-list">
          ${prizes}
          <button class="prize other" data-action="redeem-other" ${kidAttr} data-tier="${t.id}" ${dis}>
            <span class="prize-emoji">✏️</span><span>Something else…</span>
          </button>
        </div>
      </section>`;
    })
    .join('');
  return (
    topbar(back(kidHref(kid), kid.name), `🎁 Prizes`) +
    `<main class="redeem-page" style="--kid:${kid.color}">
      <p class="have">${esc(kid.name)} has <b>${bal}</b> ${esc(kid.sticker)}</p>
      ${sections}
    </main>`
  );
}

function wishesView(kid) {
  const k = `data-kid="${esc(kid.id)}"`;
  const tiers = sortedTiers(data);
  const searchBtn = (name) =>
    `<button class="icon-btn small" data-action="search" data-q="${esc(name)}" aria-label="Look up ${esc(name)} in stores">🔍</button>`;

  const waiting = kid.wishes
    .map(
      (w) => `<div class="wish">
        <button class="emoji-btn" data-action="pick-emoji" data-target="item" ${k} data-list="wishes" data-item="${esc(w.id)}" aria-label="Change icon for ${esc(w.name)}">${esc(w.emoji)}</button>
        <span class="wish-name">${esc(w.name)}</span>
        ${searchBtn(w.name)}
        <button class="btn go small" data-action="approve-wish" ${k} data-item="${esc(w.id)}">✓ Add</button>
        <button class="icon-btn small" data-action="del-wish" ${k} data-item="${esc(w.id)}" aria-label="Remove ${esc(w.name)}">✕</button>
      </div>`
    )
    .join('');

  const list = tiers
    .map((t) => {
      const ps = kid.prizes.filter((p) => p.tier === t.id);
      if (!ps.length) return '';
      return `<h3>${t.emoji} ${esc(t.name)} · ${t.cost} ${esc(kid.sticker)}</h3>
        ${ps.map((p) => `<div class="wish"><span class="wish-emoji">${esc(p.emoji)}</span><span class="wish-name">${esc(p.name)}</span>${searchBtn(p.name)}</div>`).join('')}`;
    })
    .join('');

  const gallery = tiers
    .map((t) => {
      const ideas = (IDEAS[t.id] || [])
        .map(([name, emoji]) => {
          const on = onWishList(kid, name);
          return `<button class="idea${on ? ' on' : ''}" data-action="add-idea" ${k} data-name="${esc(name)}" data-emoji="${esc(emoji)}" data-tier="${t.id}" ${on ? 'disabled' : ''}>
            <span class="prize-emoji">${esc(emoji)}</span><span>${esc(name)}</span>${on ? '<span class="idea-on">✓ On the list</span>' : ''}
          </button>`;
        })
        .join('');
      return ideas ? `<h3>${t.emoji} ${esc(t.name)} ideas</h3><div class="idea-grid">${ideas}</div>` : '';
    })
    .join('');

  return (
    topbar(back(kidHref(kid), kid.name), `💡 ${esc(kid.name)}'s wishes`) +
    `<main class="wishes-page" style="--kid:${kid.color}">
      <section class="panel">
        <h2>Add an idea</h2>
        <p class="hint">What would you like to work toward? Tap 🎤 on the keyboard to say it out loud.</p>
        <form id="wish-form" class="wish-form" ${k}>
          <input class="field" maxlength="60" placeholder="e.g. Dinosaur Lego" aria-label="Your idea" autocomplete="off" required>
          <button class="btn">Add</button>
        </form>
      </section>
      ${
        waiting
          ? `<section class="panel"><h2>Waiting for a grown-up</h2>
              <p class="hint">Grown-ups: tap ✓ Add to put it on the wish list and pick its size, or 🔍 to look it up.</p>
              <div class="items">${waiting}</div></section>`
          : ''
      }
      <section class="panel"><h2>${esc(kid.name)}'s wish list</h2>
        ${list ? `<div class="items">${list}</div>` : '<p class="hint">Nothing yet. Add an idea above!</p>'}
      </section>
      <section class="panel"><h2>Need ideas?</h2>
        <p class="hint">Tap one to add it. A grown-up will check it.</p>
        ${gallery}
      </section>
    </main>`
  );
}

function fmtDate(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function historyView(kid) {
  const undone = undoneIds(data);
  const evs = data.events
    .filter((e) => e.kidId === kid.id && isHistoryEntry(e))
    .sort((a, b) => b.at.localeCompare(a.at));
  let earned = 0, spent = 0, prizes = 0;
  for (const e of evs) {
    if (undone.has(e.id)) continue;
    if (e.type === 'earn') earned += e.amount;
    else if (e.type === 'adjust') (e.amount >= 0 ? (earned += e.amount) : (spent -= e.amount));
    else { spent += e.amount; prizes++; }
  }
  const sel = selecting?.kidId === kid.id ? selecting.ids : null;
  const hiddenUndone = evs.filter((e) => shownInHistory(e) && undone.has(e.id)).length;
  const shown = evs.filter((e) => shownInHistory(e) && (showUndone || !undone.has(e.id)));
  // A heading for each day. While picking, each day gets a button that picks (or unpicks) all of its entries.
  const dayHead = (day) => {
    const live = shown.filter((e) => localDate(new Date(e.at)) === day && !undone.has(e.id));
    const label = new Date(day + 'T12:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    const all = sel && live.length && live.every((e) => sel.has(e.id));
    const btn = sel && live.length
      ? `<button class="btn ghost small" data-action="pick-day" data-day="${day}">${all ? 'Unpick this day' : `Pick all ${live.length}`}</button>`
      : '';
    return `<li class="day-head"><span>${day === localDate() ? 'Today' : esc(label)}</span>${btn}</li>`;
  };
  let lastDay = null;
  const rows = shown
    .map((e) => {
      const day = localDate(new Date(e.at));
      const head = day !== lastDay ? dayHead(day) : '';
      lastDay = day;
      return head + evRow(e);
    })
    .join('');
  function evRow(e) {
      const u = undone.has(e.id);
      if (sel) {
        const picked = !u && sel.has(e.id);
        return `<li class="ev ${e.type}${u ? ' undone' : ''}${picked ? ' picked' : ''}"${u ? '' : ` data-action="toggle-pick" data-event="${esc(e.id)}"`}>
          <span class="pick" aria-hidden="true">${picked ? '✓' : ''}</span>
          <span class="ev-emoji">${esc(e.emoji || (e.type === 'earn' ? '⭐' : '🎁'))}</span>
          <div class="ev-main">
            <div class="ev-label">${e.type === 'redeem' ? 'Prize: ' : ''}${esc(e.label)}</div>
            <div class="ev-date">${fmtDate(e.at)}${u ? ' · undone' : ''}</div>
          </div>
          <span class="ev-amt">${amountText(e)}</span>
        </li>`;
      }
      return `<li class="ev ${e.type}${u ? ' undone' : ''}">
        <span class="ev-emoji">${esc(e.emoji || (e.type === 'earn' ? '⭐' : '🎁'))}</span>
        <div class="ev-main">
          <div class="ev-label">${e.type === 'redeem' ? 'Prize: ' : ''}${esc(e.label)}</div>
          <div class="ev-date">${fmtDate(e.at)}${u ? ' · undone' : ''}</div>
        </div>
        <span class="ev-amt">${amountText(e)}</span>
        ${u ? '' : `<button class="btn ghost small" data-action="undo" data-event="${esc(e.id)}">Undo</button>`}
      </li>`;
  }
  return (
    topbar(back(kidHref(kid), kid.name), `📜 ${esc(kid.name)}'s history`) +
    `<main class="history" style="--kid:${kid.color}">
      <div class="summary">
        <div class="stat"><b>${earned}</b>stickers earned</div>
        <div class="stat"><b>${prizes}</b>${prizes === 1 ? 'prize' : 'prizes'} redeemed</div>
        <div class="stat"><b>${Math.max(balance(data, kid.id), 0)}</b>stickers now</div>
      </div>
      ${
        !evs.length
          ? ''
          : sel
            ? `<div class="select-bar">
                <span class="sel-count">${plural(sel.size, 'entry').replace('entrys', 'entries')} picked</span>
                ${sel.size ? '<button class="btn ghost small" data-action="pick-none">Clear</button>' : ''}
                <button class="btn ghost small" data-action="select-cancel">Cancel</button>
                <button class="btn danger small" data-action="undo-selected" ${sel.size ? '' : 'disabled'}>↩️ Undo ${sel.size || ''}</button>
              </div>`
            : `<div class="row start"><button class="btn ghost small" data-action="select-mode" data-kid="${esc(kid.id)}">☑️ Undo several at once</button></div>`
      }
      ${
        evs.length
          ? `<div class="filters" role="group" aria-label="Show">${[
              ['all', 'Everything'],
              ['earn', '⭐ Stickers earned'],
              ['redeem', '🎁 Prizes'],
            ]
              .map(([f, label]) => `<button class="chip${historyFilter === f ? ' on' : ''}" data-action="history-filter" data-filter="${f}" aria-pressed="${historyFilter === f}">${label}</button>`)
              .join('')}</div>`
          : ''
      }
      ${
        rows
          ? `<ul class="ev-list">${rows}</ul>`
          : evs.length
            ? `<p class="empty">${historyFilter === 'redeem' ? 'No prizes yet.' : 'No stickers earned yet.'}</p>`
            : '<p class="empty">Nothing yet. Go earn some stickers! ⭐</p>'
      }
      ${hiddenUndone ? `<button class="btn ghost small show-undone" data-action="toggle-undone">${
        showUndone ? 'Hide undone' : `Show ${hiddenUndone} undone`
      }</button>` : ''}
    </main>`
  );
}

function lastBackupHTML() {
  const at = data.settings.lastBackupAt;
  if (!at) return '<p class="backup-status warn">No backup yet</p>';
  const days = Math.floor((Date.now() - Date.parse(at)) / 86400000);
  const when = new Date(at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return `<p class="backup-status${days >= 30 ? ' warn' : ''}">Last backup: ${when} (${days > 0 ? plural(days, 'day') + ' ago' : 'today'})</p>`;
}

function kidSettings(kid) {
  const k = `data-kid="${esc(kid.id)}"`;
  const ref = (list, item) => `${k} data-list="${list}" data-item="${esc(item.id)}"`;
  const del = (list, item) =>
    `<button class="icon-btn small" data-action="del-item" ${ref(list, item)} aria-label="Remove ${esc(item.name)}">🗑️</button>`;
  const tierOptions = (cur) =>
    sortedTiers(data).map((t) => `<option value="${t.id}"${cur === t.id ? ' selected' : ''}>${t.emoji} ${esc(t.name)}</option>`).join('');

  const jobs = kid.jobs
    .map(
      (j) => `<div class="item">
        <button class="emoji-btn" data-action="pick-emoji" data-target="item" ${ref('jobs', j)} aria-label="Change icon for ${esc(j.name)}">${esc(j.emoji)}</button>
        <input class="field name-in" data-field="item-name" ${ref('jobs', j)} value="${esc(j.name)}" aria-label="Job name">
        <label class="num"><input class="field" type="number" inputmode="numeric" min="1" max="99" data-field="item-stickers" ${ref('jobs', j)} value="${j.stickers}" aria-label="Stickers">${esc(kid.sticker)}</label>
        ${del('jobs', j)}
      </div>`
    )
    .join('');
  const prizes = kid.prizes
    .map(
      (p) => `<div class="item">
        <button class="emoji-btn" data-action="pick-emoji" data-target="item" ${ref('prizes', p)} aria-label="Change icon for ${esc(p.name)}">${esc(p.emoji)}</button>
        <input class="field name-in" data-field="item-name" ${ref('prizes', p)} value="${esc(p.name)}" aria-label="Prize name">
        <select class="field" data-field="item-tier" ${ref('prizes', p)} aria-label="Prize size">${tierOptions(p.tier)}</select>
        <button class="icon-btn small" data-action="search" data-q="${esc(p.name)}" aria-label="Look up ${esc(p.name)} in stores">🔍</button>
        ${del('prizes', p)}
      </div>`
    )
    .join('');

  return `<section class="panel kid-panel" style="--kid:${kid.color}">
    <h2>${esc(kid.avatar)} ${esc(kid.name)}</h2>
    <div class="kid-fields">
      <label>Name<input class="field" data-field="kid-name" ${k} value="${esc(kid.name)}"></label>
      <label>Picture<button class="emoji-btn" data-action="pick-emoji" data-target="avatar" ${k} aria-label="Change ${esc(kid.name)}'s picture">${esc(kid.avatar)}</button></label>
      <label>Sticker<button class="emoji-btn" data-action="pick-emoji" data-target="sticker" ${k} aria-label="Change ${esc(kid.name)}'s sticker">${esc(kid.sticker)}</button></label>
    </div>
    <h3>Jar style</h3>
    <div class="style-picks">${Object.entries(JAR_STYLES)
      .map(
        ([id, s]) => `<button class="style-pick${id === jarStyleOf(kid) ? ' on' : ''}" data-action="set-style" ${k} data-style="${id}" aria-pressed="${id === jarStyleOf(kid)}">
          ${jarHTML(kid, Math.round((sortedTiers(data).at(-1)?.cost || 20) * 0.6), id)}<span>${esc(s.name)}</span>
        </button>`
      )
      .join('')}</div>
    ${jarStyleOf(kid) === 'fish' ? fishSettingsHTML(kid) : ''}
    <h3>Color</h3>
    <div class="potion-row">
      <div class="jar-preview">${jarHTML(kid, balance(data, kid.id))}</div>
      <div class="swatches">
        ${POTION_COLORS.map(
          (c) => `<button class="swatch${c.toLowerCase() === kid.color.toLowerCase() ? ' on' : ''}" style="background:${c}" data-action="set-color" ${k} data-color="${c}" aria-label="Jar color ${c}"></button>`
        ).join('')}
        <label class="swatch custom" title="Pick any color"><input type="color" data-field="kid-color" ${k} value="${kid.color}" aria-label="Pick any jar color">🎨</label>
      </div>
    </div>
    <p class="hint">Icons pick themselves from the name you type. Tap an icon to choose a different one.</p>
    <h3>Jobs</h3>
    <div class="items">${jobs || '<p class="hint">No jobs yet.</p>'}</div>
    <button class="btn ghost small" data-action="add-item" ${k} data-list="jobs">＋ Add job</button>
    <h3>Prize wish list</h3>
    ${
      kid.wishes.length
        ? `<a class="btn small review" href="${kidHref(kid, 'wishes')}">💡 ${plural(kid.wishes.length, 'new idea')} from ${esc(kid.name)} to review</a>`
        : ''
    }
    <div class="items">${prizes || '<p class="hint">No prizes yet.</p>'}</div>
    <button class="btn ghost small" data-action="add-item" ${k} data-list="prizes">＋ Add prize</button>
    <h3>Sticker count</h3>
    <div class="row start set-count">
      <span>${esc(kid.name)} has <b>${Math.max(balance(data, kid.id), 0)}</b>. Set it to</span>
      <input class="field" type="number" inputmode="numeric" min="0" max="999" id="count-${esc(kid.id)}" aria-label="New sticker count for ${esc(kid.name)}">
      <button class="btn small" data-action="set-count" ${k}>Set</button>
    </div>
    <p class="hint">Fixes the total in one step (for example after joke stickers). It shows in History as one entry you can undo.</p>
    <div class="danger-zone"><button class="btn danger small" data-action="del-kid" ${k}>Remove ${esc(kid.name)}</button></div>
  </section>`;
}

function fishSettingsHTML(kid) {
  const f = fishFor(kid, data.kids.indexOf(kid));
  const k = `data-kid="${esc(kid.id)}"`;
  const opts = (all, cur) => Object.entries(all).map(([id, v]) => `<option value="${id}"${id === cur ? ' selected' : ''}>${esc(typeof v === 'string' ? v : v.name)}</option>`).join('');
  return `<h3>🐟 ${esc(kid.name)}'s fish</h3>
    <div class="fish-fields">
      <label>Name<input class="field" data-field="fish-name" ${k} value="${esc(f.name)}" maxlength="20" placeholder="Fish name"></label>
      <label>Colours<select class="field" data-field="fish-look" ${k}>${opts(FISH_LOOKS, f.look)}</select></label>
      <label>Tank<select class="field" data-field="fish-tank" ${k}>${opts(FISH_TANKS, f.tank)}</select></label>
      <label>Decoration<select class="field" data-field="fish-decor" ${k}>${opts(FISH_DECOR, f.decor)}</select></label>
      <label>Arrived<input class="field" type="date" data-field="fish-since" ${k} value="${esc(f.since)}"></label>
    </div>
    <p class="hint">The fish grows a little each day from when it arrived. Stickers add things to the tank, and tapping the water on ${esc(kid.name)}'s page feeds it.</p>`;
}

function settingsView() {
  const tiers = sortedTiers(data)
    .map(
      (t) => `<label class="tier-row">
        <span class="tier-emoji">${t.emoji}</span>
        <span class="tier-name">${esc(t.name)}</span>
        <input class="field" type="number" inputmode="numeric" min="1" max="999" value="${t.cost}" data-field="tier-cost" data-tier="${t.id}">
        <span>stickers</span>
      </label>`
    )
    .join('');
  return (
    topbar('<a class="btn ghost back" href="#/">✓ Done</a>', '⚙️ Parent settings') +
    `<main class="settings">
      <p class="hint center">Changes save as soon as you make them.</p>
      <section class="panel">
        <h2>Prize tiers</h2>
        <p class="hint">How many stickers each size of prize costs.</p>
        <div class="tier-rows">${tiers}</div>
      </section>
      ${data.kids.map(kidSettings).join('')}
      <section class="panel center"><button class="btn ghost" data-action="add-kid">＋ Add a kid</button></section>
      <section class="panel">
        <h2>Grown-up lock</h2>
        <p class="hint">The PIN is needed to award stickers, redeem prizes and open settings. After you enter it, it stays unlocked for ${UNLOCK_MINUTES} minutes.</p>
        <button class="btn ghost small" data-action="change-pin">Change PIN</button>
        <label class="check"><input type="checkbox" data-field="sound" ${data.settings.sound ? 'checked' : ''}> Play a sound when stickers are awarded</label>
        <div class="sound-row">
          <label>Sound <select class="field" data-field="sound-style">${SOUNDS.map((s) => `<option value="${s.id}" ${s.id === soundStyle().id ? 'selected' : ''}>${s.name}</option>`).join('')}</select></label>
          <button class="btn ghost" data-action="test-sound">▶︎ Play</button>
        </div>
        <p class="hint">No sound? Check the iPad volume, and that the mute button in Control Center is off.</p>
      </section>
      <section class="panel">
        <h2>🪥 Brushing</h2>
        <label class="tier-row">How long to brush
          <select class="field" data-field="brush-seconds">${[60, 90, 120, 150, 180]
            .map((s) => `<option value="${s}"${(data.settings.brushSeconds || 60) === s ? ' selected' : ''}>${s % 60 ? `${Math.floor(s / 60)}½` : s / 60} minute${s === 60 ? '' : 's'}</option>`)
            .join('')}</select>
        </label>
        <label class="check"><input type="checkbox" data-field="speak" ${speechOn() ? 'checked' : ''}> Speak brushing instructions out loud on this iPad</label>
      </section>
      ${syncPanelHTML()}
      <section class="panel">
        <h2>Backup</h2>
        <p class="hint">${
          store.auth
            ? 'The board syncs through your Firebase account. Export a backup now and then as an extra safety net.'
            : 'Everything is saved on this device only. Export a backup now and then, and always before moving to a new device or the synced version.'
        }</p>
        ${lastBackupHTML()}
        <div class="row start">
          <button class="btn" data-action="export">⬇️ Export backup</button>
          <button class="btn ghost" data-action="import">⬆️ Import backup</button>
        </div>
        <input type="file" id="import-file" accept="application/json,.json" hidden>
        <h3>🧹 Tidy up history</h3>
        <p class="hint">${data.events.length.toLocaleString()} history entries. Keeps the last ${TIDY_DAYS} days and folds older entries into one per kid. Sticker counts stay the same, and a backup is saved first.</p>
        <div class="row start"><button class="btn ghost" data-action="tidy">🧹 Tidy up history</button></div>
      </section>
    </main>`
  );
}

function syncPanelHTML() {
  if (store.syncUnavailable) {
    return `<section class="panel"><h2>☁️ Syncing</h2>
      <p class="backup-status warn">Sync couldn't start, probably because there's no internet. This is the last synced copy, and changes are paused. Connect to the internet and reopen the app.</p></section>`;
  }
  if (!store.auth) return '';
  return `<section class="panel"><h2>☁️ Syncing</h2>
    <p class="hint">Changes show up on every signed-in device within a few seconds. Without internet, changes are kept and sent once it reconnects.</p>
    <p class="backup-status">Signed in as ${esc(store.auth.user?.email || '')}</p>
    ${
      store.disconnected
        ? '<p class="backup-status warn">This iPad isn\'t receiving updates from the other devices. Check its Wi-Fi. If it has Screen Time limits on websites (Settings → Screen Time → Content & Privacy Restrictions → App Store, Media, Web & Games → Web Content), allow firestore.googleapis.com, or set it to Unrestricted, then reopen the app.</p>'
        : ''
    }
    ${
      store.inMemory
        ? '<p class="backup-status warn">Safari won\'t let the app save its offline copy on this iPad (its storage limit for the app is full), so the board isn\'t kept for offline use here. It still syncs normally while online. If you see this for long, removing the app from the Home Screen and adding it again resets that storage.</p>'
        : ''
    }
    <div class="row start">${store.inspect ? '<button class="btn ghost small" data-action="check-stored">🔎 See what\'s stored online</button>' : ''}
    <button class="btn ghost small" data-action="sign-out">Sign out of this device</button></div></section>`;
}

/* ---------- sign-in (only when syncing is turned on) ---------- */
function authMessage(err) {
  const code = err?.code || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(code)) return "That email or password didn't work.";
  if (/too-many-requests/.test(code)) return 'Too many tries. Wait a minute, then try again.';
  if (/network-request-failed/.test(code)) return 'No internet connection. Connect and try again.';
  return 'Sign-in failed. Please try again.';
}

function showSignIn(message = '', email = '') {
  window.__appStarted = true;
  app.innerHTML = `<main class="signin">
    <div class="panel signin-card">
      <div class="signin-logo">🧪</div>
      <h1>Sticker Board</h1>
      <p class="hint">Grown-ups: sign in once on this device to sync the board between your devices.</p>
      <form id="signin-form">
        <label>Email<input class="field wide" type="email" name="email" autocomplete="username" value="${esc(email)}" required></label>
        <label>Password<input class="field wide" type="password" name="password" autocomplete="current-password" required></label>
        <p class="err"${message ? '' : ' hidden'}>${esc(message)}</p>
        <button class="btn go wide-btn">Sign in</button>
      </form>
      <button type="button" class="link" id="forgot-pw">Forgot password?</button>
    </div>
  </main>`;
  const form = document.getElementById('signin-form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button');
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    try {
      await store.auth.signIn(form.email.value, form.password.value);
      if (data || store.refused) location.reload(); // start again as the family
      else await startBoard();
    } catch (err) {
      console.error(err);
      showSignIn(authMessage(err), form.email.value);
    }
  };
  document.getElementById('forgot-pw').onclick = async () => {
    const addr = form.email.value.trim();
    if (!addr) return showSignIn('Type your email above first, then tap “Forgot password?”.');
    try {
      await store.auth.sendReset(addr);
      showSignIn(`If ${addr} has an account, a reset email is on its way.`, addr);
    } catch (err) {
      showSignIn(authMessage(err), addr);
    }
  };
}

actions['sign-out'] = async () => {
  const ok = await confirmDialog(
    'Sign out?',
    'This device will stop showing the synced board until a grown-up signs in again. Nothing is deleted.',
    'Sign out',
    true
  );
  if (!ok) return;
  await store.auth.signOut();
  location.hash = '#/';
  location.reload();
};

/* ---------- toothbrush timer and stickers from the other iPad (see fun.js; the games are in the Game Room) ---------- */
const fun = createFun({
  app,
  store,
  esc,
  uid,
  kidById,
  kidHref,
  topbar,
  back,
  celebrate,
  chime,
  requireParent,
  award,
  data: () => data,
  topCost: () => sortedTiers(data).at(-1)?.cost || 20,
  // Draw a kid's jar at `bal` stickers, rising from `from` if given.
  jarHTML(kid, bal, from) {
    pop = from == null ? null : { kidId: kid.id, from };
    const html = jarHTML(kid, bal);
    pop = null;
    return html;
  },
});

/* ---------- routing ---------- */
function parseRoute() {
  try {
    const [view = 'board', id, sub, arg] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    return { view, id, sub, arg };
  } catch {
    return { view: 'board' };
  }
}

function render() {
  if (!data) return; // still signing in
  const r = parseRoute();
  const kid = r.view === 'kid' ? kidById(r.id) : null;
  if (!(kid && r.sub === 'history' && selecting?.kidId === kid.id)) selecting = null;
  if (!(kid && r.sub === 'history')) {
    historyFilter = 'all';
    showUndone = false;
  }
  if (play && !(kid && kid.id === play.kidId && !r.sub)) play = null; // left the kid's page: pretend stickers go away
  if (kid && fun.isRoute(r.sub)) {
    fun.render(kid, r); // Play screens draw themselves (see fun.js)
    window.__appStarted = true;
    pop = null;
    return;
  }
  fun.leave();
  let html;
  if (kid) {
    const views = { redeem: redeemView, history: historyView, wishes: wishesView };
    html = (views[r.sub] || kidView)(kid);
  }
  else if (r.view === 'settings') {
    if (!isUnlocked()) {
      location.hash = '#/';
      return;
    }
    html = settingsView();
  } else if (r.view === 'stored' && store.inspect) html = storedView();
  else html = boardView();
  app.innerHTML = html;
  fitAll();
  window.__appStarted = true; // tells index.html the app is up, so it won't show its "didn't load" screen
  pop = null;
}

/* ---------- start ---------- */
// When another device changes the board, wait until the parent finishes typing or closes a dialog.
let renderWaiting = false;
function renderWhenIdle() {
  const a = document.activeElement;
  if ((a && app.contains(a) && a.matches('input, select, textarea')) || !modalRoot.hidden) {
    renderWaiting = true;
    return;
  }
  renderWaiting = false;
  render();
}
const retryRender = () => setTimeout(() => renderWaiting && renderWhenIdle(), 0);
app.addEventListener('focusout', retryRender);
new MutationObserver(() => modalRoot.hidden && retryRender()).observe(modalRoot, { attributes: true, attributeFilter: ['hidden'] });

async function startBoard() {
  let saved = null;
  try {
    saved = await store.load();
  } catch (err) {
    console.error('Could not read saved data', err);
  }
  // Only a server that says there is no board yet (or a device that never syncs) may start with a new one:
  // anywhere else it would look like the real board, and saving it could replace that.
  const mayStartNew = store.remoteEmpty || !(store.auth || store.syncUnavailable);
  if (saved && !mayStartNew) {
    try {
      normalize(saved);
    } catch (err) {
      console.error('Saved data was unreadable', err);
      saved = null;
    }
  }
  if (!saved && !mayStartNew) {
    if (store.refused) return showSignIn("This iPad isn't signed in to the family's board. A grown-up can sign in here.");
    app.innerHTML = `<main class="start-fail"><div class="panel center">
      <p class="start-emoji">📶</p><h2>The sticker board needs the internet</h2>
      <p class="hint">This iPad hasn't loaded the board yet. Connect to Wi-Fi, and it comes up by itself.</p>
      <button class="btn" onclick="location.reload()">Try again</button></div></main>`;
    window.__appStarted = true;
    return;
  }
  const firstUpload = !saved && store.remoteEmpty;
  if (firstUpload) saved = await store.localCopy().catch(() => null); // this device's board from before syncing
  try {
    data = saved ? normalize(saved) : defaultData();
  } catch (err) {
    console.error('Saved data was unreadable', err);
    data = defaultData();
  }
  render();

  if (firstUpload) {
    const summary = data.kids.map((k) => `${k.name} ${Math.max(balance(data, k.id), 0)}`).join(', ');
    const ok = await confirmDialog(
      'Start syncing',
      `There's no synced board yet. Use the board on this device (${summary}) as the starting point for every device?`,
      'Use this board'
    );
    if (!ok) {
      data = defaultData();
      render();
      toast('Starting fresh. To use a backup instead: ⚙️ Settings → Import backup.');
    } else toast('☁️ Syncing is on');
    await commit({ replace: true });
  } else if (!saved || saved.schemaVersion !== data.schemaVersion) await commit();

  store.onChange((doc) => {
    try {
      data = normalize(doc);
      renderWhenIdle();
    } catch (err) {
      console.error(err);
    }
  });
  if (store.syncUnavailable) toast("⚠️ Sync couldn't start. Connect to the internet and reopen the app.");
  if (!funStarted) {
    funStarted = true;
    fun.start(); // stickers sent between the kids' iPads
  }
}
let funStarted = false;

async function init() {
  startFishFeeding({ root: app, say: speak, chime }); // tap the tank to feed the fish (fish.js)
  // A save the cloud refused (e.g. a permissions rule) would otherwise only show up later as a lost change.
  window.addEventListener('sync-offline', () => toast("⚠️ This iPad isn't getting updates from the other iPads. A grown-up can check ⚙️ Settings → Syncing."));
  // A device with no copy of the board yet is downloading it (this can take a while the first time).
  window.addEventListener('sync-loading', () => {
    if (data) return;
    window.__appStarted = true;
    app.innerHTML = `<main class="start-fail"><div class="panel center">
      <p class="start-emoji">☁️</p><h2>Getting the board…</h2>
      <p class="hint">The first time on this iPad can take a minute.</p></div></main>`;
  });
  // The board arrived after all, while "needs the internet" was showing.
  window.addEventListener('sync-ready', () => !data && startBoard());
  window.addEventListener('online', () => !data && store.syncUnavailable && location.reload());
  window.addEventListener('sync-state', () => data && renderWhenIdle());
  window.addEventListener('sync-signed-out', () => showSignIn());
  window.addEventListener('sync-error', (e) => {
    const code = e.detail?.code ? ` (${e.detail.code})` : '';
    toast(`⚠️ That change didn't reach the cloud${code}. It may not stay.`);
  });
  window.addEventListener('hashchange', () => {
    render();
    window.scrollTo(0, 0);
  });
  // iPad keeps the app suspended in the background for days, so it can keep running an old copy.
  // After a long time away, reload on return: that picks up any update (and the latest board).
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      return;
    }
    if (hiddenAt && Date.now() - hiddenAt > RELOAD_AFTER_AWAY_MS && modalRoot.hidden) {
      location.reload();
      return;
    }
    if (unlockedUntil && !isUnlocked()) {
      unlockedUntil = 0;
      render();
    }
  });
  if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) {
    navigator.serviceWorker.register('sw.js').catch((err) => console.error('Offline support unavailable', err));
  }

  if (store.auth && !(await store.auth.ready())) return showSignIn();
  await startBoard();
}

init();
