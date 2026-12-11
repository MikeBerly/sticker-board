/*
 * roll.js — Roll Along (Play menu): press anywhere and slide a finger to roll a ball along a track in the sky
 * without rolling off. Stars to collect, checkpoints, a speed pad, moving islands, and a stopwatch with
 * each kid's best time per track (saved on this iPad). Everything is drawn here on a canvas.
 */

/* ---------- tracks: pieces are [x, y, width, length]; +y is forward ---------- */
export const TRACKS = [
  { id: 'sunny', name: 'Sunny Path', em: '🌼', about: 'Wide and easy', top: '#7fd85a', top2: '#93e46d', side: '#4e9e37', tint: '#e6f8d9',
    pieces: [[-3,0,6,12],[-2.5,12,5,18],[-2.5,30,13,6],[4.5,36,6,20],[-6,56,16.5,6],[-6,62,6,18],[-8,80,10,11]],
    movers: [], boosts: [],
    stars: [[0,8],[0,22],[4,33],[7.5,44],[7.5,52],[2,59],[-3,68],[-3,76]],
    checks: [[0,2.5],[7.5,38],[-3,64]], finish: 85 },
  { id: 'garden', name: 'Garden Wiggle', em: '🌷', about: 'Lots of easy turns', top: '#ff9ec4', top2: '#ffb3d1', side: '#d46b98', tint: '#ffe4ef',
    pieces: [[-3,0,6,10],[-2,10,4,10],[-2,20,12,4],[6,24,4,12],[-8,36,18,4],[-8,40,4,12],[-8,52,14,4],[2,56,4,12],[-4,68,12,10]],
    movers: [], boosts: [],
    stars: [[0,15],[4,22],[8,30],[1,38],[-6,46],[-1,54],[4,61],[4,65]],
    checks: [[0,2.5],[8,26],[-6,42],[4,58]], finish: 73 },
  { id: 'zigzag', name: 'Zigzag Bridges', em: '🌉', about: 'Skinny bridges and a speed pad', top: '#5ab8f5', top2: '#73c6fa', side: '#2f7fb8', tint: '#dcefff',
    pieces: [[-3,0,6,10],[-1.25,10,2.5,12],[-4,22,8,6],[1.5,28,2.5,10],[-2,38,8,5],[-1.5,43,2.5,10],[-6,53,8,5],[-5,58,3,16],[-8,74,10,11]],
    movers: [], boosts: [[-5,61,3,3]],
    stars: [[0,15],[2.75,33],[2,40.5],[-0.25,48],[-3.5,67],[-3.5,71]],
    checks: [[0,2.5],[0,25],[4.5,40.5],[-2,55.5]], finish: 79 },
  { id: 'speedy', name: 'Speedy Slide', em: '🚀', about: 'Three speed pads. Zoom!', top: '#4fd1c5', top2: '#6ee0d5', side: '#2a9d93', tint: '#d9f7f4',
    pieces: [[-3,0,6,10],[-2,10,4,30],[-2,40,10,6],[4,46,4,20],[-6,66,14,6],[-6,72,4,14],[-9,86,10,10]],
    movers: [], boosts: [[-2,14,4,3],[4,50,4,3],[-6,74,4,3]],
    stars: [[0,8],[0,26],[0,34],[3,43],[6,58],[1,69],[-4,80],[-4,84]],
    checks: [[0,2.5],[6,48],[-4,70]], finish: 91 },
  { id: 'islands', name: 'Moving Islands', em: '🏝️', about: 'Wait for the islands to line up', top: '#b48cf2', top2: '#c4a2f7', side: '#7a55bd', tint: '#efe5ff',
    pieces: [[-3,0,6,10],[-1.5,10,3,10],[-3,26,6,6],[-1.2,32,2.4,10],[-4,42,8,5],[-1.5,53,3,8],[-5,69,10,11]],
    movers: [{ r: [-2,20,4,6], ax: 3.5, ay: 0, p: 7, ph: 0 }, { r: [-2,47,4,6], ax: 4, ay: 0, p: 8, ph: 1.5 }, { r: [-2,62,4,6], ax: 0, ay: 2.5, p: 6, ph: -1.2 }],
    boosts: [],
    stars: [[0,15],[0,30],[0,37],[2.5,44.5],[0,59],[0,66]],
    checks: [[0,2.5],[0,28],[0,44.5],[0,56]], finish: 74 },
  { id: 'tightrope', name: 'Tightrope', em: '🎪', about: 'Super skinny. Go slow!', top: '#ff6b6b', top2: '#ff8787', side: '#c44545', tint: '#ffe3e3',
    pieces: [[-3,0,6,8],[-0.9,8,1.8,12],[-3,20,6,4],[-0.9,24,1.8,8],[-0.9,32,6,1.8],[3.3,33.8,1.8,10],[-1,43.8,8,4],[-0.9,47.8,1.8,12],[-4,59.8,8,10]],
    movers: [], boosts: [],
    stars: [[0,14],[0,28],[2.5,32.9],[4.2,39],[0,53],[0,57]],
    checks: [[0,2.5],[0,22],[3,45.8]], finish: 64.8 },
  { id: 'busy', name: 'Busy Islands', em: '⛵', about: 'Moving islands and a long boat', top: '#7f8cff', top2: '#98a3ff', side: '#4b56c9', tint: '#e3e6ff',
    pieces: [[-3,0,6,10],[-3,16,6,6],[-3,32,6,6],[-1.5,47,3,8],[-5,61,10,10]],
    movers: [{ r: [-2,10,4,6], ax: 3, ay: 0, p: 7, ph: 0 }, { r: [-2,22,4,10], ax: 3.5, ay: 0, p: 7, ph: 2 },
      { r: [-2,39,4,7], ax: 0, ay: 2, p: 6, ph: 0 }, { r: [-2,55,4,6], ax: 4, ay: 0, p: 8, ph: 1 }],
    boosts: [],
    stars: [[0,13],[0,19],[0,29.5],[0,35],[0,44],[0,51],[0,58]],
    checks: [[0,2.5],[0,19],[0,35],[0,51]], finish: 66 },
  { id: 'adventure', name: 'Big Adventure', em: '🏔️', about: 'A bit of everything', top: '#ffb03b', top2: '#ffc263', side: '#c97d14', tint: '#fff0d6', pad: '#ff4f6d',
    pieces: [[-3,0,6,10],[-1.5,10,3,10],[-1.5,20,12,4],[7.5,24,3,10],[-4,34,14.5,5],[-4,45,4,6],[-2.8,51,2.4,10],[-6,61,12,5],[2,66,3,10],[-3,76,10,10]],
    movers: [{ r: [-4,39,4,6], ax: 3, ay: 0, p: 7, ph: 0 }],
    boosts: [[7.5,25,3,2.5]],
    stars: [[0,15],[5,22],[9,30],[3,36.5],[-2,42],[-1.6,56],[-2,63.5],[3.5,70]],
    checks: [[0,2.5],[9,22.5],[-2,36.5],[-2,48],[3.5,64]], finish: 81 },
];
const BALLS = ['#ff6b4a', '#ff5fa2', '#ffc93c', '#3fa7ff', '#8a5cff', '#2ec27e'];

