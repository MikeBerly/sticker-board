/*
 * roll.js — Roll Along (Play menu): press anywhere and slide a finger to roll a ball along a track in the sky
 * without rolling off. Two worlds of tracks with stars, checkpoints, speed pads, moving islands, ice, mud,
 * moving belts, crumbling tiles, keys that build bridges, and diagonal and curved paths.
 * Each kid's best times, medals, ghost runs and ball choice are saved on this iPad.
 *
 * The rules of the game (buildTrack / newRun / stepRun) are separate from the drawing, so the same code
 * can be run without a screen to check that every track can be finished.
 */

/* ---------- track pieces ---------- */
// A piece is a flat polygon in the sky: { pts: [[x, y], ...], kind?, push?, gate? }. +y is forward.
const rect = (x, y, w, h, o = {}) => ({ pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], ...o });
function strip(a, b, w, o = {}) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), nx = (-dy / L) * (w / 2), ny = (dx / L) * (w / 2);
  return { pts: [[a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]], ...o };
}
function disc(x, y, r, o = {}) {
  const pts = [];
  for (let i = 0; i < 12; i++) pts.push([x + r * Math.cos((i / 12) * Math.PI * 2), y + r * Math.sin((i / 12) * Math.PI * 2)]);
  return { pts, ...o };
}
/** A straight-sided path through points, with round joints where it bends. */
function path(points, w, o = {}) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) out.push(strip(points[i], points[i + 1], w, o));
  for (let i = 1; i < points.length - 1; i++) out.push(disc(points[i][0], points[i][1], w / 2, o));
  return out;
}
/** A curved road: centre (cx, cy), radius r to the middle of the road, width w, from angle a0 to a1. */
function arc(cx, cy, r, w, a0, a1, o = {}) {
  const n = Math.max(3, Math.ceil((Math.abs(a1 - a0) * r) / 1.1)), out = [], ri = r - w / 2, ro = r + w / 2;
  for (let i = 0; i < n; i++) {
    const s = a0 + ((a1 - a0) * i) / n, e = a0 + ((a1 - a0) * (i + 1)) / n + (a1 > a0 ? 0.004 : -0.004);
    const P = (rr, a) => [cx + rr * Math.cos(a), cy + rr * Math.sin(a)];
    out.push({ pts: [P(ri, s), P(ro, s), P(ro, e), P(ri, e)], ...o });
  }
  return out;
}
/** A patch of crumbling tiles. */
function crumble(x, y, w, h, tw, th) {
  const out = [];
  for (let j = 0; j < Math.round(h / th); j++) for (let i = 0; i < Math.round(w / tw); i++) out.push(rect(x + i * tw, y + j * th, tw, th, { kind: 'crumble' }));
  return out;
}
const mid = (cx, cy, r, a) => [+(cx + r * Math.cos(a)).toFixed(2), +(cy + r * Math.sin(a)).toFixed(2)];
const PI = Math.PI;
/**
 * A road that follows turns: start at (x, y) heading h (PI/2 is forward), width w.
 * ops: ['s', length, opts?] straight, ['l' | 'r', radius, degrees, opts?] bend left or right.
 * Returns the pieces, plus the middle of each part (handy for stars) and where it ends.
 */
function road(x, y, h, w, ops) {
  const pieces = [], marks = [], line = [[x, y]];
  for (const op of ops) {
    if (op[0] === 's') {
      const nx = x + Math.cos(h) * op[1], ny = y + Math.sin(h) * op[1];
      pieces.push(strip([x, y], [nx, ny], w, op[2] || {}));
      marks.push([+((x + nx) / 2).toFixed(2), +((y + ny) / 2).toFixed(2)]);
      x = nx; y = ny;
      line.push([x, y]);
    } else {
      const dir = op[0] === 'l' ? 1 : -1, r = op[1], ang = (op[2] * PI) / 180;
      const cx = x + Math.cos(h + (dir * PI) / 2) * r, cy = y + Math.sin(h + (dir * PI) / 2) * r;
      const a0 = Math.atan2(y - cy, x - cx), a1 = a0 + dir * ang;
      const o = op[3] || {};
      pieces.push(...arc(cx, cy, r, o.w || w, a0, a1, o));
      marks.push(mid(cx, cy, r, (a0 + a1) / 2));
      for (let i = 1; i <= 8; i++) line.push([cx + r * Math.cos(a0 + ((a1 - a0) * i) / 8), cy + r * Math.sin(a0 + ((a1 - a0) * i) / 8)]);
      x = cx + r * Math.cos(a1); y = cy + r * Math.sin(a1); h += dir * ang;
    }
  }
  return { pieces, marks, line, end: [+x.toFixed(2), +y.toFixed(2)] };
}
const CURVY = road(0, 8, PI / 2, 3.6, [['s', 4], ['r', 6, 90], ['l', 6, 90], ['s', 6], ['l', 6, 90], ['r', 6, 90], ['s', 6]]);
const SNAKE = road(0, 8, PI / 2, 3.4, [['s', 3], ['r', 5, 90], ['l', 4, 180], ['s', 4], ['r', 4, 180], ['s', 4, { kind: 'ice' }], ['l', 4, 180], ['s', 4, { kind: 'ice' }], ['r', 4, 90], ['s', 4]]);

