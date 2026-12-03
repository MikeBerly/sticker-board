/*
 * dressup.js — Dress up (Play menu): build a cartoon person by picking face, ears, hair, clothes,
 * accessories and a background. Start from "Me!" (each kid's own saved look) or a new friend;
 * 🎲 makes a surprise look; 📸 saves it to the kid's wardrobe on this iPad.
 * Everything is drawn here (no existing characters).
 */

const SKIN = ['#fde4cf', '#f6cfa8', '#e9b48a', '#c98e62', '#9c6644', '#6b4430'];
const EYE_COLORS = { brown: '#6b3f1d', blue: '#2563eb', green: '#16a34a', hazel: '#a16207', grey: '#64748b' };
const HAIR_COLORS = { black: '#1f1b18', brown: '#6b3f1d', blonde: '#f2c94c', red: '#c2410c', pink: '#f472b6', blue: '#3b82f6', purple: '#8b5cf6', white: '#e5e7eb', rainbow: 'url(#rainbow)' };
const CLOTH = { red: '#ef4444', orange: '#f97316', yellow: '#facc15', green: '#22c55e', blue: '#3b82f6', purple: '#a855f7', pink: '#f472b6', white: '#f8fafc', black: '#1f2937', denim: '#4f6d9a' };

// Each option: [id, emoji, spoken name]
const OPTIONS = {
  face: [['round', '🙂', 'Round face'], ['oval', '🥚', 'Oval face'], ['heart', '💗', 'Heart face']],
  eyes: [['round', '👀', 'Round eyes'], ['sparkly', '✨', 'Sparkly eyes'], ['lashes', '🦋', 'Long lashes'], ['happy', '😊', 'Happy eyes'], ['sleepy', '😴', 'Sleepy eyes'], ['wink', '😉', 'Wink']],
  brows: [['normal', '〰️', 'Eyebrows'], ['thick', '➖', 'Thick eyebrows'], ['raised', '🤨', 'Surprised eyebrows'], ['none', '🚫', 'No eyebrows']],
  nose: [['dot', '•', 'Dot nose'], ['button', '🔘', 'Button nose'], ['pointy', '🔺', 'Pointy nose']],
  mouth: [['smile', '🙂', 'Smile'], ['grin', '😁', 'Big grin'], ['laugh', '😆', 'Laughing'], ['tongue', '😛', 'Silly tongue'], ['oh', '😮', 'Oh!'], ['smirk', '😏', 'Smirk']],
  cheeks: [['none', '⚪', 'No blush'], ['blush', '🌸', 'Rosy cheeks'], ['freckles', '🟤', 'Freckles'], ['both', '💕', 'Rosy and freckly']],
  ears: [['regular', '👂', 'Regular ears'], ['cat', '🐱', 'Cat ears'], ['bunny', '🐰', 'Bunny ears'], ['bear', '🐻', 'Bear ears'], ['elf', '🧝', 'Elf ears'], ['fox', '🦊', 'Fox ears']],
  hair: [['short', '💇', 'Short hair'], ['curly', '🌀', 'Curly hair'], ['ponytail', '🎀', 'Ponytail'], ['pigtails', '👧', 'Pigtails'], ['braids', '🪢', 'Braids'], ['bun', '🍩', 'Bun'], ['long', '👱', 'Long hair'], ['bob', '💁', 'Bob'], ['spiky', '⚡', 'Spiky hair'], ['mohawk', '🦔', 'Mohawk'], ['none', '🥚', 'No hair']],
  top: [['tshirt', '👕', 'T-shirt'], ['sweater', '🧶', 'Sweater'], ['hoodie', '🧥', 'Hoodie'], ['dress', '👗', 'Dress'], ['princess', '👸', 'Princess gown'], ['superhero', '🦸', 'Superhero suit'], ['astronaut', '🧑‍🚀', 'Astronaut suit']],
  bottom: [['pants', '👖', 'Pants'], ['shorts', '🩳', 'Shorts'], ['skirt', '💃', 'Skirt'], ['leggings', '🦵', 'Leggings']],
  shoes: [['sneakers', '👟', 'Sneakers'], ['boots', '🥾', 'Boots'], ['sandals', '🩴', 'Sandals'], ['rainboots', '🌧️', 'Rain boots']],
  acc: [
    ['bracelet', '📿', 'Bead bracelet'], ['goldbracelet', '🟡', 'Gold bracelet'], ['necklace', '📿', 'Pearl necklace'], ['heartnecklace', '💖', 'Heart necklace'],
    ['earrings', '💎', 'Earrings'], ['hoops', '⭕', 'Hoop earrings'], ['ring', '💍', 'Ring'], ['bow', '🎀', 'Bow'], ['headband', '🌈', 'Headband'],
    ['crown', '👑', 'Crown'], ['tiara', '💠', 'Tiara'], ['flowers', '🌼', 'Flower crown'], ['cap', '🧢', 'Cap'], ['wizard', '🧙', 'Wizard hat'],
    ['glasses', '👓', 'Glasses'], ['sunglasses', '🕶️', 'Sunglasses'], ['wand', '🪄', 'Magic wand'], ['bag', '👜', 'Bag'], ['cape', '🦸', 'Cape'],
  ],
  bg: [['bedroom', '🛏️', 'Bedroom'], ['beach', '🏖️', 'Beach'], ['castle', '🏰', 'Castle'], ['space', '🚀', 'Space'], ['park', '🌳', 'Park']],
};
const TABS = [
  ['😀', 'Face', [['skin', 'Skin'], ['face', 'Face'], ['eyes', 'Eyes'], ['eyeColor', 'Eye colour'], ['brows', 'Eyebrows'], ['nose', 'Nose'], ['mouth', 'Mouth'], ['cheeks', 'Cheeks']]],
  ['👂', 'Ears', [['ears', 'Ears']]],
  ['💇', 'Hair', [['hair', 'Style'], ['hairColor', 'Colour']]],
  ['👕', 'Clothes', [['top', 'Top'], ['topColor', 'Colour'], ['bottom', 'Bottom'], ['bottomColor', 'Colour'], ['shoes', 'Shoes'], ['shoeColor', 'Colour']]],
  ['💍', 'Extras', [['acc', 'Pick as many as you like']]],
  ['🏞️', 'Place', [['bg', 'Background']]],
];
const DEFAULT = { skin: 1, face: 'round', eyes: 'round', eyeColor: 'brown', brows: 'normal', nose: 'button', mouth: 'smile', cheeks: 'blush', ears: 'regular', hair: 'short', hairColor: 'brown', top: 'tshirt', topColor: 'blue', bottom: 'pants', bottomColor: 'denim', shoes: 'sneakers', shoeColor: 'white', acc: [], bg: 'park' };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const keys = (o) => Object.keys(o);
function surprise() {
  const o = {};
  for (const [k, list] of Object.entries(OPTIONS)) if (k !== 'acc') o[k] = pick(list)[0];
  Object.assign(o, { skin: Math.floor(Math.random() * SKIN.length), eyeColor: pick(keys(EYE_COLORS)), hairColor: pick(keys(HAIR_COLORS)), topColor: pick(keys(CLOTH)), bottomColor: pick(keys(CLOTH)), shoeColor: pick(keys(CLOTH)) });
  o.acc = OPTIONS.acc.filter(() => Math.random() < 0.18).map(([id]) => id).slice(0, 4);
  return o;
}