/* ---------- tuning ---------- */
const R = 0.5; // ball radius
const ACC = 15; // how hard a full drag pushes
const MAX = 8; // top speed
const BOOST = 14; // speed-pad speed
const DRAG_FULL = 70; // px of drag for full push
const T = 1.4; // track thickness
const PITCH = 0.38, cP = Math.cos(PITCH), sP = Math.sin(PITCH);

export function rollGame(k) {
  const { app, say, onCleanup, soloShell, playHref } = k;

  return function roll(kid) {
    const KEY = `stickerBoard.roll.${kid.id}`;
    const load = () => {
      try {
        return JSON.parse(localStorage.getItem(KEY) || '{}');
      } catch {
        return {};
      }
    };
    const saved = load(); // { best: {trackIndex: seconds}, ball }
    saved.best = saved.best || {};
    const OLD_ORDER = ['sunny', 'zigzag', 'islands']; // best times were saved by position before there were more tracks
    for (const [i, id] of OLD_ORDER.entries()) if (saved.best[i] != null) { saved.best[id] ??= saved.best[i]; delete saved.best[i]; }
    const keep = () => {
      try {
        localStorage.setItem(KEY, JSON.stringify(saved));
      } catch {}
    };
    let ballColor = saved.ball || BALLS[0];

    app.innerHTML = soloShell(
      kid,
      '🟠 Roll Along',
      `<div class="roll">
        <canvas class="roll-canvas"></canvas>
        <div class="roll-hud hidden">
          <a class="roll-round" href="${playHref(kid)}" aria-label="Back to Play">‹</a>
          <div class="roll-pill" data-r="time">⏱ 0:00.0</div>
          <div class="roll-pill" data-r="stars">⭐ 0/0</div>
          <div class="roll-grow"></div>
          <button class="roll-round" data-r="restart" aria-label="Start this track again">↺</button>
          <button class="roll-round" data-r="menu" aria-label="Pick a track">☰</button>
        </div>
        <div class="roll-hint hidden">👆 Put your finger down and slide it the way you want to roll</div>
        <div class="roll-screen" data-r="menuScreen">
          <div class="roll-panel">
            <a class="roll-round roll-back" href="${playHref(kid)}" aria-label="Back to Play">‹</a>
            <h2>Roll Along</h2>
            <p class="roll-sub">Roll to the finish line without falling off!</p>
            <div class="roll-label">Pick your ball</div>
            <div class="roll-balls" data-r="balls"></div>
            <div class="roll-label">Pick a track</div>
            <div class="roll-tracks" data-r="tracks"></div>
          </div>
        </div>
        <div class="roll-screen hidden" data-r="winScreen">
          <div class="roll-panel">
            <h2>You made it! 🎉</h2>
            <div class="roll-result" data-r="winTime"></div>
            <div class="roll-starsline" data-r="winStars"></div>
            <div data-r="winBest"></div>
            <div class="roll-row">
              <button class="roll-big ghost" data-r="again">↺ Again</button>
              <button class="roll-big" data-r="next">Next track ➜</button>
              <button class="roll-big ghost" data-r="toMenu">Tracks</button>
            </div>
          </div>
        </div>
      </div>`
    );
    const root = app.querySelector('.roll');
    const $ = (n) => root.querySelector(`[data-r="${n}"]`);
    const hud = root.querySelector('.roll-hud'), hintEl = root.querySelector('.roll-hint');
    const show = (el, on) => el.classList.toggle('hidden', !on);

    /* ---------- sound ---------- */
    let ac = null;
    const audio = () => {
      try {
        ac = ac || new (window.AudioContext || window.webkitAudioContext)();
        ac.resume?.();
      } catch {}
    };
    function tone(f, d = 0.12, type = 'sine', v = 0.14, to = 0, at = 0) {
      if (!ac) return;
      try {
        const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f, t);
        if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
        g.gain.setValueAtTime(v, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + d);
        o.connect(g).connect(ac.destination);
        o.start(t);
        o.stop(t + d + 0.05);
      } catch {}
    }
    const sfx = {
      star: () => { tone(988, 0.09, 'triangle'); tone(1480, 0.14, 'triangle', 0.12, 0, 0.07); },
      fall: () => tone(520, 0.6, 'sine', 0.16, 120),
      check: () => { tone(660, 0.1, 'triangle'); tone(880, 0.16, 'triangle', 0.12, 0, 0.08); },
      boost: () => tone(300, 0.35, 'sawtooth', 0.05, 900),
      win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, 'triangle', 0.14, 0, i * 0.12)),
      pop: () => tone(400, 0.12, 'sine', 0.1, 800),
    };
    onCleanup(() => { try { ac?.close(); } catch {} });

    /* ---------- canvas & camera ---------- */
    const cv = root.querySelector('canvas'), ctx = cv.getContext('2d');
    let W = 0, H = 0, F = 0, CY = 0;
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = root.clientWidth || innerWidth;
      H = root.clientHeight || innerHeight;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      F = Math.min(H * 0.95, W * 1.25);
      CY = H * 0.4;
    }
    addEventListener('resize', resize);
    onCleanup(() => removeEventListener('resize', resize));
    resize();

    const cam = { x: 0, y: -7.5, z: 5 };
    function toCam(x, y, z) {
      const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
      return [dx, dy * sP + dz * cP, dy * cP - dz * sP];
    }
    const scr = (p) => [W / 2 + (p[0] * F) / p[2], CY - (p[1] * F) / p[2]];
    function clipNear(pts) {
      const N = 0.3, out = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length], ai = a[2] >= N, bi = b[2] >= N;
        if (ai) out.push(a);
        if (ai !== bi) {
          const t = (N - a[2]) / (b[2] - a[2]);
          out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, N]);
        }
      }
      return out;
    }
    function poly(pts, fill) {
      const c = clipNear(pts.map((p) => toCam(p[0], p[1], p[2])));
      if (c.length < 3) return;
      ctx.beginPath();
      c.forEach((p, i) => {
        const s = scr(p);
        i ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]);
      });
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    const flat = (x0, y0, x1, y1, z = 0) => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
    function shade(hex, a) {
      const n = parseInt(hex.slice(1), 16);
      const f = (v) => Math.round(v * a).toString(16).padStart(2, '0');
      return '#' + f(n >> 16) + f((n >> 8) & 255) + f(n & 255);
    }

    /* ---------- game state ---------- */
    let trk = TRACKS[0], ti = 0, state = 'menu', clock = 0, started = false, runTime = 0;
    let pieces = [], got = [], checkAt = 0, checkHit = [], boostT = 0, hintShown = false;
    const ball = { x: 0, y: 0, z: R, vx: 0, vy: 0, vz: 0, falling: false, fallT: 0, pop: 1 };
    let spots = [];
    const input = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
    let confetti = [];

    function setTrack(i) {
      ti = i;
      trk = TRACKS[i];
      pieces = trk.pieces
        .map((r) => ({ r, cx: r[0], cy: r[1], dx: 0, dy: 0 }))
        .concat(trk.movers.map((m) => ({ r: m.r, m, cx: m.r[0], cy: m.r[1], dx: 0, dy: 0 })));
      got = trk.stars.map(() => false);
      checkHit = trk.checks.map((_, j) => j === 0);
      checkAt = 0;
    }
    function startTrack(i) {
      setTrack(i);
      clock = 0; started = false; runTime = 0; boostT = 0; confetti = [];
      spawn(true);
      cam.x = ball.x;
      cam.y = ball.y - 7.5;
      state = 'play';
      show($('menuScreen'), false);
      show($('winScreen'), false);
      show(hud, true);
      show(hintEl, true);
      hintEl.style.opacity = 1;
      hintShown = true;
      input.id = null;
      input.x = input.y = 0;
      updateHud();
      if (i === 0 && !saved.best.sunny) say('Put your finger down and slide it the way you want to roll!');
      else say(trk.name);
    }
    function spawn(fresh) {
      const c = trk.checks[checkAt];
      Object.assign(ball, { x: c[0], y: c[1], z: R, vx: 0, vy: 0, vz: 0, falling: false, fallT: 0, pop: fresh ? 1 : 0 });
      spots = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    }
    function moverPos(m, t) {
      const s = Math.sin((2 * Math.PI * t) / m.p + m.ph);
      return [m.r[0] + m.ax * s, m.r[1] + m.ay * s];
    }
    function supportAt(x, y) {
      const e = 0.05;
      for (const p of pieces) {
        if (x >= p.cx - e && x <= p.cx + p.r[2] + e && y >= p.cy - e && y <= p.cy + p.r[3] + e) return p;
      }
      return null;
    }
    function rotateSpots(dx, dy) {
      const d = Math.hypot(dx, dy);
      if (d < 1e-6) return;
      const ax = [-dy / d, dx / d, 0], a = d / R, c = Math.cos(a), s = Math.sin(a);
      spots = spots.map((v) => {
        const kv = ax[0] * v[0] + ax[1] * v[1];
        const cr = [ax[1] * v[2], -ax[0] * v[2], ax[0] * v[1] - ax[1] * v[0]];
        const r = [0, 1, 2].map((i) => v[i] * c + cr[i] * s + ax[i] * kv * (1 - c));
        const n = Math.hypot(r[0], r[1], r[2]);
        return r.map((q) => q / n);
      });
    }

    function update(dt) {
      clock += dt;
      for (const p of pieces) {
        if (!p.m) continue;
        const [nx, ny] = moverPos(p.m, clock);
        p.dx = nx - p.cx; p.dy = ny - p.cy; p.cx = nx; p.cy = ny;
      }
      if (state !== 'play' && state !== 'won') return;
      if (started && state === 'play') runTime += dt;
      ball.pop = Math.min(1, ball.pop + dt * 4);

      if (ball.falling) {
        ball.vz -= 28 * dt;
        ball.z += ball.vz * dt; ball.x += ball.vx * dt; ball.y += ball.vy * dt;
        ball.vx *= 0.985; ball.vy *= 0.985;
        ball.fallT += dt;
        if (ball.fallT > 1.0) { spawn(false); sfx.pop(); }
        return;
      }

      const under = supportAt(ball.x, ball.y);
      if (under && under.m) { ball.x += under.dx; ball.y += under.dy; }

      const ix = state === 'play' ? input.x : 0, iy = state === 'play' ? input.y : 0;
      const pushing = ix || iy;
      if (pushing) started = true;
      if (pushing && hintShown) { hintShown = false; hintEl.style.opacity = 0; }
      ball.vx += ix * ACC * dt;
      ball.vy += iy * ACC * dt;
      const kd = pushing ? 0.9 : 4.0; // let go and the ball settles within about two lengths
      ball.vx -= ball.vx * kd * dt;
      ball.vy -= ball.vy * kd * dt;
      if (pushing) {
        // grip: sideways sliding fades fast, so the ball turns the way the finger points
        const m = Math.hypot(ix, iy), ux = ix / m, uy = iy / m, along = ball.vx * ux + ball.vy * uy;
        const g = Math.min(1, 3.5 * dt);
        ball.vx -= (ball.vx - along * ux) * g;
        ball.vy -= (ball.vy - along * uy) * g;
      }
      for (const b of trk.boosts) {
        if (ball.x >= b[0] && ball.x <= b[0] + b[2] && ball.y >= b[1] && ball.y <= b[1] + b[3]) {
          if (boostT <= 0) sfx.boost();
          boostT = 0.8;
          ball.vy = Math.max(ball.vy, BOOST);
        }
      }
      boostT -= dt;
      const top = boostT > 0 ? BOOST : MAX, sp = Math.hypot(ball.vx, ball.vy);
      if (sp > top) {
        const f = 1 - Math.min(1, (boostT > 0 ? 1 : 3) * dt) * (1 - top / sp);
        ball.vx *= f; ball.vy *= f;
      }
      const mx = ball.vx * dt, my = ball.vy * dt;
      ball.x += mx; ball.y += my;
      rotateSpots(mx, my);

      if (!supportAt(ball.x, ball.y)) {
        ball.falling = true; ball.vz = 0; ball.fallT = 0;
        sfx.fall();
        return;
      }
      trk.stars.forEach((s, i) => {
        if (!got[i] && Math.hypot(s[0] - ball.x, s[1] - ball.y) < 1.0) { got[i] = true; sfx.star(); updateHud(); }
      });
      trk.checks.forEach((c, i) => {
        if (i > checkAt && Math.hypot(c[0] - ball.x, c[1] - ball.y) < 2.2) { checkAt = i; checkHit[i] = true; sfx.check(); }
      });
      if (state === 'play' && ball.y >= trk.finish) win();
    }

    /* ---------- drawing ---------- */
    function drawSky() {
      const hz = CY - Math.tan(PITCH) * F;
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#5fb8ff');
      g.addColorStop(Math.max(0.01, Math.min(0.9, hz / H)), '#cdeeff');
      g.addColorStop(1, '#8ec9f2');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#ffffffcc';
      for (let i = 0; i < 6; i++) {
        const cx = (((i * 260 + clock * 8 - cam.x * 3) % (W + 300)) + W + 300) % (W + 300) - 150;
        const cy = hz - 24 - (i % 3) * 22, s = 0.8 + (i % 2) * 0.4;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 46 * s, 16 * s, 0, 0, 7);
        ctx.ellipse(cx + 30 * s, cy - 8 * s, 30 * s, 16 * s, 0, 0, 7);
        ctx.ellipse(cx - 28 * s, cy - 4 * s, 26 * s, 13 * s, 0, 0, 7);
        ctx.fill();
      }
      ctx.fillStyle = '#ffffff55';
      const span = H - hz + 120;
      for (let i = 0; i < 8; i++) {
        const cx = (((i * 190 - cam.x * 6 + clock * 5) % (W + 260)) + W + 260) % (W + 260) - 130;
        const cy = (((i * 137 - cam.y * 14) % span) + span) % span + hz + 10;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 70, 18, 0, 0, 7);
        ctx.fill();
      }
    }
    function drawBall() {
      const c = toCam(ball.x, ball.y, ball.z);
      if (c[2] < 0.5) return;
      const [sx, sy] = scr(c), rp = ((R * F) / c[2]) * (0.2 + 0.8 * ball.pop);
      if (!ball.falling) {
        const [gx, gy] = scr(toCam(ball.x, ball.y, 0.01));
        ctx.fillStyle = '#00000038';
        ctx.beginPath();
        ctx.ellipse(gx, gy, rp * 0.95, rp * 0.35, 0, 0, 7);
        ctx.fill();
      }
      ctx.globalAlpha = ball.falling ? Math.max(0, 1 - ball.fallT) : 1;
      const gr = ctx.createRadialGradient(sx - rp * 0.35, sy - rp * 0.4, rp * 0.1, sx, sy, rp);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(0.18, ballColor);
      gr.addColorStop(1, shade(ballColor, 0.55));
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(sx, sy, rp, 0, 7);
      ctx.fill();
      const tc = [cam.x - ball.x, cam.y - ball.y, cam.z - ball.z], tl = Math.hypot(...tc);
      for (const v of spots) {
        const f = (v[0] * tc[0] + v[1] * tc[1] + v[2] * tc[2]) / tl;
        if (f <= 0.05) continue;
        const [px, py] = scr(toCam(ball.x + v[0] * R * 0.92, ball.y + v[1] * R * 0.92, ball.z + v[2] * R * 0.92));
        ctx.fillStyle = `rgba(255,255,255,${0.35 + 0.6 * f})`;
        ctx.beginPath();
        ctx.arc(px, py, rp * 0.24 * Math.sqrt(f), 0, 7);
        ctx.fill();
      }
      ctx.fillStyle = '#ffffff88';
      ctx.beginPath();
      ctx.ellipse(sx - rp * 0.38, sy - rp * 0.45, rp * 0.22, rp * 0.13, -0.6, 0, 7);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    function drawStar(x, y, i) {
      const c = toCam(x, y, 0.75 + Math.sin(clock * 3 + i) * 0.12);
      if (c[2] < 0.6) return;
      const [sx, sy] = scr(c), r = (0.42 * F) / c[2], turn = Math.cos(clock * 2.5 + i);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(Math.max(0.25, Math.abs(turn)), 1);
      ctx.beginPath();
      for (let j = 0; j < 10; j++) {
        const a = -Math.PI / 2 + (j * Math.PI) / 5, rr = j % 2 ? r * 0.45 : r;
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fillStyle = '#ffd23f';
      ctx.fill();
      ctx.lineWidth = Math.max(1, r * 0.12);
      ctx.strokeStyle = '#e09a00';
      ctx.stroke();
      ctx.restore();
    }
    function disc(x, y, rad, fill) {
      const pts = [];
      for (let j = 0; j < 16; j++) {
        const a = (j / 16) * Math.PI * 2;
        pts.push([x + Math.cos(a) * rad, y + Math.sin(a) * rad, 0.01]);
      }
      poly(pts, fill);
    }
    function draw() {
      drawSky();
      const near = cam.y + 0.3, far = cam.y + 90;
      const vis = pieces.filter((p) => p.cy + p.r[3] > near - 2 && p.cy < far).sort((a, b) => b.cy - a.cy);
      if (ball.falling) drawBall();
      for (const p of vis) {
        const x0 = p.cx, y0 = p.cy, x1 = x0 + p.r[2], y1 = y0 + p.r[3];
        const side = p.m ? '#c9a24a' : trk.side, dark = p.m ? '#a47f2e' : shade(trk.side, 0.8);
        if (cam.x < x0) poly([[x0, y0, 0], [x0, y1, 0], [x0, y1, -T], [x0, y0, -T]], dark);
        if (cam.x > x1) poly([[x1, y0, 0], [x1, y1, 0], [x1, y1, -T], [x1, y0, -T]], dark);
        if (cam.y < y0) poly([[x0, y0, 0], [x1, y0, 0], [x1, y0, -T], [x0, y0, -T]], side);
      }
      for (const p of vis) {
        const x0 = p.cx, y0 = p.cy, x1 = x0 + p.r[2], y1 = y0 + p.r[3];
        if (p.m) {
          poly(flat(x0, y0, x1, y1), '#ffd66b');
          poly(flat(x0 + 0.25, y0 + 0.25, x1 - 0.25, y1 - 0.25), '#ffe08f');
          continue;
        }
        const step = 2;
        for (let yy = Math.floor(Math.max(y0, near - 1) / step) * step; yy < Math.min(y1, far); yy += step) {
          const a = Math.max(yy, y0), b = Math.min(yy + step, y1);
          if (b > a) poly(flat(x0, a, x1, b), Math.floor(yy / step) % 2 ? trk.top : trk.top2);
        }
        poly(flat(x0, y0, x0 + 0.12, y1, 0.005), '#ffffff66');
        poly(flat(x1 - 0.12, y0, x1, y1, 0.005), '#ffffff66');
      }
      for (const b of trk.boosts) {
        poly(flat(b[0], b[1], b[0] + b[2], b[1] + b[3], 0.01), trk.pad || '#ff8a3d');
        const cx = b[0] + b[2] / 2;
        for (let j = 0; j < 3; j++) {
          const y = b[1] + 0.3 + j * 0.9 + ((clock * 2) % 0.9);
          if (y + 0.6 > b[1] + b[3]) continue;
          poly([[cx - 0.9, y, 0.02], [cx, y + 0.6, 0.02], [cx + 0.9, y, 0.02], [cx + 0.9, y + 0.25, 0.02], [cx, y + 0.85, 0.02], [cx - 0.9, y + 0.25, 0.02]], '#fff3c4');
        }
      }
      trk.checks.forEach((c, i) => {
        if (!i) return;
        disc(c[0], c[1], 1.0, checkHit[i] ? '#ffffffcc' : '#ffffff55');
        disc(c[0], c[1], 0.55, checkHit[i] ? '#2ec27e' : '#ffffff88');
      });
      const fp = supportAt(0, trk.finish + 0.5) || pieces[trk.pieces.length - 1];
      const fx0 = fp.cx, fx1 = fp.cx + fp.r[2], sz = 0.5;
      for (let r = 0; r < 2; r++)
        for (let x = fx0, j = 0; x < fx1 - 0.01; x += sz, j++)
          poly(flat(x, trk.finish + r * sz, Math.min(x + sz, fx1), trk.finish + (r + 1) * sz, 0.01), (j + r) % 2 ? '#222' : '#fff');
      const things = trk.stars.map((s, i) => ({ y: s[1], i })).filter((t) => !got[t.i]);
      if (!ball.falling) things.push({ y: ball.y, ball: true });
      things.sort((a, b) => b.y - a.y);
      for (const t of things) t.ball ? drawBall() : drawStar(trk.stars[t.i][0], trk.stars[t.i][1], t.i);
      if (input.id !== null && state === 'play') {
        ctx.fillStyle = '#ffffff40';
        ctx.strokeStyle = '#ffffffaa';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(input.ox, input.oy, DRAG_FULL, 0, 7);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffffdd';
        ctx.beginPath();
        ctx.arc(input.ox + input.x * DRAG_FULL, input.oy - input.y * DRAG_FULL, 26, 0, 7);
        ctx.fill();
      }
      for (const c of confetti) {
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.a);
        ctx.fillStyle = c.col;
        ctx.fillRect(-5, -3, 10, 6);
        ctx.restore();
      }
    }
    function follow(dt) {
      const tx = ball.falling ? cam.x : ball.x, ty = (ball.falling ? cam.y + 7.5 : ball.y) - 7.5;
      const f = 1 - Math.exp(-dt * 4);
      cam.x += (tx - cam.x) * f;
      cam.y += (ty - cam.y) * f;
    }

    /* ---------- input: press anywhere and drag ---------- */
    const local = (e) => {
      const b = cv.getBoundingClientRect();
      return [e.clientX - b.left, e.clientY - b.top];
    };
    cv.addEventListener('pointerdown', (e) => {
      if (state !== 'play' || input.id !== null) return;
      audio();
      input.id = e.pointerId;
      [input.ox, input.oy] = local(e);
      input.x = input.y = 0;
      try { cv.setPointerCapture(e.pointerId); } catch {}
    });
    cv.addEventListener('pointermove', (e) => {
      if (e.pointerId !== input.id) return;
      const [px, py] = local(e);
      let dx = (px - input.ox) / DRAG_FULL, dy = -(py - input.oy) / DRAG_FULL;
      const m = Math.hypot(dx, dy);
      if (m > 1) { dx /= m; dy /= m; }
      if (m < 0.08) dx = dy = 0;
      input.x = dx;
      input.y = dy;
    });
    const lift = (e) => {
      if (e.pointerId === input.id) { input.id = null; input.x = input.y = 0; }
    };
    cv.addEventListener('pointerup', lift);
    cv.addEventListener('pointercancel', lift);
    // arrow keys, for a computer
    const keys = new Set();
    const kd = (e) => { if (e.key.startsWith('Arrow') && state === 'play') { keys.add(e.key); e.preventDefault(); audio(); } };
    const ku = (e) => { keys.delete(e.key); if (!keys.size && input.id === null) input.x = input.y = 0; };
    addEventListener('keydown', kd);
    addEventListener('keyup', ku);
    onCleanup(() => { removeEventListener('keydown', kd); removeEventListener('keyup', ku); });
    function keyInput() {
      if (!keys.size || input.id !== null) return;
      input.x = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
      input.y = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
    }

    /* ---------- screens ---------- */
    const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
    function updateHud() {
      $('time').textContent = '⏱ ' + fmt(runTime);
      $('stars').textContent = `⭐ ${got.filter(Boolean).length}/${got.length}`;
    }
    function renderMenu() {
      $('balls').innerHTML = BALLS.map((c) => `<button style="background:${c}" aria-label="Ball colour" aria-pressed="${c === ballColor}" data-c="${c}"></button>`).join('');
      $('tracks').innerHTML = TRACKS.map(
        (t, i) => `<button class="roll-track" data-t="${i}">
          <span class="roll-em" style="background:${t.tint}">${t.em}</span>
          <span><b>${t.name}</b><small>${t.about}</small></span>
          <span class="roll-best">${saved.best[t.id] ? '🏆 ' + fmt(saved.best[t.id]) : ''}</span></button>`
      ).join('');
    }
    $('balls').addEventListener('click', (e) => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      audio();
      ballColor = saved.ball = b.dataset.c;
      keep();
      sfx.pop();
      renderMenu();
    });
    $('tracks').addEventListener('click', (e) => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      audio();
      startTrack(+b.dataset.t);
    });
    function toMenu() {
      state = 'menu';
      show(hud, false); show(hintEl, false); show($('winScreen'), false);
      renderMenu();
      show($('menuScreen'), true);
    }
    $('menu').onclick = toMenu;
    $('toMenu').onclick = toMenu;
    $('restart').onclick = () => { audio(); startTrack(ti); };
    $('again').onclick = () => { audio(); startTrack(ti); };
    $('next').onclick = () => { audio(); startTrack((ti + 1) % TRACKS.length); };

    function win() {
      state = 'won';
      input.id = null;
      input.x = input.y = 0;
      const n = got.filter(Boolean).length;
      const isBest = !saved.best[trk.id] || runTime < saved.best[trk.id];
      if (isBest) { saved.best[trk.id] = Math.round(runTime * 10) / 10; keep(); }
      sfx.win();
      const cols = ['#ff6b4a', '#ffd23f', '#3fa7ff', '#2ec27e', '#ff5fa2', '#8a5cff'];
      for (let i = 0; i < 120; i++)
        confetti.push({ x: Math.random() * W, y: -20 - Math.random() * H * 0.5, vx: (Math.random() - 0.5) * 80, vy: 120 + Math.random() * 160, a: Math.random() * 6, va: (Math.random() - 0.5) * 8, col: cols[i % 6] });
      $('winTime').textContent = '⏱ ' + fmt(runTime);
      $('winStars').textContent = `⭐ ${n} of ${got.length} stars`;
      $('winBest').innerHTML = isBest ? '<span class="roll-newbest">🏆 New best time!</span>' : `<span class="roll-sub">Best: ${fmt(saved.best[trk.id])}</span>`;
      $('next').textContent = ti === TRACKS.length - 1 ? 'First track ➜' : 'Next track ➜';
      say(isBest ? 'You made it! New best time!' : 'You made it!');
      setTimeout(() => { if (state === 'won' && root.isConnected) { show(hud, false); show($('winScreen'), true); } }, 1100);
    }

    /* ---------- loop ---------- */
    let last = performance.now(), raf = 0;
    function frame(now) {
      if (!root.isConnected) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      keyInput();
      for (let i = 0; i < 3; i++) update(dt / 3);
      if (state === 'play' || state === 'won') follow(dt);
      confetti = confetti.filter((c) => {
        c.x += c.vx * dt; c.y += c.vy * dt; c.a += c.va * dt;
        return c.y < H + 30;
      });
      if (state === 'play') updateHud();
      draw();
      raf = requestAnimationFrame(frame);
    }
    const vis = () => { last = performance.now(); };
    document.addEventListener('visibilitychange', vis);
    onCleanup(() => { cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', vis); });

    setTrack(0);
    spawn(true);
    renderMenu();
    raf = requestAnimationFrame(frame);
  };
}