/* ---------- tracks ---------- */
// World 1 pieces are [x, y, width, length]. medals: [gold, silver] seconds (bronze = finishing).
export const TRACKS = [
  { id: 'sunny', world: 1, name: 'Sunny Path', em: '🌼', about: 'Wide and easy', top: '#7fd85a', top2: '#93e46d', side: '#4e9e37', tint: '#e6f8d9', medals: [14, 20],
    pieces: [[-3,0,6,12],[-2.5,12,5,18],[-2.5,30,13,6],[4.5,36,6,20],[-6,56,16.5,6],[-6,62,6,18],[-8,80,10,11]],
    stars: [[0,8],[0,22],[4,33],[7.5,44],[7.5,52],[2,59],[-3,68],[-3,76]],
    checks: [[0,2.5],[7.5,38],[-3,64]], finish: 85 },
  { id: 'garden', world: 1, name: 'Garden Wiggle', em: '🌷', about: 'Lots of easy turns', top: '#ff9ec4', top2: '#ffb3d1', side: '#d46b98', tint: '#ffe4ef', medals: [15, 22],
    pieces: [[-3,0,6,10],[-2,10,4,10],[-2,20,12,4],[6,24,4,12],[-8,36,18,4],[-8,40,4,12],[-8,52,14,4],[2,56,4,12],[-4,68,12,10]],
    stars: [[0,15],[4,22],[8,30],[1,38],[-6,46],[-1,54],[4,61],[4,65]],
    checks: [[0,2.5],[8,26],[-6,42],[4,58]], finish: 73 },
  { id: 'zigzag', world: 1, name: 'Zigzag Bridges', em: '🌉', about: 'Skinny bridges and a speed pad', top: '#5ab8f5', top2: '#73c6fa', side: '#2f7fb8', tint: '#dcefff', medals: [12, 18],
    pieces: [[-3,0,6,10],[-1.25,10,2.5,12],[-4,22,8,6],[1.5,28,2.5,10],[-2,38,8,5],[-1.5,43,2.5,10],[-6,53,8,5],[-5,58,3,16],[-8,74,10,11]],
    boosts: [[-5,61,3,3]],
    stars: [[0,15],[2.75,33],[2,40.5],[-0.25,48],[-3.5,67],[-3.5,71]],
    checks: [[0,2.5],[0,25],[4.5,40.5],[-2,55.5]], finish: 79 },
  { id: 'speedy', world: 1, name: 'Speedy Slide', em: '🚀', about: 'Three speed pads. Zoom!', top: '#4fd1c5', top2: '#6ee0d5', side: '#2a9d93', tint: '#d9f7f4', medals: [13, 19],
    pieces: [[-3,0,6,10],[-2,10,4,30],[-2,40,10,6],[4,46,4,20],[-6,66,14,6],[-6,72,4,14],[-9,86,10,10]],
    boosts: [[-2,14,4,3],[4,50,4,3],[-6,74,4,3]],
    stars: [[0,8],[0,26],[0,34],[3,43],[6,58],[1,69],[-4,80],[-4,84]],
    checks: [[0,2.5],[6,48],[-4,70]], finish: 91 },
  { id: 'islands', world: 1, name: 'Moving Islands', em: '🏝️', about: 'Wait for the islands to line up', top: '#b48cf2', top2: '#c4a2f7', side: '#7a55bd', tint: '#efe5ff', medals: [20, 30],
    pieces: [[-3,0,6,10],[-1.5,10,3,10],[-3,26,6,6],[-1.2,32,2.4,10],[-4,42,8,5],[-1.5,53,3,8],[-5,69,10,11]],
    movers: [{ r: [-2,20,4,6], ax: 3.5, ay: 0, p: 7, ph: 0 }, { r: [-2,47,4,6], ax: 4, ay: 0, p: 8, ph: 1.5 }, { r: [-2,62,4,6], ax: 0, ay: 2.5, p: 6, ph: -1.2 }],
    stars: [[0,15],[0,30],[0,37],[2.5,44.5],[0,59],[0,66]],
    checks: [[0,2.5],[0,28],[0,44.5],[0,56]], finish: 74 },
  { id: 'tightrope', world: 1, name: 'Tightrope', em: '🎪', about: 'Super skinny. Go slow!', top: '#ff6b6b', top2: '#ff8787', side: '#c44545', tint: '#ffe3e3', medals: [14, 22],
    pieces: [[-3,0,6,8],[-0.9,8,1.8,12],[-3,20,6,4],[-0.9,24,1.8,8],[-0.9,32,6,1.8],[3.3,33.8,1.8,10],[-1,43.8,8,4],[-0.9,47.8,1.8,12],[-4,59.8,8,10]],
    stars: [[0,14],[0,28],[2.5,32.9],[4.2,39],[0,53],[0,57]],
    checks: [[0,2.5],[0,22],[3,45.8]], finish: 64.8 },
  { id: 'busy', world: 1, name: 'Busy Islands', em: '⛵', about: 'Moving islands and a long boat', top: '#7f8cff', top2: '#98a3ff', side: '#4b56c9', tint: '#e3e6ff', medals: [22, 32],
    pieces: [[-3,0,6,10],[-3,16,6,6],[-3,32,6,6],[-1.5,47,3,8],[-5,61,10,10]],
    movers: [{ r: [-2,10,4,6], ax: 3, ay: 0, p: 7, ph: 0 }, { r: [-2,22,4,10], ax: 3.5, ay: 0, p: 7, ph: 2 },
      { r: [-2,39,4,7], ax: 0, ay: 2, p: 6, ph: 0 }, { r: [-2,55,4,6], ax: 4, ay: 0, p: 8, ph: 1 }],
    stars: [[0,13],[0,19],[0,29.5],[0,35],[0,44],[0,51],[0,58]],
    checks: [[0,2.5],[0,19],[0,35],[0,51]], finish: 66 },
  { id: 'adventure', world: 1, name: 'Big Adventure', em: '🏔️', about: 'A bit of everything', top: '#ffb03b', top2: '#ffc263', side: '#c97d14', tint: '#fff0d6', pad: '#ff4f6d', medals: [20, 30],
    pieces: [[-3,0,6,10],[-1.5,10,3,10],[-1.5,20,12,4],[7.5,24,3,10],[-4,34,14.5,5],[-4,45,4,6],[-2.8,51,2.4,10],[-6,61,12,5],[2,66,3,10],[-3,76,10,10]],
    movers: [{ r: [-4,39,4,6], ax: 3, ay: 0, p: 7, ph: 0 }],
    boosts: [[7.5,25,3,2.5]],
    stars: [[0,15],[5,22],[9,30],[3,36.5],[-2,42],[-1.6,56],[-2,63.5],[3.5,70]],
    checks: [[0,2.5],[9,22.5],[-2,36.5],[-2,48],[3.5,64]], finish: 81 },

  /* ---------- World 2 ---------- */
  { id: 'crumble', world: 2, name: 'Crumble Path', em: '🍪', about: 'Tiles fall after you roll on them', tip: 'The tiles fall after you roll on them. Keep moving!',
    top: '#ffd166', top2: '#ffdb85', side: '#c99a2e', tint: '#fff3d1', medals: [9, 13],
    pieces: [rect(-3,0,6,8), ...crumble(-2,8,4,16,2,2), rect(-3,24,6,5), ...crumble(-1.5,29,3,12,1.5,2), rect(-1.5,41,9,4), ...crumble(3.5,45,4,12,2,2), rect(1.5,57,8,10)],
    stars: [[0,12],[0,20],[0,35],[5.5,43],[5.5,50],[5.5,54]],
    checks: [[0,2.5],[0,26.5],[2,43]], finish: 62 },
  { id: 'ice', world: 2, name: 'Ice Rink', em: '⛸️', about: 'Slippery! Steer early', tip: 'Ice is slippery. Steer early and gently!',
    top: '#9fd8ff', top2: '#b5e2ff', side: '#5aa6d6', tint: '#e2f4ff', medals: [12, 18],
    pieces: [rect(-3,0,6,8), rect(-4,8,8,14,{kind:'ice'}), rect(-2,22,4,4), rect(-2,26,4,12,{kind:'ice'}), rect(-2,38,4,6), rect(2,38,4,6,{kind:'ice'}), rect(6,38,4,9),
      disc(8,47,2), strip([8,47],[2,60],4,{kind:'ice'}), rect(-3,58,10,10)],
    stars: [[0,14],[0,24],[0,32],[5,41],[8,45.5],[5,53.5]],
    checks: [[0,2.5],[0,24],[8,45]], finish: 64 },
  { id: 'mud', world: 2, name: 'Mud and Ice', em: '🐷', about: 'Sticky mud, then slippery ice', tip: 'Mud is slow and ice is slippery!',
    top: '#a3d977', top2: '#b4e28c', side: '#6c9e45', tint: '#eaf7dc', medals: [12, 17],
    pieces: [rect(-3,0,6,8), rect(-3,8,6,10,{kind:'mud'}), rect(-3,18,6,3), rect(-1.5,21,3,10,{kind:'ice'}), rect(-4,31,8,4),
      ...path([[0,35],[-6,45]],3,{kind:'mud'}), disc(-6,45,1.8), strip([-6,45],[0,55],3,{kind:'ice'}), rect(-4,55,8,10)],
    stars: [[0,13],[0,26],[-3,40],[-6,45],[-3,50]],
    checks: [[0,2.5],[0,19.5],[0,33]], finish: 60 },
  { id: 'belts', world: 2, name: 'Belt Factory', em: '🏭', about: 'Moving belts push you around', tip: 'The belts push you. Roll against them!',
    top: '#c3c8d6', top2: '#d2d6e1', side: '#868da3', tint: '#eceef4', medals: [8, 12],
    pieces: [rect(-3,0,6,8), rect(-3,8,6,10,{kind:'conv',push:[2.4,0]}), rect(-3,18,6,3), rect(-3,21,6,8,{kind:'conv',push:[-2.4,0]}), rect(-3,29,6,4),
      rect(-1.5,33,3,10,{kind:'conv',push:[0,-2.5]}), rect(-3,43,6,4), rect(-1.5,47,3,10,{kind:'conv',push:[0,4]}), rect(-4,57,8,10)],
    stars: [[0,13],[0,25],[0,38],[0,52]],
    checks: [[0,2.5],[0,19.5],[0,31],[0,45]], finish: 62 },
  { id: 'keys', world: 2, name: 'Key Quest', em: '🔑', about: 'Find keys to build the bridges', tip: 'Grab the key to build the bridge!',
    top: '#f4a261', top2: '#f6b27b', side: '#c26b2a', tint: '#fde8d7', medals: [16, 23],
    pieces: [rect(-3,0,6,8), rect(-2,8,4,10), rect(-8,18,10,4), rect(-8,22,3,6), rect(-2,22,4,8,{gate:'a'}), rect(-4,30,8,4), rect(4,30,6,3),
      rect(-1.5,34,3,6), rect(-1.5,40,3,8,{gate:'b'}), rect(-4,48,8,10)],
    keys: [{ x: -6.5, y: 26, id: 'a' }, { x: 8.5, y: 31.5, id: 'b' }],
    stars: [[0,12],[-6.5,20],[0,26],[6,31.5],[0,37],[0,44]],
    checks: [[0,2.5],[0,32]], finish: 53 },
  { id: 'curvy', world: 2, name: 'Curvy Road', em: '🌊', about: 'Smooth bends left and right', tip: 'Follow the curves!',
    top: '#ff8fab', top2: '#ffa3ba', side: '#cc5a78', tint: '#ffe3ea', medals: [9, 13],
    pieces: [rect(-3,0,6,8.2), ...CURVY.pieces, rect(-4,48,8,10)],
    stars: [CURVY.marks[1], CURVY.marks[2], CURVY.marks[3], CURVY.marks[4], CURVY.marks[5], CURVY.marks[6]],
    checks: [[0,2.5], CURVY.marks[3], CURVY.marks[6]], finish: 53, route: CURVY.line },
  { id: 'diagonal', world: 2, name: 'Diagonal Dash', em: '⚡', about: 'Zig and zag on slanted paths', tip: 'These paths go on a slant!',
    top: '#90e0ef', top2: '#a8e8f3', side: '#4aa8bd', tint: '#e0f7fb', medals: [9, 13],
    pieces: [rect(-3,0,6,8), ...path([[0,7],[6,15],[-2,25],[4,33],[4,40]],3), strip([4,40],[-4,52],2.6), disc(4,40,1.5), rect(-8,50,9,10)],
    stars: [[3,11],[2,20],[1,29],[4,37],[0,46]],
    checks: [[0,2.5],[-2,25],[4,38]], finish: 55 },
  { id: 'snake', world: 2, name: 'Snake Bends', em: '🐍', about: 'Tight U-turns and icy bits', tip: 'Tight turns! Go slow around the bends.',
    top: '#b8a1ff', top2: '#c7b5ff', side: '#7d63d1', tint: '#ece6ff', medals: [12, 18],
    pieces: [rect(-3,0,6,8.2), ...SNAKE.pieces, rect(SNAKE.end[0]-4,SNAKE.end[1]-0.2,8,10)],
    stars: SNAKE.marks.filter((_, i) => i % 2 === 1).concat([SNAKE.marks[6]]),
    checks: [[0,2.5], SNAKE.marks[3], SNAKE.marks[7]], finish: +(SNAKE.end[1] + 5).toFixed(2), route: SNAKE.line },
  { id: 'grand', world: 2, name: 'Grand Tour', em: '👑', about: 'Every trick in one big track', tip: 'This one has everything. Good luck!',
    top: '#ffcf56', top2: '#ffd978', side: '#c99a1d', tint: '#fff3cf', pad: '#ff4f6d', medals: [16, 24],
    pieces: [rect(-3,0,6,8), ...arc(5,8,5,3.4,PI,PI/2), rect(4.95,11.3,8.1,3.4,{kind:'ice'}), ...arc(13,18,5,3.4,-PI/2,0),
      rect(16.3,17.95,3.4,8.1,{kind:'conv',push:[-2,0]}), rect(15,26,6,4), ...crumble(16.3,30,3.4,10,1.7,2), rect(14,40,8,4), rect(22,40,4,3),
      strip([18,43.5],[10,54],3,{gate:'a'}), disc(10,54,2.2), rect(8.5,54,3,6.05,{kind:'mud'}), ...arc(4,60,6,3,0,PI/2), rect(-6,63,10.5,11)],
    keys: [{ x: 24.5, y: 41.5, id: 'a' }],
    stars: [[0,5], mid(5,8,5,3*PI/4), [9,13], [18,22], [18,35], [14,48.8], [10,57], mid(4,60,6,PI/4)],
    checks: [[0,2.5],[18,28],[18,42],[10,55]], finish: 69 },
];
export const WORLDS = [
  { n: 1, name: 'World 1', em: '🌤️' },
  { n: 2, name: 'World 2', em: '❄️' },
];
const COLORS = ['#ff6b4a', '#ff5fa2', '#ffc93c', '#3fa7ff', '#8a5cff', '#2ec27e'];
// Special balls, unlocked by medal points (bronze 1, silver 2, gold 3 on each track).
export const STYLES = [
  { id: 'rainbow', name: 'Rainbow', em: '🌈', need: 4, bg: 'conic-gradient(#ff5f5f,#ffc93c,#2ec27e,#3fa7ff,#8a5cff,#ff5f5f)' },
  { id: 'smiley', name: 'Smiley', em: '🙂', need: 8, bg: '#ffd23f' },
  { id: 'planet', name: 'Planet', em: '🪐', need: 14, bg: '#3f8cff' },
  { id: 'galaxy', name: 'Galaxy', em: '🌌', need: 20, bg: '#2a1f5e' },
  { id: 'disco', name: 'Disco', em: '🪩', need: 28, bg: '#b8c0cc' },
  { id: 'fire', name: 'Fire', em: '🔥', need: 36, bg: '#ff7a1a' },
];