/* ---------- drawing (viewBox 0 0 300 400) ---------- */
function background(bg) {
  const ground = (c) => `<rect y="300" width="300" height="100" fill="${c}"/>`;
  if (bg === 'beach') return `<rect width="300" height="400" fill="#bae6fd"/><circle cx="250" cy="60" r="28" fill="#fde047"/><rect y="250" width="300" height="60" fill="#38bdf8"/>${ground('#fde68a')}`;
  if (bg === 'castle') return `<rect width="300" height="400" fill="#e9d5ff"/><g fill="#c4b5fd"><rect x="20" y="120" width="70" height="190"/><rect x="210" y="120" width="70" height="190"/><path d="M20,120 l35,-50 l35,50 Z M210,120 l35,-50 l35,50 Z" fill="#a78bfa"/></g>${ground('#86efac')}`;
  if (bg === 'space') return `<rect width="300" height="400" fill="#1e1b4b"/>${Array.from({ length: 40 }, (_, i) => `<circle cx="${(i * 73) % 300}" cy="${(i * 47) % 380}" r="${1 + (i % 3) * 0.6}" fill="#fff" opacity=".8"/>`).join('')}<circle cx="250" cy="70" r="26" fill="#f59e0b"/><ellipse cx="250" cy="70" rx="40" ry="8" fill="none" stroke="#fde68a" stroke-width="3"/>${ground('#4c1d95')}`;
  if (bg === 'bedroom') return `<rect width="300" height="400" fill="#fde2e4"/><rect x="200" y="60" width="70" height="60" rx="6" fill="#bae6fd" stroke="#fff" stroke-width="6"/><rect x="10" y="250" width="70" height="60" rx="8" fill="#f9a8d4"/>${ground('#d6a36a')}`;
  return `<rect width="300" height="400" fill="#dbeafe"/><circle cx="50" cy="60" r="24" fill="#fde047"/><circle cx="250" cy="250" r="40" fill="#22c55e"/><rect x="244" y="280" width="12" height="30" fill="#92400e"/>${ground('#86efac')}`;
}
function hairShapes(style, c) {
  // [behind the head, in front of the head]
  const back = {
    long: `<path d="M86,110 C80,200 92,250 110,262 L190,262 C208,250 220,200 214,110 Z" fill="${c}"/>`,
    ponytail: `<path d="M206,90 C246,110 246,200 222,226 C232,180 222,130 200,112 Z" fill="${c}"/>`,
    pigtails: `<path d="M86,110 C52,130 56,200 74,212 C80,170 84,140 96,126 Z" fill="${c}"/><path d="M214,110 C248,130 244,200 226,212 C220,170 216,140 204,126 Z" fill="${c}"/>`,
    braids: `<g fill="${c}">${[0, 1, 2, 3, 4].map((i) => `<ellipse cx="92" cy="${150 + i * 22}" rx="11" ry="13"/><ellipse cx="208" cy="${150 + i * 22}" rx="11" ry="13"/>`).join('')}</g>`,
    bob: `<path d="M84,100 C80,170 92,196 112,196 L188,196 C208,196 220,170 216,100 Z" fill="${c}"/>`,
    curly: `<g fill="${c}">${[0, 1, 2, 3, 4, 5, 6].map((i) => `<circle cx="${86 + (i % 2) * 6}" cy="${100 + i * 16}" r="16"/><circle cx="${214 - (i % 2) * 6}" cy="${100 + i * 16}" r="16"/>`).join('')}</g>`,
  }[style] || '';
  const front = {
    short: `<path d="M88,112 C86,58 214,58 212,112 C200,84 170,76 150,78 C126,76 100,86 88,112 Z" fill="${c}"/>`,
    curly: `<g fill="${c}">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<circle cx="${92 + i * 16.5}" cy="${72 + Math.abs(i - 3.5) * 5}" r="17"/>`).join('')}</g>`,
    ponytail: `<path d="M88,112 C86,56 214,56 212,112 C196,86 150,78 104,92 Z" fill="${c}"/>`,
    pigtails: `<path d="M88,112 C86,56 214,56 212,112 C190,82 110,82 88,112 Z" fill="${c}"/><circle cx="74" cy="104" r="9" fill="#f472b6"/><circle cx="226" cy="104" r="9" fill="#f472b6"/>`,
    braids: `<path d="M88,112 C86,56 214,56 212,112 C196,84 104,84 88,112 Z" fill="${c}"/>`,
    bun: `<circle cx="150" cy="46" r="24" fill="${c}"/><path d="M88,112 C86,58 214,58 212,112 C196,86 104,86 88,112 Z" fill="${c}"/>`,
    long: `<path d="M86,118 C84,54 216,54 214,118 C200,80 170,74 150,90 C130,74 100,80 86,118 Z" fill="${c}"/>`,
    bob: `<path d="M86,118 C84,54 216,54 214,118 C210,96 196,88 150,88 C104,88 90,96 86,118 Z" fill="${c}"/>`,
    spiky: `<path d="M88,110 L84,70 L106,82 L110,48 L130,74 L150,40 L170,74 L190,48 L194,82 L216,70 L212,110 C196,90 104,90 88,110 Z" fill="${c}"/>`,
    mohawk: `<path d="M136,96 L132,34 L150,50 L156,24 L168,52 L172,96 Z" fill="${c}"/>`,
  }[style] || '';
  return [back, front];
}
function ears(kind, skin, hair) {
  const reg = `<ellipse cx="86" cy="128" rx="12" ry="16" fill="${skin}"/><ellipse cx="214" cy="128" rx="12" ry="16" fill="${skin}"/>`;
  const top = {
    cat: `<path d="M96,80 L104,34 L132,66 Z M204,80 L196,34 L168,66 Z" fill="${hair}"/><path d="M104,70 L107,46 L122,64 Z M196,70 L193,46 L178,64 Z" fill="#f9a8d4"/>`,
    bunny: `<ellipse cx="122" cy="34" rx="13" ry="40" fill="#fff" stroke="#e5e7eb" stroke-width="2"/><ellipse cx="178" cy="34" rx="13" ry="40" fill="#fff" stroke="#e5e7eb" stroke-width="2"/><ellipse cx="122" cy="36" rx="6" ry="28" fill="#f9a8d4"/><ellipse cx="178" cy="36" rx="6" ry="28" fill="#f9a8d4"/>`,
    bear: `<circle cx="100" cy="68" r="20" fill="#92400e"/><circle cx="200" cy="68" r="20" fill="#92400e"/><circle cx="100" cy="68" r="10" fill="#d6a36a"/><circle cx="200" cy="68" r="10" fill="#d6a36a"/>`,
    fox: `<path d="M94,84 L98,30 L134,64 Z M206,84 L202,30 L166,64 Z" fill="#f97316"/><path d="M100,72 L102,44 L120,62 Z M200,72 L198,44 L180,62 Z" fill="#fff"/>`,
  }[kind];
  if (kind === 'elf') return { side: `<path d="M90,120 L58,104 L88,140 Z M210,120 L242,104 L212,140 Z" fill="${skin}"/>`, top: '' };
  return { side: top ? '' : reg, top: top || '' }; // animal ears replace the side ears
}
function eyesSVG(kind, color) {
  const pair = (fn) => fn(125) + fn(175);
  const c = EYE_COLORS[color] || EYE_COLORS.brown;
  if (kind === 'happy') return pair((x) => `<path d="M${x - 10},122 q10,-12 20,0" stroke="#1f2937" stroke-width="4" fill="none" stroke-linecap="round"/>`);
  if (kind === 'sleepy') return pair((x) => `<path d="M${x - 10},120 q10,8 20,0" stroke="#1f2937" stroke-width="4" fill="none" stroke-linecap="round"/>`);
  if (kind === 'wink') return `<circle cx="125" cy="118" r="9" fill="${c}"/><circle cx="127" cy="115" r="3" fill="#fff"/><path d="M165,120 q10,-10 20,0" stroke="#1f2937" stroke-width="4" fill="none" stroke-linecap="round"/>`;
  const base = (x) => `<ellipse cx="${x}" cy="118" rx="11" ry="12" fill="#fff"/><circle cx="${x}" cy="119" r="7.5" fill="${c}"/><circle cx="${x}" cy="119" r="3.5" fill="#111827"/><circle cx="${x + 2.5}" cy="116" r="2.2" fill="#fff"/>`;
  if (kind === 'sparkly') return pair((x) => base(x) + `<path d="M${x - 4},${122} l2,-3 l2,3 l-2,3 Z" fill="#fff"/>`);
  if (kind === 'lashes') return pair((x) => base(x) + `<path d="M${x - 12},108 l-5,-5 M${x - 5},105 l-2,-6 M${x + 4},105 l2,-6 M${x + 12},108 l5,-5" stroke="#1f2937" stroke-width="2.5" stroke-linecap="round"/>`);
  return pair(base);
}
function mouthSVG(kind) {
  return {
    smile: `<path d="M134,160 q16,16 32,0" stroke="#9f1239" stroke-width="4" fill="none" stroke-linecap="round"/>`,
    grin: `<path d="M128,156 q22,28 44,0 Z" fill="#9f1239"/><path d="M132,158 q18,8 36,0 l0,4 q-18,6 -36,0 Z" fill="#fff"/>`,
    laugh: `<path d="M128,154 q22,34 44,0 Z" fill="#9f1239"/><ellipse cx="150" cy="168" rx="10" ry="5" fill="#fb7185"/>`,
    tongue: `<path d="M132,158 q18,12 36,0" stroke="#9f1239" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M144,163 q6,14 12,0 Z" fill="#fb7185"/>`,
    oh: `<ellipse cx="150" cy="162" rx="8" ry="10" fill="#9f1239"/>`,
    smirk: `<path d="M136,162 q14,6 28,-6" stroke="#9f1239" stroke-width="4" fill="none" stroke-linecap="round"/>`,
  }[kind] || '';
}
function faceShape(kind, skin) {
  if (kind === 'oval') return `<ellipse cx="150" cy="124" rx="58" ry="70" fill="${skin}"/>`;
  if (kind === 'heart') return `<path d="M92,108 C92,62 208,62 208,108 C208,150 180,184 150,196 C120,184 92,150 92,108 Z" fill="${skin}"/>`;
  return `<circle cx="150" cy="124" r="64" fill="${skin}"/>`;
}
function topSVG(kind, c, skin) {
  const sleeves = (len) => `<path d="M96,206 L66,${226 + len} L84,${236 + len} L104,226 Z M204,206 L234,${226 + len} L216,${236 + len} L196,226 Z" fill="${c}"/>`;
  const arms = `<path d="M70,226 L60,300 L76,302 L88,236 Z M230,226 L240,300 L224,302 L212,236 Z" fill="${skin}"/><circle cx="68" cy="304" r="10" fill="${skin}"/><circle cx="232" cy="304" r="10" fill="${skin}"/>`;
  const torso = (h = 300) => `<path d="M100,200 Q150,190 200,200 L206,${h} L94,${h} Z" fill="${c}"/>`;
  if (kind === 'dress') return arms + `<path d="M100,200 Q150,190 200,200 L230,310 L70,310 Z" fill="${c}"/>` + sleeves(-6);
  if (kind === 'princess') return arms + `<path d="M104,200 Q150,192 196,200 L250,330 Q150,350 50,330 Z" fill="${c}"/><path d="M60,320 Q150,340 240,320" stroke="#fff" stroke-width="4" fill="none" opacity=".7"/><circle cx="150" cy="222" r="6" fill="#fde047"/>` + sleeves(-10);
  if (kind === 'superhero') return arms + torso() + sleeves(20) + `<path d="M150,222 l12,10 l-5,14 h-14 l-5,-14 Z" fill="#fde047"/>`;
  if (kind === 'astronaut') return `<path d="M64,224 L54,302 L82,304 L92,236 Z M236,224 L246,302 L218,304 L208,236 Z" fill="#e5e7eb"/><circle cx="68" cy="306" r="12" fill="#cbd5e1"/><circle cx="232" cy="306" r="12" fill="#cbd5e1"/>` + `<path d="M96,198 Q150,186 204,198 L210,302 L90,302 Z" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="3"/><rect x="128" y="226" width="44" height="30" rx="6" fill="${c}"/>` + sleeves(24).replace(new RegExp(c, 'g'), '#e5e7eb');
  if (kind === 'hoodie') return arms + torso() + sleeves(40) + `<path d="M112,200 q38,26 76,0" stroke="#00000030" stroke-width="6" fill="none"/><rect x="126" y="256" width="48" height="22" rx="6" fill="#00000018"/>`;
  if (kind === 'sweater') return arms + torso() + sleeves(40) + [0, 1, 2].map((i) => `<path d="M100,${230 + i * 24} h100" stroke="#ffffff55" stroke-width="5"/>`).join('');
  return arms + torso() + sleeves(4);
}
function bottomSVG(kind, c, top, skin) {
  if (top === 'dress' || top === 'princess') return `<path d="M128,${top === 'princess' ? 340 : 310} L124,372 L142,372 L144,${top === 'princess' ? 340 : 310} Z M156,${top === 'princess' ? 340 : 310} L158,372 L176,372 L172,${top === 'princess' ? 340 : 310} Z" fill="${skin}"/>`;
  if (kind === 'shorts') return `<path d="M94,296 L206,296 L208,334 L156,334 L150,316 L144,334 L92,334 Z" fill="${c}"/><path d="M110,334 L114,372 L136,372 L140,334 Z M160,334 L164,372 L186,372 L190,334 Z" fill="${skin}"/>`;
  if (kind === 'skirt') return `<path d="M94,296 L206,296 L224,340 L76,340 Z" fill="${c}"/><path d="M114,340 L116,372 L136,372 L138,340 Z M162,340 L164,372 L184,372 L186,340 Z" fill="${skin}"/>`;
  const legs = `<path d="M94,296 L206,296 L200,374 L160,374 L150,320 L140,374 L100,374 Z" fill="${c}"/>`;
  return kind === 'leggings' ? legs + `<path d="M104,330 h30 M166,330 h30" stroke="#ffffff55" stroke-width="4"/>` : legs;
}
function shoesSVG(kind, c) {
  if (kind === 'boots' || kind === 'rainboots') return `<path d="M100,352 L138,352 L140,384 L92,384 Q90,374 100,370 Z M162,352 L200,352 L208,370 Q210,384 196,384 L160,384 Z" fill="${kind === 'rainboots' ? c : '#7c4a21'}"/>`;
  if (kind === 'sandals') return `<path d="M96,378 L140,378 L140,386 L94,386 Z M160,378 L204,378 L206,386 L160,386 Z" fill="${c}"/><path d="M110,372 l10,8 l10,-8 M170,372 l10,8 l10,-8" stroke="${c}" stroke-width="3" fill="none"/>`;
  return `<path d="M96,368 L140,368 L142,386 L88,386 Q86,374 96,368 Z M160,368 L204,368 Q214,374 212,386 L158,386 Z" fill="${c}"/><path d="M92,382 h50 M158,382 h54" stroke="#fff" stroke-width="3"/>`;
}
function accessory(id, back) {
  const A = {
    cape: back ? `<path d="M104,198 Q150,190 196,198 L236,352 Q150,370 64,352 Z" fill="#dc2626"/>` : '',
    bracelet: `<g fill="#f472b6"><circle cx="62" cy="292" r="3"/><circle cx="68" cy="294" r="3" fill="#60a5fa"/><circle cx="74" cy="292" r="3" fill="#facc15"/></g>`,
    goldbracelet: `<rect x="222" y="288" width="20" height="5" rx="2.5" fill="#eab308"/>`,
    necklace: `<path d="M120,200 Q150,232 180,200" fill="none" stroke="#fff" stroke-width="5" stroke-dasharray="1 7" stroke-linecap="round"/>`,
    heartnecklace: `<path d="M122,200 Q150,226 178,200" fill="none" stroke="#eab308" stroke-width="2"/><path d="M150,226 l-7,-7 a4,4 0 0 1 7,-5 a4,4 0 0 1 7,5 Z" fill="#ef4444"/>`,
    earrings: `<circle cx="86" cy="146" r="4" fill="#60a5fa"/><circle cx="214" cy="146" r="4" fill="#60a5fa"/>`,
    hoops: `<circle cx="86" cy="152" r="8" fill="none" stroke="#eab308" stroke-width="3"/><circle cx="214" cy="152" r="8" fill="none" stroke="#eab308" stroke-width="3"/>`,
    ring: `<circle cx="232" cy="306" r="4" fill="none" stroke="#eab308" stroke-width="2.5"/><circle cx="232" cy="302" r="2" fill="#93c5fd"/>`,
    bow: `<path d="M176,64 l-16,-10 v20 Z M176,64 l16,-10 v20 Z" fill="#f472b6"/><circle cx="176" cy="64" r="5" fill="#ec4899"/>`,
    headband: `<path d="M88,96 Q150,50 212,96" fill="none" stroke="#a855f7" stroke-width="8" stroke-linecap="round"/>`,
    crown: `<path d="M110,66 L116,30 L132,52 L150,24 L168,52 L184,30 L190,66 Z" fill="#facc15" stroke="#eab308" stroke-width="2"/><circle cx="150" cy="44" r="5" fill="#ef4444"/>`,
    tiara: `<path d="M110,74 Q150,40 190,74" fill="none" stroke="#e5e7eb" stroke-width="5"/><path d="M150,46 l6,10 l-6,10 l-6,-10 Z" fill="#93c5fd"/><circle cx="128" cy="58" r="3" fill="#f9a8d4"/><circle cx="172" cy="58" r="3" fill="#f9a8d4"/>`,
    flowers: [0, 1, 2, 3, 4, 5].map((i) => `<circle cx="${100 + i * 20}" cy="${76 - Math.sin((i / 5) * Math.PI) * 18}" r="8" fill="${['#f472b6', '#facc15', '#60a5fa'][i % 3]}"/>`).join(''),
    cap: `<path d="M92,96 C92,48 208,48 208,96 Z" fill="#ef4444"/><path d="M180,92 L246,98 L206,104 Z" fill="#b91c1c"/>`,
    wizard: `<path d="M90,90 L150,0 L210,90 Z" fill="#6d28d9"/><path d="M80,90 h140" stroke="#4c1d95" stroke-width="10" stroke-linecap="round"/><text x="140" y="60" font-size="18">⭐</text>`,
    glasses: `<g fill="none" stroke="#1f2937" stroke-width="3.5"><circle cx="125" cy="118" r="15"/><circle cx="175" cy="118" r="15"/><path d="M140,118 h20"/></g>`,
    sunglasses: `<g fill="#111827"><rect x="106" y="106" width="38" height="24" rx="10"/><rect x="156" y="106" width="38" height="24" rx="10"/></g><path d="M144,114 h12" stroke="#111827" stroke-width="4"/>`,
    wand: `<path d="M236,304 L270,240" stroke="#a16207" stroke-width="5" stroke-linecap="round"/><text x="258" y="248" font-size="26">⭐</text>`,
    bag: `<path d="M50,300 q18,-30 36,0" fill="none" stroke="#7c3aed" stroke-width="4"/><rect x="44" y="298" width="48" height="36" rx="8" fill="#a855f7"/>`,
  };
  if (back) return id === 'cape' ? A.cape : '';
  return id === 'cape' ? '' : A[id] || '';
}
export function personSVG(o, id = 'p') {
  o = { ...DEFAULT, ...o };
  const skin = SKIN[o.skin] || SKIN[1];
  const hair = HAIR_COLORS[o.hairColor] || HAIR_COLORS.brown;
  const [hairBack, hairFront] = hairShapes(o.hair, hair);
  const e = ears(o.ears, skin, hair === 'url(#rainbow)' ? '#a855f7' : hair);
  const acc = o.acc || [];
  const cheeks = (o.cheeks === 'blush' || o.cheeks === 'both' ? `<ellipse cx="112" cy="146" rx="10" ry="6" fill="#fb7185" opacity=".45"/><ellipse cx="188" cy="146" rx="10" ry="6" fill="#fb7185" opacity=".45"/>` : '') +
    (o.cheeks === 'freckles' || o.cheeks === 'both' ? [[108, 138], [116, 144], [104, 146], [192, 138], [184, 144], [196, 146]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8" fill="#92400e" opacity=".7"/>`).join('') : '');
  const brows = { normal: 'M113,100 q12,-6 24,0 M163,100 q12,-6 24,0', thick: 'M112,100 h26 M162,100 h26', raised: 'M113,94 q12,-10 24,0 M163,94 q12,-10 24,0' }[o.brows];
  const nose = { dot: `<circle cx="150" cy="140" r="3" fill="#00000040"/>`, button: `<ellipse cx="150" cy="140" rx="6" ry="4.5" fill="#00000026"/>`, pointy: `<path d="M150,128 L142,146 L156,146" fill="none" stroke="#00000050" stroke-width="3" stroke-linejoin="round"/>` }[o.nose] || '';
  return `<svg viewBox="0 0 300 400" class="dress-svg" role="img" aria-label="Dress up picture">
    <defs><linearGradient id="rainbow" x1="0" x2="1"><stop offset="0" stop-color="#ef4444"/><stop offset=".25" stop-color="#facc15"/><stop offset=".5" stop-color="#22c55e"/><stop offset=".75" stop-color="#3b82f6"/><stop offset="1" stop-color="#a855f7"/></linearGradient></defs>
    ${background(o.bg)}
    ${acc.map((a) => accessory(a, true)).join('')}
    ${hairBack}
    <rect x="136" y="180" width="28" height="26" fill="${skin}"/>
    ${bottomSVG(o.bottom, CLOTH[o.bottomColor] || CLOTH.denim, o.top, skin)}
    ${topSVG(o.top, CLOTH[o.topColor] || CLOTH.blue, skin)}
    ${shoesSVG(o.shoes, CLOTH[o.shoeColor] || CLOTH.white)}
    ${e.side}
    ${faceShape(o.face, skin)}
    ${e.top}
    ${cheeks}
    ${eyesSVG(o.eyes, o.eyeColor)}
    ${brows ? `<path d="${brows}" stroke="${hair === 'url(#rainbow)' ? '#6b21a8' : hair}" stroke-width="${o.brows === 'thick' ? 6 : 3.5}" fill="none" stroke-linecap="round"/>` : ''}
    ${nose}
    ${mouthSVG(o.mouth)}
    ${hairFront}
    ${acc.map((a) => accessory(a, false)).join('')}
  </svg>`;
}

export function dressUpGame(k) {
  const { app, esc, say, chime, celebrate, listen } = k;
  return function dressUp(kid) {
    const KEY = `stickerBoard.dressup.${kid.id}`;
    const load = () => {
      try {
        return JSON.parse(localStorage.getItem(KEY) || '{}');
      } catch {
        return {};
      }
    };
    const store = (v) => {
      try {
        localStorage.setItem(KEY, JSON.stringify(v));
      } catch {}
    };
    let saved = load(); // { me, wardrobe: [] }
    let look = null;
    let who = null; // 'me' or 'friend'
    let tab = 0;

    const optionButtons = (field) => {
      if (field === 'skin') return SKIN.map((c, i) => `<button class="swatch-btn${look.skin === i ? ' on' : ''}" data-set="skin" data-val="${i}" style="background:${c}" aria-label="Skin ${i + 1}"></button>`).join('');
      const colors = { eyeColor: EYE_COLORS, hairColor: HAIR_COLORS, topColor: CLOTH, bottomColor: CLOTH, shoeColor: CLOTH }[field];
      if (colors)
        return Object.entries(colors)
          .map(([id, c]) => `<button class="swatch-btn${look[field] === id ? ' on' : ''}" data-set="${field}" data-val="${id}" data-say="${id}" style="background:${c === 'url(#rainbow)' ? 'linear-gradient(90deg,#ef4444,#facc15,#22c55e,#3b82f6,#a855f7)' : c}" aria-label="${id}"></button>`)
          .join('');
      return OPTIONS[field]
        .map(([id, emoji, name]) => {
          const on = field === 'acc' ? (look.acc || []).includes(id) : look[field] === id;
          return `<button class="opt-btn${on ? ' on' : ''}" data-set="${field}" data-val="${id}" data-say="${esc(name)}"><span>${emoji}</span><small>${esc(name)}</small></button>`;
        })
        .join('');
    };
    // Redraw, keeping the page and the options list scrolled where they were (except when changing tab).
    let drawnTab = null;
    function draw() {
      const pane = app.querySelector('.dress-options');
      const paneTop = drawnTab === tab ? pane?.scrollTop || 0 : 0;
      const pageY = window.scrollY;
      paint();
      drawnTab = look ? tab : null;
      const after = app.querySelector('.dress-options');
      if (after) after.scrollTop = paneTop;
      window.scrollTo(0, pageY);
    }
    function paint() {
      if (!look) {
        app.innerHTML = k.soloShell(kid, '👗 Dress up', `<div class="dress-start">
          <div class="fun-tiles big">
            <button class="fun-tile" data-start="me"><span class="fun-emoji">🙋</span><span>Me!</span></button>
            <button class="fun-tile" data-start="friend"><span class="fun-emoji">🧑‍🤝‍🧑</span><span>A new friend</span></button>
            <button class="fun-tile" data-start="surprise"><span class="fun-emoji">🎲</span><span>Surprise me</span></button>
          </div>
          ${saved.wardrobe?.length ? `<h2 class="fun-h">📸 My wardrobe</h2><div class="wardrobe">${saved.wardrobe.map((w, i) => `<button class="wardrobe-item" data-open="${i}">${personSVG(w)}</button>`).join('')}</div>` : ''}
        </div>`);
        return;
      }
      app.innerHTML = k.soloShell(kid, who === 'me' ? `👗 ${esc(kid.name)}` : '👗 Dress up', `<div class="dress-up">
        <div class="dress-preview">${personSVG(look)}</div>
        <div class="dress-panel">
          <div class="dress-tabs">${TABS.map(([e, label], i) => `<button class="btn small${i === tab ? '' : ' ghost'}" data-tab="${i}">${e} ${label}</button>`).join('')}</div>
          <div class="dress-options">${TABS[tab][2].map(([field, label]) => `<h3>${esc(label)}</h3><div class="opt-row">${optionButtons(field)}</div>`).join('')}</div>
          <div class="row">
            <button class="btn ghost" data-surprise>🎲 Surprise</button>
            <button class="btn go" data-save>📸 Save</button>
            <button class="btn ghost" data-back>🏠 Start</button>
          </div>
        </div>
      </div>`);
    }
    function remember() {
      if (who === 'me') {
        saved.me = look;
        store(saved);
      }
    }
    draw();
    later0(() => say('Dress up! Who are we dressing today?'));
    function later0(fn) {
      setTimeout(fn, 250);
    }
    listen((e) => {
      const st = e.target.closest('[data-start]');
      if (st) {
        who = st.dataset.start === 'me' ? 'me' : 'friend';
        look = st.dataset.start === 'me' ? { ...DEFAULT, ...(saved.me || {}) } : st.dataset.start === 'surprise' ? surprise() : { ...DEFAULT, skin: Math.floor(Math.random() * SKIN.length) };
        tab = 0;
        chime([660, 880]);
        say(who === 'me' ? `Let's make ${kid.name}!` : 'Let’s make a friend!');
        return draw();
      }
      const op = e.target.closest('[data-open]');
      if (op) {
        look = { ...saved.wardrobe[Number(op.dataset.open)] };
        who = 'friend';
        return draw();
      }
      const t = e.target.closest('[data-tab]');
      if (t) return ((tab = Number(t.dataset.tab)), draw());
      const set = e.target.closest('[data-set]');
      if (set) {
        const f = set.dataset.set;
        const v = set.dataset.val;
        if (f === 'acc') {
          const acc = new Set(look.acc || []);
          acc.has(v) ? acc.delete(v) : acc.add(v);
          look.acc = [...acc];
        } else look[f] = f === 'skin' ? Number(v) : v;
        if (set.dataset.say) say(set.dataset.say);
        chime([600 + Math.random() * 300]);
        remember();
        // Update just the picture and this row's highlight, so the list stays where it was scrolled.
        const preview = app.querySelector('.dress-preview');
        if (preview) preview.innerHTML = personSVG(look);
        set.closest('.opt-row')?.querySelectorAll('[data-set]').forEach((b) => {
          b.classList.toggle('on', f === 'acc' ? look.acc.includes(b.dataset.val) : String(look[f]) === b.dataset.val);
        });
        return;
      }
      if (e.target.closest('[data-surprise]')) {
        look = surprise();
        remember();
        say('Surprise!');
        chime([523, 784, 1046]);
        return draw();
      }
      if (e.target.closest('[data-save]')) {
        saved.wardrobe = [{ ...look }, ...(saved.wardrobe || [])].slice(0, 12);
        store(saved);
        celebrate('📸', 16);
        say('Saved to your wardrobe!');
        return;
      }
      if (e.target.closest('[data-back]')) {
        look = null;
        return draw();
      }
    });
  };
}
