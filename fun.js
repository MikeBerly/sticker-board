/*
 * fun.js — the toothbrush timer, and stickers sent from the other iPad.
 *
 * The games moved to their own app, the Game Room (a separate GitHub repo, game-room), which keeps its
 * records in its own Game Club. The brushing race still uses the family's records. (The sticker pop-up
 * below listens there too; since the Game Room moved to its club, only older copies of it send there.)
 *
 * Nothing here changes stickers. The one exception is the toothbrush timer's "Get my sticker" button,
 * which asks a grown-up first and then awards the kid's brushing job as usual.
 *
 * Routes (under #/kid/{id}/…):
 *   brush             toothbrush timer
 *   play              (old Play menu) goes back to the kid's page
 *
 * Instructions are spoken out loud (the iPad's built-in voice), so kids don't need to read.
 * Spoken instructions can be turned off per iPad in Settings.
 */

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, '0')}`;

/* ---------- speech (per iPad) ---------- */
const SPEAK_KEY = 'stickerBoard.speak';
export function speechOn() {
  try {
    return localStorage.getItem(SPEAK_KEY) !== 'off';
  } catch {
    return true;
  }
}
export function setSpeech(on) {
  try {
    localStorage.setItem(SPEAK_KEY, on ? 'on' : 'off');
  } catch {
    // private mode: speech stays on
  }
}
let voice = null;
function findVoice() {
  const voices = window.speechSynthesis?.getVoices?.() || [];
  voice =
    voices.find((v) => /^en[-_]CA/i.test(v.lang)) ||
    voices.find((v) => /^en[-_]US/i.test(v.lang) && /samantha|ava|allison|karen/i.test(v.name)) ||
    voices.find((v) => /^en/i.test(v.lang)) ||
    null;
}
if (window.speechSynthesis) {
  findVoice();
  window.speechSynthesis.addEventListener?.('voiceschanged', findVoice);
}
export function say(text) {
  if (!text || !speechOn() || !window.speechSynthesis) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    if (voice) u.voice = voice;
    u.lang = voice?.lang || 'en-US';
    u.rate = 0.92;
    u.pitch = 1.08;
    window.speechSynthesis.speak(u);
  } catch {
    // no voice on this device
  }
}
const hush = () => {
  try {
    window.speechSynthesis?.cancel();
  } catch {}
};

/* ---------- the module ---------- */
export function createFun(ctx) {
  const { app, store, esc, kidById, kidHref, topbar, back, celebrate, chime } = ctx;
  const live = store.live;
  let cur = null; // the mounted screen: { key, cleanup: [] }

  const later = (fn, ms) => {
    const t = setTimeout(fn, ms);
    cur?.cleanup.push(() => clearTimeout(t));
  };
  const every = (fn, ms) => {
    const t = setInterval(fn, ms);
    cur?.cleanup.push(() => clearInterval(t));
  };
  const listen = (fn) => {
    app.addEventListener('click', fn);
    cur?.cleanup.push(() => app.removeEventListener('click', fn));
  };
  function clean() {
    if (!cur) return;
    for (const fn of cur.cleanup.splice(0)) {
      try {
        fn();
      } catch {}
    }
  }
  function leave() {
    clean();
    cur = null;
    hush();
  }

  const shell = (kid, title, backHref, backLabel, body) =>
    topbar(back(backHref, backLabel), title) + `<main class="fun" data-fun style="--kid:${kid.color}">${body}</main>`;
  const others = (kid) => ctx.data().kids.filter((k) => k.id !== kid.id);

  /** Called by app.js render() for these routes. Re-renders from a sync are ignored while a screen is up. */
  function render(kid, r) {
    const key = `${kid.id}/${r.sub}/${r.arg || ''}`;
    if (cur && cur.key === key && app.querySelector('[data-fun]')) return;
    leave();
    cur = { key, cleanup: [] };
    if (r.sub === 'brush') return brush(kid);
    location.hash = kidHref(kid); // the old Play menu (the games are in the Game Room now)
  }

  /* ---------- toothbrush timer ---------- */
  const SECTIONS = [
    ['Top teeth, this side!', '⬆️'],
    ['Top teeth, other side!', '⬆️'],
    ['Bottom teeth, this side!', '⬇️'],
    ['Bottom teeth, other side!', '⬇️'],
  ];
  function mouthSVG(active) {
    const q = (i, x, y) =>
      `<rect x="${x}" y="${y}" width="66" height="30" rx="12" class="tooth-q${i === active ? ' on' : ''}${i < active ? ' done' : ''}"/>`;
    return `<svg class="mouth" viewBox="0 0 160 100" aria-hidden="true">
      <ellipse cx="80" cy="50" rx="78" ry="48" class="lips"/>
      ${q(0, 12, 18)}${q(1, 82, 18)}${q(2, 12, 52)}${q(3, 82, 52)}
    </svg>`;
  }
  // The kid's brushing job for this time of day (morning before 3 pm, otherwise night).
  function brushJob(kid) {
    const jobs = kid.jobs.filter((j) => /brush|teeth|tooth|🪥/i.test(j.name + j.emoji));
    if (jobs.length <= 1) return jobs[0] || null;
    const morning = new Date().getHours() < 15;
    const re = morning ? /morning|am\b|☀️|☀/i : /night|evening|bed|pm\b|🌙/i;
    return jobs.find((j) => re.test(j.name)) || jobs[0];
  }

  function brush(kid) {
    const secs = ctx.data().settings.brushSeconds || 60;
    const top = ctx.topCost();
    let state = 'ready'; // ready → brushing ⇄ paused → done
    let used = 0; // seconds brushed so far
    let since = 0; // when the current stretch started
    let shownBal = 0;
    let section = -1;
    let sentAt = 0;
    let siblings = {};

    const elapsed = () => used + (state === 'brushing' ? (Date.now() - since) / 1000 : 0);
    const jarBox = () => app.querySelector('.brush-jar');

    function draw() {
      const job = brushJob(kid);
      app.innerHTML = shell(
        kid,
        '🪥 Brush teeth',
        kidHref(kid),
        kid.name,
        `<div class="brush">
          <div class="brush-jar">${ctx.jarHTML(kid, shownBal)}</div>
          <div class="brush-side">
            <div class="brush-time">${fmtTime(secs)}</div>
            <div class="brush-mouth">${mouthSVG(-1)}</div>
            <p class="brush-cue">Ready?</p>
            <div class="brush-buttons"><button class="btn go big-btn" data-brush="start">▶️ Start</button></div>
            <div class="brush-friends"></div>
          </div>
        </div>
        <template id="brush-done">
          <div class="brush-buttons">
            ${job ? `<button class="btn go big-btn" data-brush="sticker">⭐ Get my sticker</button>` : ''}
            <a class="btn ghost" href="${kidHref(kid)}">‹ ${esc(kid.name)}</a>
          </div>
        </template>`
      );
    }
    function buttons(html) {
      app.querySelector('.brush-buttons').outerHTML = html;
    }
    function tick() {
      if (state !== 'brushing') return;
      const t = Math.min(elapsed(), secs);
      const p = t / secs;
      const s = Math.min(3, Math.floor(p * 4));
      app.querySelector('.brush-time').textContent = fmtTime(secs - t);
      if (s !== section) {
        section = s;
        app.querySelector('.brush-mouth').innerHTML = mouthSVG(s);
        app.querySelector('.brush-cue').textContent = `${SECTIONS[s][1]} ${SECTIONS[s][0]}`;
        if (s > 0) chime([783.99, 1046.5]);
        say(SECTIONS[s][0]);
      }
      // Refill the jar every couple of seconds (it animates the rise between).
      const bal = Math.round(p * top);
      if (bal !== shownBal && (bal - shownBal >= Math.max(1, top / 15) || t >= secs)) {
        jarBox().innerHTML = ctx.jarHTML(kid, bal, shownBal);
        shownBal = bal;
      }
      share(p, false);
      if (t >= secs) done();
    }
    function done() {
      state = 'done';
      jarBox().innerHTML = ctx.jarHTML(kid, top, shownBal);
      app.querySelector('.brush-time').textContent = '🎉';
      app.querySelector('.brush-mouth').innerHTML = mouthSVG(4);
      app.querySelector('.brush-cue').textContent = 'All done! Sparkly teeth!';
      buttons(app.querySelector('#brush-done').innerHTML);
      celebrate('🦷', 26);
      chime([523.25, 659.25, 783.99, 1046.5, 1318.5]);
      say(`All done! Great brushing, ${kid.name}!`);
      share(1, true);
    }
    // Brushing race: tell the other iPads how far along we are, and show theirs.
    function share(p, finished) {
      if (!live?.shared) return;
      if (!finished && Date.now() - sentAt < 2000) return;
      sentAt = Date.now();
      live.update('brush', { [kid.id]: { p: Math.round(p * 100) / 100, at: Date.now(), done: finished } }).catch(() => {});
    }
    function drawFriends() {
      const box = app.querySelector('.brush-friends');
      if (!box) return;
      const now = Date.now();
      box.innerHTML = others(kid)
        .filter((k) => siblings[k.id] && now - siblings[k.id].at < 8000)
        .map((k) => {
          const s = siblings[k.id];
          return `<div class="friend" style="--kid:${k.color}">
            <span class="friend-avatar">${esc(k.avatar)}</span>
            <span class="friend-bar"><span style="width:${Math.round(s.p * 100)}%"></span></span>
            <span>${s.done ? '✅' : '🪥'}</span>
          </div>`;
        })
        .join('');
    }

    draw();
    if (live?.shared) {
      const stop = live.watch('brush', (rec) => {
        siblings = rec || {};
        drawFriends();
      });
      cur.cleanup.push(stop);
      every(drawFriends, 3000);
    }
    every(tick, 250);
    listen(async (e) => {
      const b = e.target.closest('[data-brush]');
      if (!b) return;
      const what = b.dataset.brush;
      if (what === 'start') {
        state = 'brushing';
        since = Date.now();
        section = -1;
        buttons(`<div class="brush-buttons"><button class="btn ghost big-btn" data-brush="pause">⏸️ Pause</button></div>`);
        say("Let's brush!");
        later(tick, 900);
      } else if (what === 'pause') {
        used = elapsed();
        state = 'paused';
        buttons(`<div class="brush-buttons"><button class="btn go big-btn" data-brush="go">▶️ Keep going</button></div>`);
      } else if (what === 'go') {
        since = Date.now();
        state = 'brushing';
        buttons(`<div class="brush-buttons"><button class="btn ghost big-btn" data-brush="pause">⏸️ Pause</button></div>`);
      } else if (what === 'sticker') {
        const job = brushJob(kid);
        if (!job || !(await ctx.requireParent())) return;
        location.hash = kidHref(kid);
        ctx.award(kid, job);
      }
    });
  }

  /* ---------- stickers sent by a sibling: pop up on any of the kid's screens ---------- */
  const seen = new Set();
  let mailbox = {};
  let mailReady = false;
  function showMail() {
    const m = location.hash.match(/^#\/kid\/([^/]+)/);
    const kid = m ? kidById(decodeURIComponent(m[1])) : null;
    const msg = kid && mailbox[kid.id];
    if (!msg || seen.has(msg.id)) return;
    seen.add(msg.id);
    if (Date.now() - (msg.at || 0) > 60000) return; // too old to be a surprise
    const from = kidById(msg.from);
    const el = document.createElement('div');
    el.className = 'mail-pop';
    el.innerHTML = `<div class="mail-card" style="--kid:${from?.color || '#8b5cf6'}"><div class="mail-emoji">${esc(msg.emoji)}</div><p>From ${esc(from?.avatar || '')} ${esc(from?.name || 'someone')}</p></div>`;
    document.body.append(el);
    el.addEventListener('click', () => el.remove());
    setTimeout(() => el.remove(), 4000);
    chime([783.99, 987.77, 1174.66]);
    say(`${from?.name || 'Someone'} sent you a sticker!`);
  }
  function start() {
    if (!live) return;
    live.watch(
      'mail',
      (rec) => {
        mailbox = rec || {};
        if (!mailReady) {
          // Stickers sent before the app opened don't pop up.
          for (const m of Object.values(mailbox)) if (m?.id && Date.now() - (m.at || 0) > 60000) seen.add(m.id);
          mailReady = true;
        }
        showMail();
      },
      () => {}
    );
    window.addEventListener('hashchange', showMail);
  }

  return { render, leave, start, isRoute: (sub) => ['play', 'brush'].includes(sub) };
}