/* ---------- tuning ---------- */
const R = 0.5; // ball radius
const BOOST = 14; // speed-pad speed
const DRAG_FULL = 70; // px of drag for full push
const T = 1.4; // track thickness
const PITCH = 0.38, cP = Math.cos(PITCH), sP = Math.sin(PITCH);
// How each surface feels: push strength, slowing while pushing / not pushing, grip when turning, top speed.
const SURF = {
  normal: { acc: 15, kp: 0.9, ki: 4, grip: 3.5, max: 8 },
  ice: { acc: 8, kp: 0.3, ki: 0.5, grip: 0.6, max: 7 },
  mud: { acc: 15, kp: 3.2, ki: 7, grip: 3.5, max: 3.2 },
};

/* ---------- the rules (no drawing) ---------- */
function inPoly(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function ccw(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a < 0 ? [...pts].reverse() : pts;
}
const asPiece = (p) => (Array.isArray(p) ? rect(...p) : p);

/** Turns a track's description into pieces ready to play. */
export function buildTrack(def) {
  const pieces = [];
  for (const raw of def.pieces) {
    const p = asPiece(raw);
    pieces.push({ ...p, pts: ccw(p.pts) });
  }
  for (const m of def.movers || []) pieces.push({ ...rect(...m.r), pts: ccw(rect(...m.r).pts), m });
  for (const p of pieces) {
    const xs = p.pts.map((q) => q[0]), ys = p.pts.map((q) => q[1]);
    p.box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    p.ox = 0; p.oy = 0; p.dx = 0; p.dy = 0;
  }
  // Only draw a side wall where the edge isn't joined to another piece.
  const solid = pieces.filter((p) => !p.m && !p.gate && p.kind !== 'crumble');
  for (const p of pieces) {
    p.sides = [];
    for (let i = 0; i < p.pts.length; i++) {
      const a = p.pts[i], b = p.pts[(i + 1) % p.pts.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L;
      const open = p.m || [0.2, 0.5, 0.8].some((t) => {
        const x = a[0] + (b[0] - a[0]) * t + nx * 0.06, y = a[1] + (b[1] - a[1]) * t + ny * 0.06;
        return !solid.some((q) => q !== p && inPoly(q.pts, x, y));
      });
      if (open) p.sides.push([i, nx, ny]);
    }
  }
  const boosts = (def.boosts || []).map((b) => (Array.isArray(b) ? { ...rect(...b), dir: [0, 1] } : b));
  return { def, pieces, boosts, movers: pieces.filter((p) => p.m), crumbles: pieces.filter((p) => p.kind === 'crumble'), last: pieces[def.pieces.length - 1] };
}

export function newRun(track) {
  const c = track.def.checks[0];
  const run = {
    track, clock: 0, time: 0, started: false, state: 'play', checkAt: 0, boostT: 0,
    got: track.def.stars.map(() => false), keys: new Set(), keyAt: {},
    ball: { x: c[0], y: c[1], z: R, vx: 0, vy: 0, vz: 0, falling: false, fallT: 0, pop: 1, mx: 0, my: 0 },
  };
  for (const p of track.crumbles) { p.touch = null; p.gone = null; }
  return run;
}
function respawn(run) {
  const c = run.track.def.checks[run.checkAt];
  Object.assign(run.ball, { x: c[0], y: c[1], z: R, vx: 0, vy: 0, vz: 0, falling: false, fallT: 0, pop: 0 });
  run.boostT = 0;
  for (const p of run.track.crumbles) { p.touch = null; p.gone = null; }
}
export function supportAt(run, x, y) {
  const e = 0.05;
  for (const p of run.track.pieces) {
    if (p.gate && !run.keys.has(p.gate)) continue;
    if (p.gone != null) continue;
    const lx = x - p.ox, ly = y - p.oy, b = p.box;
    if (lx < b[0] - e || lx > b[2] + e || ly < b[1] - e || ly > b[3] + e) continue;
    if (inPoly(p.pts, lx, ly) || inPoly(p.pts, lx + e, ly) || inPoly(p.pts, lx - e, ly) || inPoly(p.pts, lx, ly + e) || inPoly(p.pts, lx, ly - e)) return p;
  }
  return null;
}

/** One small step of the game. ev(name) is told about stars, falls, keys and so on. */
export function stepRun(run, ix, iy, dt, ev = () => {}) {
  const { track } = run, def = track.def, b = run.ball;
  run.clock += dt;
  for (const p of track.movers) {
    const s = Math.sin((2 * Math.PI * run.clock) / p.m.p + p.m.ph);
    const nx = p.m.ax * s, ny = p.m.ay * s;
    p.dx = nx - p.ox; p.dy = ny - p.oy; p.ox = nx; p.oy = ny;
  }
  for (const p of track.crumbles) if (p.touch != null && p.gone == null && run.clock - p.touch > 0.65) { p.gone = run.clock; ev('crumble'); }
  if (run.state !== 'play' && run.state !== 'won') return;
  if (run.started && run.state === 'play') run.time += dt;
  b.pop = Math.min(1, b.pop + dt * 4);
  b.mx = b.my = 0;

  if (b.falling) {
    b.vz -= 28 * dt;
    b.z += b.vz * dt; b.x += b.vx * dt; b.y += b.vy * dt;
    b.vx *= 0.985; b.vy *= 0.985;
    b.fallT += dt;
    if (b.fallT > 1.0) { respawn(run); ev('respawn'); }
    return;
  }
  const under = supportAt(run, b.x, b.y);
  if (under) {
    if (under.m) { b.x += under.dx; b.y += under.dy; }
    if (under.push) { b.x += under.push[0] * dt; b.y += under.push[1] * dt; }
    if (under.kind === 'crumble' && under.touch == null) { under.touch = run.clock; ev('crack'); }
  }
  const S = SURF[under?.kind] || SURF.normal;
  if (run.state !== 'play') ix = iy = 0;
  const pushing = ix || iy;
  if (pushing) run.started = true;
  b.vx += ix * S.acc * dt;
  b.vy += iy * S.acc * dt;
  const k = pushing ? S.kp : S.ki;
  b.vx -= b.vx * k * dt;
  b.vy -= b.vy * k * dt;
  if (pushing) {
    // grip: sideways sliding fades, so the ball turns the way the finger points
    const m = Math.hypot(ix, iy), ux = ix / m, uy = iy / m, along = b.vx * ux + b.vy * uy;
    const g = Math.min(1, S.grip * dt);
    b.vx -= (b.vx - along * ux) * g;
    b.vy -= (b.vy - along * uy) * g;
  }
  for (const q of track.boosts) {
    if (inPoly(q.pts, b.x, b.y)) {
      if (run.boostT <= 0) ev('boost');
      run.boostT = 0.8;
      const along = b.vx * q.dir[0] + b.vy * q.dir[1];
      if (along < BOOST) { b.vx += (BOOST - along) * q.dir[0]; b.vy += (BOOST - along) * q.dir[1]; }
    }
  }
  run.boostT -= dt;
  const top = run.boostT > 0 ? BOOST : S.max, sp = Math.hypot(b.vx, b.vy);
  if (sp > top) {
    const f = 1 - Math.min(1, (run.boostT > 0 ? 1 : 3) * dt) * (1 - top / sp);
    b.vx *= f; b.vy *= f;
  }
  b.mx = b.vx * dt; b.my = b.vy * dt;
  b.x += b.mx; b.y += b.my;

  if (!supportAt(run, b.x, b.y)) {
    b.falling = true; b.vz = 0; b.fallT = 0;
    ev('fall');
    return;
  }
  def.stars.forEach((s, i) => {
    if (!run.got[i] && Math.hypot(s[0] - b.x, s[1] - b.y) < 1.0) { run.got[i] = true; ev('star'); }
  });
  for (const kk of def.keys || []) {
    if (!run.keys.has(kk.id) && Math.hypot(kk.x - b.x, kk.y - b.y) < 1.1) { run.keys.add(kk.id); run.keyAt[kk.id] = run.clock; ev('key'); }
  }
  def.checks.forEach((c, i) => {
    if (i > run.checkAt && Math.hypot(c[0] - b.x, c[1] - b.y) < 2.2) { run.checkAt = i; ev('check'); }
  });
  if (run.state === 'play' && b.y >= def.finish && inPoly(track.last.pts, b.x, b.y)) { run.state = 'won'; ev('finish'); }
}

export const medalFor = (def, t) => (t == null ? 0 : t <= def.medals[0] ? 3 : t <= def.medals[1] ? 2 : 1);
const MEDAL = ['', '🥉', '🥈', '🥇'];

/* ---------- the game on screen ---------- */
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
    const saved = load(); // { best: {trackId: seconds}, ghost: {trackId: [x,y,z,...]}, ball, world, ghostOn }
    saved.best = saved.best || {};
    saved.ghost = saved.ghost || {};
    const OLD_ORDER = ['sunny', 'zigzag', 'islands']; // best times were saved by position before there were more tracks
    for (const [i, id] of OLD_ORDER.entries()) if (saved.best[i] != null) { saved.best[id] ??= saved.best[i]; delete saved.best[i]; }
    const keep = () => {
      try {
        localStorage.setItem(KEY, JSON.stringify(saved));
      } catch {
        // Too full: drop the saved ghost runs (best times matter more) and try once more.
        try { saved.ghost = {}; localStorage.setItem(KEY, JSON.stringify(saved)); } catch {}
      }
    };
    const points = () => TRACKS.reduce((n, t) => n + medalFor(t, saved.best[t.id]), 0);
    const unlocked = (id) => id.startsWith('#') || (STYLES.find((s) => s.id === id)?.need ?? 99) <= points();
    let ballStyle = saved.ball && unlocked(saved.ball) ? saved.ball : COLORS[0];
    let world = saved.world || 1;
    if (saved.ghostOn == null) saved.ghostOn = true;

    app.innerHTML = soloShell(
      kid,
      '🟠 Roll Along',
      `<div class="roll">
        <canvas class="roll-canvas"></canvas>
        <div class="roll-hud hidden">
          <a class="roll-round" href="${playHref(kid)}" aria-label="Back to Play">‹</a>
          <div class="roll-pill" data-r="time">⏱ 0:00.0</div>
          <div class="roll-pill" data-r="stars">⭐ 0/0</div>
          <div class="roll-pill roll-keys hidden" data-r="keys"></div>
          <div class="roll-grow"></div>
          <button class="roll-round" data-r="ghostBtn" aria-label="Race your best run">👻</button>
          <button class="roll-round" data-r="restart" aria-label="Start this track again">↺</button>
          <button class="roll-round" data-r="menu" aria-label="Pick a track">☰</button>
        </div>
        <div class="roll-hint hidden">👆 Put your finger down and slide it the way you want to roll</div>
        <div class="roll-screen" data-r="menuScreen">
          <div class="roll-panel">
            <a class="roll-round roll-back" href="${playHref(kid)}" aria-label="Back to Play">‹</a>
            <h2>Roll Along</h2>
            <p class="roll-sub">Roll to the finish line without falling off!</p>
            <div class="roll-points" data-r="points"></div>
            <div class="roll-label">Pick your ball</div>
            <div class="roll-balls" data-r="balls"></div>
            <div class="roll-worlds" data-r="worlds"></div>
            <div class="roll-tracks" data-r="tracks"></div>
          </div>
        </div>
        <div class="roll-screen hidden" data-r="winScreen">
          <div class="roll-panel">
            <h2>You made it! 🎉</h2>
            <div class="roll-result" data-r="winTime"></div>
            <div class="roll-starsline" data-r="winStars"></div>
            <div class="roll-targets" data-r="winTargets"></div>
            <div data-r="winBest"></div>
            <div data-r="winUnlock"></div>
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
      respawn: () => tone(400, 0.12, 'sine', 0.1, 800),
      crack: () => tone(180, 0.08, 'square', 0.04, 120),
      crumble: () => {},
      key: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.15, 'triangle', 0.12, 0, i * 0.07)),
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
    function poly(pts, fill, stroke) {
      const c = clipNear(pts.map((p) => toCam(p[0], p[1], p[2])));
      if (c.length < 3) return;
      ctx.beginPath();
      c.forEach((p, i) => {
        const s = scr(p);
        i ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]);
      });
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.setLineDash([8, 6]); ctx.stroke(); ctx.setLineDash([]); }
    }
    // Keep the part of a flat polygon between two lines y = lo and y = hi.
    function clipY(pts, lo, hi) {
      const cut = (list, keep, yv) => {
        const out = [];
        for (let i = 0; i < list.length; i++) {
          const a = list[i], b = list[(i + 1) % list.length], ai = keep(a[1]), bi = keep(b[1]);
          if (ai) out.push(a);
          if (ai !== bi) { const t = (yv - a[1]) / (b[1] - a[1]); out.push([a[0] + (b[0] - a[0]) * t, yv]); }
        }
        return out;
      };
      return cut(cut(pts, (y) => y >= lo, lo), (y) => y <= hi, hi);
    }
    const flat = (x0, y0, x1, y1, z = 0) => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
    function shade(hex, a) {
      const n = parseInt(hex.slice(1), 16);
      const f = (v) => Math.round(Math.min(255, v * a)).toString(16).padStart(2, '0');
      return '#' + f(n >> 16) + f((n >> 8) & 255) + f(n & 255);
    }

    /* ---------- game state ---------- */
    let track = null, run = null, ti = 0, state = 'menu', hintShown = false;
    let spots = [], trail = [], confetti = [], rec = [], recT = 0, ghost = null;
    const input = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
    let menuClock = 0;

    function fib(n) {
      const out = [];
      for (let i = 0; i < n; i++) {
        const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996;
        out.push([Math.cos(a) * r, y, Math.sin(a) * r]);
      }
      return out;
    }
    const spotCount = () => ({ galaxy: 14, disco: 16, planet: 5, smiley: 1 }[ballStyle] || 6);

    function startTrack(i) {
      ti = i;
      track = buildTrack(TRACKS[i]);
      run = newRun(track);
      spots = fib(spotCount());
      trail = []; confetti = []; rec = []; recT = 0;
      const g = saved.ghost[track.def.id];
      ghost = g && g.length > 5 ? g : null;
      cam.x = run.ball.x;
      cam.y = run.ball.y - 7.5;
      state = 'play';
      show($('menuScreen'), false);
      show($('winScreen'), false);
      show(hud, true);
      show($('ghostBtn'), !!ghost);
      $('ghostBtn').style.opacity = saved.ghostOn ? 1 : 0.45;
      show($('keys'), !!(track.def.keys || []).length);
      show(hintEl, true);
      hintEl.style.opacity = 1;
      hintShown = true;
      input.id = null;
      input.x = input.y = 0;
      updateHud();
      const def = track.def;
      if (def.id === 'sunny' && !saved.best.sunny) say('Put your finger down and slide it the way you want to roll!');
      else if (def.tip && !saved.best[def.id]) say(`${def.name}. ${def.tip}`);
      else say(ghost && saved.ghostOn ? `${def.name}. Race your ghost!` : def.name);
    }
    const onEvent = (name) => {
      sfx[name]?.();
      if (name === 'star' || name === 'key') updateHud();
      if (name === 'key') say('The bridge is ready!');
      if (name === 'finish') win();
    };

    /* ---------- drawing ---------- */
    function drawSky() {
      const hz = CY - Math.tan(PITCH) * F;
      const g = ctx.createLinearGradient(0, 0, 0, H);
      const W2 = track?.def.world === 2;
      g.addColorStop(0, W2 ? '#7aa7ff' : '#5fb8ff');
      g.addColorStop(Math.max(0.01, Math.min(0.9, hz / H)), W2 ? '#e3e9ff' : '#cdeeff');
      g.addColorStop(1, W2 ? '#a9bdf2' : '#8ec9f2');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      const clock = run ? run.clock : menuClock;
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

    const LOOK = {
      ice: ['#e6f7ff', '#d2efff', '#9fcde8'],
      mud: ['#8b5a2b', '#7d5026', '#5a3a1c'],
      conv: ['#5b6378', '#535a6e', '#3b4152'],
      crumble: ['#e8c08c', '#dcb37e', '#a8794a'],
      gate: ['#c98d4b', '#bb7f40', '#8a5a2b'],
      mover: ['#ffd66b', '#ffe08f', '#c9a24a'],
    };
    // Where a piece is drawn right now: moving islands move, crumbled tiles drop, new bridges rise.
    function pieceZ(p) {
      if (p.gone != null) { const t = run.clock - p.gone; return t > 1.2 ? null : -(t * t) * 9; }
      if (p.gate) {
        if (!run.keys.has(p.gate)) return 'ghost';
        const t = run.clock - run.keyAt[p.gate];
        return t < 0.6 ? -2 * (1 - t / 0.6) ** 2 : 0;
      }
      if (p.touch != null) return 0;
      return 0;
    }
    function drawPieceSides(p, z, shake) {
      const top = p.m ? LOOK.mover : LOOK[p.gate ? 'gate' : p.kind];
      const side = top ? top[2] : track.def.side, dark = shade(side, 0.82);
      for (const [i, nx, ny] of p.sides) {
        const a = p.pts[i], b = p.pts[(i + 1) % p.pts.length];
        const ax = a[0] + p.ox + shake, ay = a[1] + p.oy, bx = b[0] + p.ox + shake, by = b[1] + p.oy;
        if ((cam.x - ax) * nx + (cam.y - ay) * ny <= 0) continue;
        poly([[ax, ay, z], [bx, by, z], [bx, by, z - T], [ax, ay, z - T]], ny < -0.6 ? side : dark);
      }
    }
    function drawPieceTop(p, z, shake, near, far) {
      const pts = p.pts.map((q) => [q[0] + p.ox + shake, q[1] + p.oy]);
      const look = p.m ? LOOK.mover : LOOK[p.gate ? 'gate' : p.kind];
      const c1 = look ? look[0] : track.def.top, c2 = look ? look[1] : track.def.top2;
      const y0 = Math.max(p.box[1] + p.oy, near - 1), y1 = Math.min(p.box[3] + p.oy, far);
      for (let yy = Math.floor(y0 / 2) * 2; yy < y1; yy += 2) {
        const part = clipY(pts, yy, yy + 2);
        if (part.length >= 3) poly(part.map((q) => [q[0], q[1], z]), Math.floor(yy / 2) % 2 ? c1 : c2);
      }
      const clock = run.clock;
      if (p.kind === 'conv') {
        // moving arrows show which way the belt pushes
        const [px, py] = p.push, L = Math.hypot(px, py), ux = px / L, uy = py / L, b = p.box;
        const cx = (b[0] + b[2]) / 2 + p.ox, cy = (b[1] + b[3]) / 2 + p.oy, len = Math.abs(ux) > 0.5 ? b[2] - b[0] : b[3] - b[1];
        const wide = Math.abs(ux) > 0.5 ? b[3] - b[1] : b[2] - b[0];
        for (let s = -len / 2 + ((clock * L * 0.6) % 1.6); s < len / 2 - 0.5; s += 1.6) {
          const ax = cx + ux * s, ay = cy + uy * s, w = Math.min(1.2, wide * 0.3);
          const P = (f, sd) => [ax + ux * f - uy * sd, ay + uy * f + ux * sd, z + 0.01];
          poly([P(0, -w), P(0.5, 0), P(0, w), P(0.25, w), P(0.75, 0), P(0.25, -w)], '#ffd23f');
        }
      } else if (p.kind === 'ice') {
        const b = p.box;
        for (let j = 0; j < 3; j++) {
          const gx = b[0] + ((j * 0.37 + 0.2) % 1) * (b[2] - b[0]), gy = b[1] + ((j * 0.61 + 0.15) % 1) * (b[3] - b[1]);
          if (inPoly(p.pts, gx, gy)) poly([[gx - 0.5, gy - 0.1, z + 0.01], [gx + 0.5, gy + 0.1, z + 0.01], [gx + 0.4, gy + 0.25, z + 0.01]], '#ffffffcc');
        }
      } else if (p.kind === 'crumble') {
        const b = p.box, cx = (b[0] + b[2]) / 2 + p.ox + shake, cy = (b[1] + b[3]) / 2 + p.oy;
        poly([[cx - 0.5, cy - 0.4, z + 0.01], [cx + 0.05, cy + 0.05, z + 0.01], [cx + 0.45, cy - 0.2, z + 0.01], [cx + 0.05, cy + 0.15, z + 0.01]], '#a8794a');
      } else if (p.kind === 'mud') {
        const b = p.box;
        for (let j = 0; j < 3; j++) {
          const gx = b[0] + ((j * 0.43 + 0.3) % 1) * (b[2] - b[0]), gy = b[1] + ((j * 0.29 + 0.3) % 1) * (b[3] - b[1]);
          const pts2 = [];
          for (let a = 0; a < 8; a++) pts2.push([gx + Math.cos(a * 0.785) * 0.35, gy + Math.sin(a * 0.785) * 0.25, z + 0.01]);
          if (inPoly(p.pts, gx, gy)) poly(pts2, '#5a3a1c');
        }
      }
    }
    function drawLockedGate(p) {
      poly(p.pts.map((q) => [q[0], q[1], 0]), '#ffffff2e', '#ffffffcc');
    }
    function drawFlat2(pts, z, fill) { poly(pts.map((q) => [q[0], q[1], z]), fill); }

    /* ---------- the ball ---------- */
    function ballBase(style) {
      if (style.startsWith('#')) return style;
      return STYLES.find((s) => s.id === style)?.bg.startsWith('#') ? STYLES.find((s) => s.id === style).bg : '#ff5f5f';
    }
    function drawBall(x, y, z, o = {}) {
      const c = toCam(x, y, z);
      if (c[2] < 0.5) return;
      const [sx, sy] = scr(c), rp = ((R * F) / c[2]) * (o.pop ?? 1) ** 0.8;
      if (rp < 0.5) return;
      if (o.shadow) {
        const [gx, gy] = scr(toCam(x, y, 0.01));
        ctx.fillStyle = '#00000038';
        ctx.beginPath();
        ctx.ellipse(gx, gy, rp * 0.95, rp * 0.35, 0, 0, 7);
        ctx.fill();
      }
      ctx.globalAlpha = o.alpha ?? 1;
      const style = o.style || ballStyle;
      if (o.ghost) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(sx, sy, rp, 0, 7); ctx.fill();
        ctx.globalAlpha = (o.alpha ?? 1) * 0.9;
        ctx.fillStyle = '#5b6080';
        ctx.beginPath(); ctx.arc(sx - rp * 0.3, sy - rp * 0.1, rp * 0.13, 0, 7); ctx.arc(sx + rp * 0.3, sy - rp * 0.1, rp * 0.13, 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
        return;
      }
      const base = ballBase(style);
      if (style === 'rainbow' && ctx.createConicGradient) {
        const a = Math.atan2(spots[0][1], spots[0][0]) + Math.atan2(spots[1][2], spots[1][1]);
        const g = ctx.createConicGradient(a, sx, sy);
        ['#ff5f5f', '#ffc93c', '#2ec27e', '#3fa7ff', '#8a5cff', '#ff5f5f'].forEach((col, i) => g.addColorStop(i / 5, col));
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(sx, sy, rp, 0, 7); ctx.fill();
        const sh = ctx.createRadialGradient(sx - rp * 0.35, sy - rp * 0.4, rp * 0.1, sx, sy, rp);
        sh.addColorStop(0, '#ffffffaa'); sh.addColorStop(0.4, '#ffffff00'); sh.addColorStop(1, '#00000055');
        ctx.fillStyle = sh;
        ctx.beginPath(); ctx.arc(sx, sy, rp, 0, 7); ctx.fill();
      } else {
        const gr = ctx.createRadialGradient(sx - rp * 0.35, sy - rp * 0.4, rp * 0.1, sx, sy, rp);
        gr.addColorStop(0, style === 'galaxy' ? '#6a58b8' : '#ffffff');
        gr.addColorStop(0.18, base);
        gr.addColorStop(1, shade(base, 0.55));
        ctx.fillStyle = gr;
        ctx.beginPath(); ctx.arc(sx, sy, rp, 0, 7); ctx.fill();
      }
      // markings that roll with the ball
      const tc = [cam.x - x, cam.y - y, cam.z - z], tl = Math.hypot(...tc), clock = run ? run.clock : menuClock;
      spots.forEach((v, i) => {
        const f = (v[0] * tc[0] + v[1] * tc[1] + v[2] * tc[2]) / tl;
        if (f <= 0.05) return;
        const [px, py] = scr(toCam(x + v[0] * R * 0.92, y + v[1] * R * 0.92, z + v[2] * R * 0.92));
        const s = rp * Math.sqrt(f);
        if (style === 'smiley') {
          if (f < 0.25) return;
          ctx.fillStyle = '#3b2a00';
          ctx.beginPath(); ctx.arc(px - s * 0.28, py - s * 0.15, s * 0.1, 0, 7); ctx.arc(px + s * 0.28, py - s * 0.15, s * 0.1, 0, 7); ctx.fill();
          ctx.strokeStyle = '#3b2a00'; ctx.lineWidth = Math.max(1.5, s * 0.08); ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(px, py + s * 0.02, s * 0.32, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
        } else if (style === 'planet') {
          ctx.fillStyle = `rgba(46,194,126,${0.5 + 0.5 * f})`;
          ctx.beginPath(); ctx.ellipse(px, py, s * 0.38, s * 0.26, i, 0, 7); ctx.fill();
        } else if (style === 'galaxy') {
          ctx.fillStyle = `rgba(255,255,255,${0.4 + 0.6 * f})`;
          const r2 = s * (i % 3 ? 0.07 : 0.12);
          ctx.beginPath(); ctx.moveTo(px, py - r2 * 2); ctx.lineTo(px + r2 * 0.6, py); ctx.lineTo(px, py + r2 * 2); ctx.lineTo(px - r2 * 0.6, py); ctx.fill();
          ctx.beginPath(); ctx.moveTo(px - r2 * 2, py); ctx.lineTo(px, py + r2 * 0.6); ctx.lineTo(px + r2 * 2, py); ctx.lineTo(px, py - r2 * 0.6); ctx.fill();
        } else if (style === 'disco') {
          const cols = ['#ffffff', '#ff9de2', '#9de8ff', '#fff3a0'];
          ctx.fillStyle = cols[(i + Math.floor(clock * 6)) % 4];
          const q = s * 0.17;
          ctx.fillRect(px - q, py - q, q * 2, q * 2);
        } else if (style === 'fire') {
          ctx.fillStyle = `rgba(255,230,120,${0.4 + 0.6 * f})`;
          ctx.beginPath(); ctx.arc(px, py, s * 0.2, 0, 7); ctx.fill();
        } else {
          ctx.fillStyle = `rgba(255,255,255,${0.35 + 0.6 * f})`;
          ctx.beginPath(); ctx.arc(px, py, s * 0.24, 0, 7); ctx.fill();
        }
      });
      if (style === 'planet') {
        ctx.strokeStyle = '#ffd28acc'; ctx.lineWidth = rp * 0.16;
        ctx.beginPath(); ctx.ellipse(sx, sy, rp * 1.55, rp * 0.4, -0.25, 0, 7); ctx.stroke();
      }
      ctx.fillStyle = '#ffffff88';
      ctx.beginPath(); ctx.ellipse(sx - rp * 0.38, sy - rp * 0.45, rp * 0.22, rp * 0.13, -0.6, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
    }
    function drawStar(x, y, i) {
      const c = toCam(x, y, 0.75 + Math.sin(run.clock * 3 + i) * 0.12);
      if (c[2] < 0.6) return;
      const [sx, sy] = scr(c), r = (0.42 * F) / c[2], turn = Math.cos(run.clock * 2.5 + i);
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
    function drawKey(x, y, i) {
      const c = toCam(x, y, 0.9 + Math.sin(run.clock * 3 + i) * 0.15);
      if (c[2] < 0.6) return;
      const [sx, sy] = scr(c), s = (1.1 * F) / c[2];
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(Math.sin(run.clock * 2 + i) * 0.3);
      ctx.font = `${Math.round(s)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🔑', 0, 0);
      ctx.restore();
    }
    function ring(x, y, rad, fill) {
      const pts = [];
      for (let j = 0; j < 16; j++) { const a = (j / 16) * Math.PI * 2; pts.push([x + Math.cos(a) * rad, y + Math.sin(a) * rad, 0.01]); }
      poly(pts, fill);
    }
    function ghostAt(t) {
      if (!ghost) return null;
      const f = t / 0.15, i = Math.floor(f) * 3;
      if (i + 5 >= ghost.length) return { x: ghost[ghost.length - 3] / 10, y: ghost[ghost.length - 2] / 10, z: ghost[ghost.length - 1] / 10 };
      const u = f - Math.floor(f), L = (k) => (ghost[i + k] * (1 - u) + ghost[i + 3 + k] * u) / 10;
      return { x: L(0), y: L(1), z: L(2) };
    }

    function draw() {
      drawSky();
      if (!track) return;
      const def = track.def, b = run.ball, near = cam.y + 0.3, far = cam.y + 90;
      const vis = track.pieces.filter((p) => p.box[3] + p.oy > near - 2 && p.box[1] + p.oy < far).sort((p, q) => q.box[1] + q.oy - (p.box[1] + p.oy));
      if (b.falling) drawBall(b.x, b.y, b.z, { alpha: Math.max(0, 1 - b.fallT), pop: b.pop });
      const zs = new Map();
      for (const p of vis) {
        const z = pieceZ(p);
        const shake = p.touch != null && p.gone == null ? Math.sin(run.clock * 60) * 0.06 : 0;
        zs.set(p, [z, shake]);
      }
      // falling tiles first (they're below everything)
      for (const p of vis) {
        const [z] = zs.get(p);
        if (p.gone != null && z != null) { ctx.globalAlpha = Math.max(0, 1 - (run.clock - p.gone) / 1.2); drawPieceSides(p, z, 0); drawPieceTop(p, z, 0, near, far); ctx.globalAlpha = 1; }
      }
      for (const p of vis) {
        const [z, shake] = zs.get(p);
        if (z === null || z === 'ghost' || p.gone != null) continue;
        drawPieceSides(p, z, shake);
      }
      for (const p of vis) {
        const [z, shake] = zs.get(p);
        if (z === 'ghost') { drawLockedGate(p); continue; }
        if (z === null || p.gone != null) continue;
        drawPieceTop(p, z, shake, near, far);
      }
      for (const q of track.boosts) {
        drawFlat2(q.pts, 0.01, def.pad || '#ff8a3d');
        const xs = q.pts.map((v) => v[0]), ys = q.pts.map((v) => v[1]);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2, y0 = Math.min(...ys), y1 = Math.max(...ys);
        for (let j = 0; j < 3; j++) {
          const y = y0 + 0.3 + j * 0.9 + ((run.clock * 2) % 0.9);
          if (y + 0.6 > y1) continue;
          poly([[cx - 0.9, y, 0.02], [cx, y + 0.6, 0.02], [cx + 0.9, y, 0.02], [cx + 0.9, y + 0.25, 0.02], [cx, y + 0.85, 0.02], [cx - 0.9, y + 0.25, 0.02]], '#fff3c4');
        }
      }
      def.checks.forEach((c, i) => {
        if (!i) return;
        const hit = i <= run.checkAt;
        ring(c[0], c[1], 1.0, hit ? '#ffffffcc' : '#ffffff55');
        ring(c[0], c[1], 0.55, hit ? '#2ec27e' : '#ffffff88');
      });
      const fb = track.last.box, sz = 0.5;
      for (let r = 0; r < 2; r++)
        for (let x = fb[0], j = 0; x < fb[2] - 0.01; x += sz, j++) {
          const cell = clipY(track.last.pts, def.finish + r * sz, def.finish + (r + 1) * sz).map((q) => [Math.max(x, Math.min(x + sz, q[0])), q[1]]);
          if (cell.length >= 3) drawFlat2(cell, 0.01, (j + r) % 2 ? '#222' : '#fff');
        }
      // trail for the fire ball
      for (const t of trail) {
        const c = toCam(t.x, t.y, t.z);
        if (c[2] < 0.5) continue;
        const [sx, sy] = scr(c), life = 1 - (run.clock - t.t) / 0.45;
        if (life <= 0) continue;
        ctx.fillStyle = `rgba(255,${120 + 100 * life | 0},40,${0.5 * life})`;
        ctx.beginPath(); ctx.arc(sx, sy, ((R * F) / c[2]) * (0.3 + 0.6 * life), 0, 7); ctx.fill();
      }
      // stars, keys, the ghost and the ball, far to near
      const things = def.stars.map((s, i) => ({ y: s[1], draw: () => drawStar(s[0], s[1], i) })).filter((_, i) => !run.got[i]);
      (def.keys || []).forEach((kk, i) => { if (!run.keys.has(kk.id)) things.push({ y: kk.y, draw: () => drawKey(kk.x, kk.y, i) }); });
      const gp = saved.ghostOn && run.started ? ghostAt(run.time) : null;
      if (gp && state === 'play') things.push({ y: gp.y, draw: () => drawBall(gp.x, gp.y, gp.z, { ghost: true, alpha: gp.z < 0 ? 0.15 : 0.45 }) });
      if (!b.falling) things.push({ y: b.y, draw: () => drawBall(b.x, b.y, b.z, { shadow: true, pop: b.pop }) });
      things.sort((p, q) => q.y - p.y);
      for (const t of things) t.draw();
      if (input.id !== null && state === 'play') {
        ctx.fillStyle = '#ffffff40';
        ctx.strokeStyle = '#ffffffaa';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(input.ox, input.oy, DRAG_FULL, 0, 7); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#ffffffdd';
        ctx.beginPath(); ctx.arc(input.ox + input.x * DRAG_FULL, input.oy - input.y * DRAG_FULL, 26, 0, 7); ctx.fill();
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
      const b = run.ball;
      const tx = b.falling ? cam.x : b.x, ty = (b.falling ? cam.y + 7.5 : b.y) - 7.5;
      const f = 1 - Math.exp(-dt * 4);
      cam.x += (tx - cam.x) * f;
      cam.y += (ty - cam.y) * f;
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

    /* ---------- input: press anywhere and drag ---------- */
    const local = (e) => {
      const r = cv.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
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
      $('time').textContent = '⏱ ' + fmt(run.time);
      $('stars').textContent = `⭐ ${run.got.filter(Boolean).length}/${run.got.length}`;
      const ks = track.def.keys || [];
      if (ks.length) $('keys').textContent = `🔑 ${run.keys.size}/${ks.length}`;
    }
    function renderMenu() {
      const pts = points();
      $('points').innerHTML = `🏅 <b>${pts}</b> medal points <span>· 🥉 1 · 🥈 2 · 🥇 3 on each track</span>`;
      $('balls').innerHTML =
        COLORS.map((c) => `<button style="background:${c}" aria-label="Ball colour" aria-pressed="${c === ballStyle}" data-c="${c}"></button>`).join('') +
        STYLES.map((s) =>
          s.need <= pts
            ? `<button style="background:${s.bg}" aria-label="${s.name} ball" aria-pressed="${s.id === ballStyle}" data-c="${s.id}"><span>${s.em}</span></button>`
            : `<button class="locked" aria-label="${s.name} ball, locked" data-lock="${s.id}"><span>🔒</span><small>🏅${s.need}</small></button>`
        ).join('');
      $('worlds').innerHTML = WORLDS.map((w) => {
        const list = TRACKS.filter((t) => t.world === w.n), got = list.reduce((n, t) => n + medalFor(t, saved.best[t.id]), 0);
        return `<button class="roll-world" aria-pressed="${w.n === world}" data-w="${w.n}">${w.em} ${w.name} <small>🏅 ${got}/${list.length * 3}</small></button>`;
      }).join('');
      $('tracks').innerHTML = TRACKS.map((t, i) => (t.world !== world ? '' : `<button class="roll-track" data-t="${i}">
          <span class="roll-em" style="background:${t.tint}">${t.em}</span>
          <span><b>${t.name}</b><small>${t.about}</small></span>
          <span class="roll-best">${saved.best[t.id] ? `<span class="roll-medal">${MEDAL[medalFor(t, saved.best[t.id])]}</span>${fmt(saved.best[t.id])}` : ''}</span></button>`)).join('');
    }
    $('balls').addEventListener('click', (e) => {
      const lock = e.target.closest('[data-lock]');
      audio();
      if (lock) {
        const s = STYLES.find((q) => q.id === lock.dataset.lock);
        say(`Get ${s.need} medal points to unlock the ${s.name} ball!`);
        return;
      }
      const b = e.target.closest('[data-c]');
      if (!b) return;
      ballStyle = saved.ball = b.dataset.c;
      keep();
      sfx.respawn();
      const s = STYLES.find((q) => q.id === ballStyle);
      if (s) say(`${s.name} ball!`);
      renderMenu();
    });
    $('worlds').addEventListener('click', (e) => {
      const b = e.target.closest('[data-w]');
      if (!b) return;
      world = saved.world = +b.dataset.w;
      keep();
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
      world = track?.def.world || world;
      renderMenu();
      show($('menuScreen'), true);
    }
    $('menu').onclick = toMenu;
    $('toMenu').onclick = toMenu;
    $('restart').onclick = () => { audio(); startTrack(ti); };
    $('again').onclick = () => { audio(); startTrack(ti); };
    $('next').onclick = () => { audio(); startTrack((ti + 1) % TRACKS.length); };
    $('ghostBtn').onclick = () => {
      saved.ghostOn = !saved.ghostOn;
      keep();
      $('ghostBtn').style.opacity = saved.ghostOn ? 1 : 0.45;
      say(saved.ghostOn ? 'Ghost on' : 'Ghost off');
    };

    function win() {
      state = 'won';
      input.id = null;
      input.x = input.y = 0;
      const def = track.def, time = Math.round(run.time * 10) / 10;
      const n = run.got.filter(Boolean).length;
      const before = points(), old = saved.best[def.id];
      const isBest = old == null || time < old;
      if (isBest) {
        saved.best[def.id] = time;
        rec.push(Math.round(run.ball.x * 10), Math.round(run.ball.y * 10), Math.round(run.ball.z * 10));
        saved.ghost[def.id] = rec;
        keep();
      }
      const after = points(), medal = medalFor(def, time);
      const newStyles = STYLES.filter((s) => s.need > before && s.need <= after);
      sfx.win();
      const cols = ['#ff6b4a', '#ffd23f', '#3fa7ff', '#2ec27e', '#ff5fa2', '#8a5cff'];
      for (let i = 0; i < 120; i++)
        confetti.push({ x: Math.random() * W, y: -20 - Math.random() * H * 0.5, vx: (Math.random() - 0.5) * 80, vy: 120 + Math.random() * 160, a: Math.random() * 6, va: (Math.random() - 0.5) * 8, col: cols[i % 6] });
      $('winTime').textContent = `${MEDAL[medal]} ${fmt(time)}`;
      $('winStars').textContent = `⭐ ${n} of ${run.got.length} stars`;
      $('winTargets').innerHTML = medal === 3 ? 'Gold medal! 🌟' : `Next medal: ${medal === 2 ? '🥇' : '🥈'} under ${fmt(def.medals[medal === 2 ? 0 : 1])}`;
      $('winBest').innerHTML = isBest && old != null ? '<span class="roll-newbest">🏆 New best time!</span>' : old != null ? `<span class="roll-sub">Best: ${fmt(saved.best[def.id])}</span>` : '';
      $('winUnlock').innerHTML = newStyles.map((s) => `<div class="roll-unlock">🎁 New ball unlocked: ${s.em} ${s.name}!</div>`).join('');
      $('next').textContent = ti === TRACKS.length - 1 ? 'First track ➜' : 'Next track ➜';
      const words = ['', 'Bronze medal!', 'Silver medal!', 'Gold medal!'][medal];
      say(newStyles.length ? `${words} You unlocked the ${newStyles.map((s) => s.name).join(' and ')} ball!` : isBest && old != null ? `${words} New best time!` : `You made it! ${words}`);
      setTimeout(() => { if (state === 'won' && root.isConnected) { show(hud, false); show($('winScreen'), true); } }, 1100);
    }

    /* ---------- loop ---------- */
    let last = performance.now(), raf = 0;
    function frame(now) {
      if (!root.isConnected) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      menuClock += dt;
      if (run && (state === 'play' || state === 'won')) {
        keyInput();
        for (let i = 0; i < 3; i++) {
          stepRun(run, input.x, input.y, dt / 3, onEvent);
          rotateSpots(run.ball.mx, run.ball.my);
        }
        if (input.x || input.y) { if (hintShown) { hintShown = false; hintEl.style.opacity = 0; } }
        // record this run, for racing it next time
        if (run.started && state === 'play') {
          recT += dt;
          while (recT >= 0.15 && rec.length < 6000) {
            recT -= 0.15;
            const b = run.ball;
            rec.push(Math.round(b.x * 10), Math.round(b.y * 10), Math.round((b.falling ? b.z : R) * 10));
          }
        }
        if (ballStyle === 'fire' && !run.ball.falling && Math.hypot(run.ball.vx, run.ball.vy) > 1) trail.push({ x: run.ball.x, y: run.ball.y, z: R, t: run.clock });
        trail = trail.filter((t) => run.clock - t.t < 0.45);
        follow(dt);
      }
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

    // a track behind the menu, just for looks
    track = buildTrack(TRACKS[world === 2 ? 8 : 0]);
    run = newRun(track);
    spots = fib(spotCount());
    renderMenu();
    raf = requestAnimationFrame(frame);
  };
}
