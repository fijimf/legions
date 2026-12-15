// Unit artwork.  Every unit is drawn from above as a block of little figures on
// a coloured movement tray: ranks of shields for the legions, a ragged mass for
// warbands, loose swarms for skirmishers and horse archers.  Figures disappear
// as the unit loses strength, so the state of an army can be read at a glance.

import { R, rng, hashStr, facingRot } from './hex.js';

export const SIDES = {
  rome:     { tray: '#a8222b', dark: '#560d12', trim: '#f2c75c', ink: '#fff3d6', name: 'crimson' },
  carthage: { tray: '#41349a', dark: '#1b144e', trim: '#f4ecd8', ink: '#f3efff', name: 'indigo' },
  germans:  { tray: '#2a5688', dark: '#0f2440', trim: '#e9c768', ink: '#eef4fb', name: 'woad blue' },
  parthia:  { tray: '#12787f', dark: '#06383c', trim: '#f6c04e', ink: '#e8fbfb', name: 'teal' },
};

const HORSES = ['#5b3a21', '#3a2718', '#7a5230', '#8c6b45', '#2b2420', '#a58a68', '#6b4a2e'];
const SKIN = '#c99a6b';

// kind: block | mob | skirm | cav | lcav | train
const LOOKS = {
  legion:          { kind: 'block', shield: 'scutum', cols: ['#a3262b'], boss: '#e6bb58', helm: '#c8a25a', crest: '#7a1418' },
  socii:           { kind: 'block', shield: 'scutum', cols: ['#8c3a2a', '#9a4a2c'], boss: '#d8d2c0', helm: '#b99658' },
  legion_late:     { kind: 'block', shield: 'scutum', cols: ['#a3262b'], boss: '#e6bb58', helm: '#b9b3a6', wings: true },
  legion_imperial: { kind: 'block', shield: 'rect', cols: ['#a3262b'], boss: '#e6bb58', helm: '#b9b3a6', wings: true },
  auxilia:         { kind: 'block', shield: 'oval', cols: ['#2f6b4f', '#2c5f7a'], boss: '#d8d2c0', helm: '#b9b3a6', files: 5 },
  african:         { kind: 'block', shield: 'oval', cols: ['#ece4d2'], boss: '#6a3fa0', helm: '#c8a25a', crest: '#6a3fa0' },
  iberian:         { kind: 'block', shield: 'oval', cols: ['#ece4d2', '#e3d9c0'], boss: '#a3262b', helm: '#4a3a2a', stripe: '#a3262b', files: 5 },
  gaul:            { kind: 'mob', shield: 'oval', cols: ['#3f6b4a', '#b5492c', '#d2b04c', '#3d5a8a', '#7d3f6e'], boss: '#d9cfae', hair: ['#d8c27a', '#b98a4a', '#e3d6a0'] },
  german:          { kind: 'mob', shield: 'hex', cols: ['#2f4f7a', '#1f2a36', '#b08a3a', '#6b2f2a', '#3d5a44'], boss: '#cfc7a8', hair: ['#c9a85a', '#8a5a34', '#d9c890', '#6b4a30'] },
  velites:         { kind: 'skirm', tunic: '#a3262b', shield: '#c9a25a', weapon: 'javelin', head: '#8a7a5a' },
  velites_late:    { kind: 'skirm', tunic: '#b7b0a0', shield: '#a3262b', weapon: 'javelin', head: '#b9b3a6' },
  libyan_light:    { kind: 'skirm', tunic: '#e6dcc4', shield: '#6a3fa0', weapon: 'javelin', head: '#3a2a1e' },
  balearic:        { kind: 'skirm', tunic: '#cdb58a', shield: null, weapon: 'sling', head: '#3a2a1e' },
  german_light:    { kind: 'skirm', tunic: '#5a4630', shield: '#2f4f7a', weapon: 'javelin', head: '#c9a85a' },
  sagittarii:      { kind: 'skirm', tunic: '#3f6b4a', shield: null, weapon: 'bow', head: '#b9b3a6' },
  equites:         { kind: 'cav', rider: '#a3262b', shield: '#e6bb58', helm: '#c8a25a' },
  equites_late:    { kind: 'cav', rider: '#a3262b', shield: '#a3262b', helm: '#b9b3a6' },
  ala:             { kind: 'cav', rider: '#2f6b4f', shield: '#2c5f7a', helm: '#b9b3a6' },
  gallic_horse_rome: { kind: 'cav', rider: '#3d5a8a', shield: '#d2b04c', helm: '#d8c27a', cloak: ['#3d5a8a', '#b5492c', '#3f6b4a'] },
  iberian_horse:   { kind: 'cav', rider: '#ece4d2', shield: '#a3262b', helm: '#4a3a2a' },
  gallic_horse:    { kind: 'cav', rider: '#3f6b4a', shield: '#d2b04c', helm: '#d8c27a', cloak: ['#3f6b4a', '#b5492c', '#3d5a8a', '#7d3f6e'] },
  german_horse:    { kind: 'cav', rider: '#3d5a44', shield: '#2f4f7a', helm: '#c9a85a', cloak: ['#3d5a44', '#5a4630', '#1f2a36'] },
  numidian:        { kind: 'lcav', rider: '#d9c9a2', shield: '#8a5a34', helm: '#3a2a1e', weapon: 'javelin' },
  horse_archer:    { kind: 'lcav', rider: '#1e8f96', shield: null, helm: '#e6c04a', weapon: 'bow', cloak: ['#1e8f96', '#e0a030', '#b5492c', '#e8e0c8', '#2f6b8a'] },
  cataphract:      { kind: 'cav', rider: '#c9b56a', shield: null, helm: '#e6c04a', armour: true, lance: true },
  camels:          { kind: 'train', item: 'camel' },
  baggage:         { kind: 'train', item: 'wagon' },
};
const FALLBACK = { HI: 'legion', MI: 'auxilia', WB: 'gaul', SK: 'velites', SL: 'balearic', AR: 'sagittarii', HC: 'equites', LC: 'numidian', HA: 'horse_archer', CT: 'cataphract', CM: 'camels', BG: 'baggage' };
const lookOf = u => LOOKS[u.look] || LOOKS[FALLBACK[u.type]] || LOOKS.legion;

export const TRAY_W = R * 1.44, TRAY_H = R * 1.0;
const cache = new Map();
const SPR = 2;                                  // sprite oversampling

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = v => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k))));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
function rr(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// ---- the base each unit stands on: its outline says what kind of troops they are
//   block  a drilled rectangle        mob   a warband bulging forward
//   cav    a cavalry wedge            open  a loose oval of skirmishers
//   train  a rounded square of beasts and wagons
export const kindOf = u => { const k = lookOf(u).kind; return k === 'skirm' || k === 'lcav' ? 'open' : k; };
export function trayPath(g, kind, grow = 0) {
  const W = TRAY_W + grow * 2, H = TRAY_H + grow * 2, w = W / 2, h = H / 2;
  if (kind === 'cav') {
    g.beginPath(); g.moveTo(0, -h - 8); g.lineTo(w, -h * 0.22); g.lineTo(w, h); g.lineTo(0, h - 9); g.lineTo(-w, h); g.lineTo(-w, -h * 0.22); g.closePath();
  } else if (kind === 'mob') {
    g.beginPath(); g.moveTo(-w, h - 4); g.lineTo(-w, -h * 0.45);
    g.bezierCurveTo(-w * 0.55, -h - 2, -w * 0.2, -h - 7, 0, -h - 7); g.bezierCurveTo(w * 0.2, -h - 7, w * 0.55, -h - 2, w, -h * 0.45);
    g.lineTo(w, h - 4); g.quadraticCurveTo(w * 0.5, h + 3, 0, h - 2); g.quadraticCurveTo(-w * 0.5, h + 3, -w, h - 4); g.closePath();
  } else rr(g, -w, -h, W, H, kind === 'open' ? H * 0.46 : kind === 'train' ? 13 : 6);
}

// ---- class emblems: one bold device per troop type, readable from across the field
// Close-order troops carry a light device on their army's colour; open-order
// troops reverse it; cataphracts are picked out in gold.
const EMBLEMS = {
  HI: ['scutum', 'dark'], MI: ['spear', 'dark'], WB: ['swords', 'dark'],
  SK: ['javelins', 'light'], SL: ['sling', 'light'], AR: ['bow', 'light'],
  HC: ['horse', 'dark'], LC: ['horse', 'light'], HA: ['horsebow', 'light'], CT: ['horse', 'gold'],
  CM: ['camel', 'plain'], BG: ['wheel', 'plain'],
};
function horseHead(g) {
  g.beginPath(); g.moveTo(0.75, 0.95); g.lineTo(-0.15, 0.95); g.quadraticCurveTo(-0.02, 0.45, -0.3, 0.2); g.lineTo(-0.7, 0.44);
  g.quadraticCurveTo(-1.0, 0.32, -0.9, 0.04); g.lineTo(-0.44, -0.55); g.lineTo(-0.38, -1.0); g.lineTo(-0.08, -0.64);
  g.quadraticCurveTo(0.62, -0.55, 0.8, 0.2); g.quadraticCurveTo(0.86, 0.6, 0.75, 0.95); g.closePath();
}
function device(g, icon, ink, bg) {            // drawn in a box from -1 to 1
  const line = (x0, y0, x1, y1, w, col = ink) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  const dot = (x, y, r, col = ink) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const head = (x, y, ang, s) => { g.save(); g.translate(x, y); g.rotate(ang); g.fillStyle = ink; g.beginPath(); g.moveTo(0, -s * 1.5); g.lineTo(s * 0.62, s * 0.3); g.lineTo(-s * 0.62, s * 0.3); g.closePath(); g.fill(); g.restore(); };
  g.lineCap = 'round'; g.lineJoin = 'round';
  if (icon === 'scutum') {
    g.fillStyle = ink; rr(g, -0.6, -0.9, 1.2, 1.8, 0.34); g.fill();
    line(0, -0.62, 0, 0.62, 0.11, bg); line(-0.36, 0, 0.36, 0, 0.11, bg); dot(0, 0, 0.25, bg); dot(0, 0, 0.11);
  } else if (icon === 'spear') {
    line(0.6, 0.95, 0.6, -0.6, 0.14); head(0.6, -0.7, 0, 0.3);
    g.fillStyle = ink; g.beginPath(); g.ellipse(-0.18, 0.08, 0.56, 0.8, 0, 0, 7); g.fill(); dot(-0.18, 0.08, 0.2, bg);
  } else if (icon === 'swords') {
    for (const k of [-1, 1]) { g.save(); g.scale(k, 1); g.rotate(0.72);
      line(0, 0.98, 0, -0.78, 0.2); head(0, -0.72, 0, 0.2); line(-0.34, 0.52, 0.34, 0.52, 0.15); dot(0, 1.02, 0.14); g.restore(); }
  } else if (icon === 'javelins') {
    for (const a of [-0.5, 0, 0.5]) { g.save(); g.translate(0, 0.95); g.rotate(a); line(0, 0, 0, -1.5, 0.13); head(0, -1.52, 0, 0.24); g.restore(); }
  } else if (icon === 'sling') {
    g.strokeStyle = ink; g.lineWidth = 0.14; g.beginPath(); g.moveTo(0, 0.95); g.bezierCurveTo(-1.05, 0.3, -0.8, -0.75, 0, -0.62); g.bezierCurveTo(0.8, -0.75, 1.05, 0.3, 0, 0.95); g.stroke();
    dot(0, -0.6, 0.3); dot(0, 0.95, 0.12);
  } else if (icon === 'bow') {
    g.strokeStyle = ink; g.lineWidth = 0.17; g.beginPath(); g.moveTo(0.2, -0.95); g.quadraticCurveTo(-1.25, 0, 0.2, 0.95); g.stroke();
    line(0.2, -0.95, 0.2, 0.95, 0.07); line(-0.5, 0, 0.72, 0, 0.12); head(0.8, 0, Math.PI / 2, 0.24);
  } else if (icon === 'horse' || icon === 'horsebow') {
    if (icon === 'horsebow') { g.save(); g.translate(-0.12, 0.06); g.scale(0.9, 0.9); }
    g.fillStyle = ink; horseHead(g); g.fill(); dot(-0.4, -0.14, 0.085, bg);
    line(0.1, -0.5, 0.52, 0.2, 0.07, bg);                                   // the mane
    if (icon === 'horsebow') { g.restore();
      const arc = () => { g.beginPath(); g.moveTo(0.42, -0.98); g.quadraticCurveTo(1.42, -0.1, 0.52, 0.82); g.stroke(); };
      g.strokeStyle = bg; g.lineWidth = 0.36; arc(); g.strokeStyle = ink; g.lineWidth = 0.15; arc(); line(0.42, -0.98, 0.52, 0.82, 0.06); }
  } else if (icon === 'camel') {
    g.strokeStyle = ink; g.lineWidth = 0.13;
    for (const x of [-0.42, -0.24, 0.38, 0.56]) line(x, 0.1, x, 0.92, 0.13);
    g.fillStyle = ink; g.beginPath(); g.ellipse(0.08, 0.08, 0.62, 0.32, 0, 0, 7); g.fill(); dot(0.12, -0.26, 0.3);
    line(-0.42, 0.0, -0.72, -0.62, 0.17); g.beginPath(); g.ellipse(-0.84, -0.68, 0.2, 0.11, -0.2, 0, 7); g.fill();
  } else if (icon === 'wheel') {
    g.strokeStyle = ink; g.lineWidth = 0.17; g.beginPath(); g.arc(0, 0, 0.78, 0, 7); g.stroke();
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4; line(Math.cos(a) * 0.74, Math.sin(a) * 0.74, -Math.cos(a) * 0.74, -Math.sin(a) * 0.74, 0.1); }
    dot(0, 0, 0.2);
  }
}
const embCache = new Map();
function emblemSprite(type, pal, routed) {
  const key = type + pal + (routed ? 'r' : '');
  let cv = embCache.get(key);
  if (!cv) {
    const S = SIDES[pal] || SIDES.rome, [icon, style] = EMBLEMS[type] || EMBLEMS.HI, N = 128, rad = N / 2 - 8;
    cv = document.createElement('canvas'); cv.width = cv.height = N;
    const g = cv.getContext('2d'); g.translate(N / 2, N / 2);
    let bg = S.dark, bg2 = S.tray, ink = '#fff4d6', ring = S.trim;
    if (style === 'light') { bg = '#e9dcbb'; bg2 = '#fbf3dc'; ink = S.dark; ring = S.tray; }
    if (style === 'gold') { ink = '#ffd768'; ring = '#ffd768'; }
    if (style === 'plain') { bg = '#4d3f2c'; bg2 = '#7a664a'; ink = '#f3e7c8'; ring = '#d9c391'; }
    if (routed) { bg = '#4b4741'; bg2 = '#77716a'; ink = '#eeeae0'; ring = '#d9d5ca'; }
    g.fillStyle = 'rgba(12,8,4,.9)'; g.beginPath(); g.arc(0, 0, rad + 6, 0, 7); g.fill();
    const gr = g.createLinearGradient(0, -rad, 0, rad); gr.addColorStop(0, bg2); gr.addColorStop(1, bg);
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rad + 1, 0, 7); g.fill();
    g.strokeStyle = ring; g.lineWidth = style === 'light' ? 8 : 5.5; g.beginPath(); g.arc(0, 0, rad - (style === 'light' ? 3 : 2), 0, 7); g.stroke();
    if (style === 'gold') { g.lineWidth = 2.2; g.beginPath(); g.arc(0, 0, rad - 10, 0, 7); g.stroke(); }
    const k = rad * (style === 'gold' ? 0.56 : 0.62); g.scale(k, k);
    device(g, icon, ink, style === 'light' ? bg2 : bg);
    embCache.set(key, cv);
  }
  return cv;
}
export function drawEmblem(g, type, pal, x, y, r, routed) { g.drawImage(emblemSprite(type, pal, routed), x - r, y - r, r * 2, r * 2); }
export function paintEmblem(cv, type, pal) { const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); g.imageSmoothingQuality = 'high'; drawEmblem(g, type, pal, cv.width / 2, cv.height / 2, Math.min(cv.width, cv.height) / 2); }

// ---- figures (all drawn facing "up") --------------------------------------
function shieldShape(g, kind, x, y, w, h) {
  g.beginPath();
  if (kind === 'scutum') { const r = w * 0.34; g.moveTo(x - w / 2 + r, y - h / 2); g.arcTo(x + w / 2, y - h / 2, x + w / 2, y + h / 2, r); g.arcTo(x + w / 2, y + h / 2, x - w / 2, y + h / 2, r); g.arcTo(x - w / 2, y + h / 2, x - w / 2, y - h / 2, r); g.arcTo(x - w / 2, y - h / 2, x + w / 2, y - h / 2, r); }
  else if (kind === 'rect') g.rect(x - w / 2, y - h / 2, w, h);
  else if (kind === 'hex') { for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + Math.PI / 6; const px = x + Math.cos(a) * w * 0.56, py = y + Math.sin(a) * h * 0.6; i ? g.lineTo(px, py) : g.moveTo(px, py); } }
  else g.ellipse(x, y, w / 2, h / 2, 0, 0, 7);
  g.closePath();
}

function footman(g, x, y, s, L, rnd, roof) {
  const col = L.cols[Math.floor(rnd() * L.cols.length)];
  if (!roof) {                                  // head and shoulders behind the shield
    g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.ellipse(x + s * 0.08, y + s * 0.3, s * 0.36, s * 0.26, 0, 0, 7); g.fill();
    g.fillStyle = L.hair ? SKIN : shade(col, -0.35); g.beginPath(); g.ellipse(x, y + s * 0.2, s * 0.34, s * 0.2, 0, 0, 7); g.fill();
    g.fillStyle = L.hair ? L.hair[Math.floor(rnd() * L.hair.length)] : L.helm;
    g.beginPath(); g.arc(x, y + s * 0.2, s * 0.19, 0, 7); g.fill();
    if (L.crest) { g.fillStyle = L.crest; g.fillRect(x - s * 0.05, y + s * 0.06, s * 0.1, s * 0.3); }
  }
  const w = s * (roof ? 0.96 : 0.82), h = s * (roof ? 0.96 : 0.6), sy = roof ? y : y - s * 0.16;
  shieldShape(g, roof ? 'rect' : L.shield, x, sy, w, h);
  const gr = g.createLinearGradient(x - w / 2, sy - h / 2, x + w / 2, sy + h / 2);
  gr.addColorStop(0, shade(col, 0.22)); gr.addColorStop(1, shade(col, -0.25));
  g.fillStyle = gr; g.fill();
  g.strokeStyle = 'rgba(20,10,5,.6)'; g.lineWidth = s * 0.07; g.stroke();
  if (L.stripe) { g.strokeStyle = L.stripe; g.lineWidth = s * 0.1; g.beginPath(); g.moveTo(x, sy - h * 0.42); g.lineTo(x, sy + h * 0.42); g.stroke(); }
  if (L.wings && !roof) { g.strokeStyle = L.boss; g.lineWidth = s * 0.07; g.beginPath(); g.moveTo(x - w * 0.36, sy); g.lineTo(x + w * 0.36, sy); g.stroke(); }
  g.fillStyle = L.boss; g.beginPath(); g.arc(x, sy, s * 0.11, 0, 7); g.fill();
}

function skirmisher(g, x, y, s, L, rnd) {
  g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.ellipse(x + s * 0.1, y + s * 0.14, s * 0.34, s * 0.26, 0, 0, 7); g.fill();
  g.fillStyle = L.tunic; g.beginPath(); g.ellipse(x, y, s * 0.36, s * 0.24, 0, 0, 7); g.fill();
  g.strokeStyle = 'rgba(20,10,5,.5)'; g.lineWidth = s * 0.06; g.stroke();
  g.fillStyle = L.head; g.beginPath(); g.arc(x, y, s * 0.17, 0, 7); g.fill();
  if (L.shield) { g.fillStyle = L.shield; g.beginPath(); g.arc(x - s * 0.34, y - s * 0.12, s * 0.2, 0, 7); g.fill(); g.strokeStyle = 'rgba(20,10,5,.55)'; g.stroke(); }
  g.strokeStyle = '#2e2216'; g.lineWidth = s * 0.07; g.lineCap = 'round';
  if (L.weapon === 'javelin') { g.beginPath(); g.moveTo(x + s * 0.3, y + s * 0.3); g.lineTo(x + s * 0.3, y - s * 0.75); g.stroke(); }
  else if (L.weapon === 'bow') { g.beginPath(); g.arc(x, y - s * 0.12, s * 0.42, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
  else if (L.weapon === 'sling') { g.beginPath(); g.arc(x + s * 0.34, y - s * 0.1, s * 0.24, 0, 5); g.stroke(); }
}

function horse(g, x, y, s, L, rnd) {
  const coat = L.armour ? '#8f8b7c' : HORSES[Math.floor(rnd() * HORSES.length)];
  g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(x + s * 0.12, y + s * 0.16, s * 0.36, s * 0.78, 0, 0, 7); g.fill();
  g.strokeStyle = shade(coat, -0.5); g.lineWidth = s * 0.1; g.lineCap = 'round';      // tail
  g.beginPath(); g.moveTo(x, y + s * 0.7); g.lineTo(x + (rnd() - 0.5) * s * 0.3, y + s * 1.02); g.stroke();
  const gr = g.createLinearGradient(x - s * 0.3, y, x + s * 0.3, y);
  gr.addColorStop(0, shade(coat, 0.2)); gr.addColorStop(1, shade(coat, -0.3));
  g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, s * 0.3, s * 0.74, 0, 0, 7); g.fill();
  g.strokeStyle = 'rgba(15,8,4,.6)'; g.lineWidth = s * 0.05; g.stroke();
  g.fillStyle = shade(coat, L.armour ? 0.1 : -0.12);                                     // neck and head
  g.beginPath(); g.ellipse(x, y - s * 0.82, s * 0.15, s * 0.3, 0, 0, 7); g.fill(); g.stroke();
  if (L.armour) {                                                                       // scale barding
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = s * 0.04;
    for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(x - s * 0.26, y + k * s * 0.22); g.lineTo(x + s * 0.26, y + k * s * 0.22); g.stroke(); }
    g.strokeStyle = '#e6c04a'; g.lineWidth = s * 0.06; g.beginPath(); g.ellipse(x, y, s * 0.3, s * 0.74, 0, 0, 7); g.stroke();
  }
  const cloak = L.cloak ? L.cloak[Math.floor(rnd() * L.cloak.length)] : L.rider;
  g.fillStyle = cloak; g.beginPath(); g.ellipse(x, y + s * 0.05, s * 0.28, s * 0.22, 0, 0, 7); g.fill();
  g.strokeStyle = 'rgba(15,8,4,.55)'; g.lineWidth = s * 0.05; g.stroke();
  g.fillStyle = L.helm; g.beginPath(); g.arc(x, y + s * 0.02, s * 0.14, 0, 7); g.fill();
  if (L.shield) { g.fillStyle = L.shield; g.beginPath(); g.ellipse(x - s * 0.3, y, s * 0.12, s * 0.2, 0, 0, 7); g.fill(); g.stroke(); }
  g.strokeStyle = '#2e2216'; g.lineWidth = s * 0.06;
  if (L.lance) { g.strokeStyle = '#d9d2bb'; g.lineWidth = s * 0.07; g.beginPath(); g.moveTo(x + s * 0.24, y + s * 0.5); g.lineTo(x + s * 0.24, y - s * 1.5); g.stroke(); }
  else if (L.weapon === 'bow') { g.beginPath(); g.arc(x + s * 0.02, y - s * 0.1, s * 0.34, Math.PI * 1.2, Math.PI * 1.8); g.stroke(); }
  else if (L.weapon === 'javelin') { g.beginPath(); g.moveTo(x + s * 0.28, y + s * 0.3); g.lineTo(x + s * 0.28, y - s * 0.6); g.stroke(); }
}

function camel(g, x, y, s, rnd) {
  g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.ellipse(x + s * 0.12, y + s * 0.15, s * 0.42, s * 0.8, 0, 0, 7); g.fill();
  g.fillStyle = '#c6a36a'; g.beginPath(); g.ellipse(x, y, s * 0.32, s * 0.76, 0, 0, 7); g.fill();
  g.strokeStyle = 'rgba(40,24,8,.6)'; g.lineWidth = s * 0.05; g.stroke();
  g.fillStyle = '#b8935c'; g.beginPath(); g.ellipse(x, y - s * 0.92, s * 0.11, s * 0.3, 0, 0, 7); g.fill(); g.stroke();
  for (const sx of [-1, 1]) {                         // panniers bristling with arrows
    g.fillStyle = ['#1e8f96', '#b5492c', '#e0a030'][Math.floor(rnd() * 3)];
    rr(g, x + sx * s * 0.2 - s * 0.16, y - s * 0.3, s * 0.32, s * 0.62, s * 0.08); g.fill(); g.stroke();
    g.strokeStyle = '#efe6c9'; g.lineWidth = s * 0.04;
    for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(x + sx * s * (0.1 + k * 0.09), y - s * 0.22); g.lineTo(x + sx * s * (0.1 + k * 0.09), y + s * 0.22); g.stroke(); }
    g.strokeStyle = 'rgba(40,24,8,.6)'; g.lineWidth = s * 0.05;
  }
}

function wagon(g, x, y, s) {
  g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(x - s * 0.4, y - s * 0.3, s * 0.95, s * 1.25);
  for (const sx of [-1, 1]) { g.fillStyle = '#6b5236'; g.beginPath(); g.ellipse(x + sx * s * 0.22, y - s * 0.95, s * 0.16, s * 0.3, 0, 0, 7); g.fill(); }
  g.fillStyle = '#5a4126'; g.fillRect(x - s * 0.48, y - s * 0.5, s * 0.96, s * 1.3);
  g.fillStyle = '#e9dfc4'; rr(g, x - s * 0.42, y - s * 0.4, s * 0.84, s * 1.1, s * 0.2); g.fill();
  g.strokeStyle = 'rgba(60,40,20,.55)'; g.lineWidth = s * 0.05; g.stroke();
  for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(x - s * 0.42, y + k * s * 0.3 + s * 0.15); g.lineTo(x + s * 0.42, y + k * s * 0.3 + s * 0.15); g.stroke(); }
}

// ---- the unit block --------------------------------------------------------
function paintBlock(g, u) {
  const L = lookOf(u), S = SIDES[u.palette] || SIDES.rome;
  const rnd = rng(hashStr(u.id + u.name));
  const open = L.kind === 'skirm' || L.kind === 'lcav' || L.kind === 'train';
  const routed = u.state === 'routed', dis = u.state === 'disordered';
  const W = TRAY_W, H = TRAY_H, K = kindOf(u);

  // the base: a dark rim, a lit face in the army's colour, and a metal edge
  g.save(); g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 6;
  trayPath(g, K, 1.6); g.fillStyle = 'rgba(14,9,5,.92)'; g.globalAlpha = open ? 0.7 : 1; g.fill(); g.restore();
  trayPath(g, K);
  const tg = g.createLinearGradient(0, -H / 2 - 6, 0, H / 2);
  const base = routed ? '#6f6a62' : S.tray;
  tg.addColorStop(0, shade(base, 0.3)); tg.addColorStop(0.45, base); tg.addColorStop(1, routed ? '#4b4741' : S.dark);
  g.globalAlpha = open ? 0.72 : 1; g.fillStyle = tg; g.fill(); g.globalAlpha = 1;
  g.save(); trayPath(g, K); g.clip();              // a sheen across the forward half
  const sh = g.createLinearGradient(0, -H / 2 - 8, 0, 0); sh.addColorStop(0, 'rgba(255,255,255,.22)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sh; g.fillRect(-W, -H, W * 2, H); g.restore();
  trayPath(g, K, -1.2);
  g.lineWidth = 2.2; g.strokeStyle = routed ? 'rgba(235,235,225,.85)' : S.trim; g.lineJoin = 'round';
  if (open || routed || dis) g.setLineDash(open ? [3, 3.2] : [7, 4]);
  g.stroke(); g.setLineDash([]);
  if (K === 'block' && !routed) {                 // the front edge
    g.fillStyle = S.trim; rr(g, -W / 2 + 5, -H / 2 - 1.8, W - 10, 4.2, 2); g.fill();
    g.beginPath(); g.moveTo(-7, -H / 2 - 1); g.lineTo(0, -H / 2 - 8.5); g.lineTo(7, -H / 2 - 1); g.closePath(); g.fill();
  }

  const frac = Math.max(0, u.steps / u.max);
  const jit = routed ? 0.55 : dis ? 0.3 : (L.kind === 'mob' ? 0.17 : 0.03);
  const place = (cols, rows, total, sx, sy, draw) => {
    const n = Math.max(1, Math.round(total * frac));
    const slots = [];
    for (let r = 0; r < rows; r++) {
      const inRow = Math.min(cols, n - r * cols); if (inRow <= 0) break;
      for (let c = 0; c < inRow; c++) {
        const x = (c - (inRow - 1) / 2) * sx + (L.kind === 'mob' || open ? (r % 2 ? sx * 0.22 : -sx * 0.1) : 0);
        const y = -H / 2 + sy * 0.62 + r * sy + (H - rows * sy) * 0.42;
        slots.push([x + (rnd() - 0.5) * sx * jit * 2, y + (rnd() - 0.5) * sy * jit * 2, rnd() - 0.5]);
      }
    }
    slots.sort((a, b) => b[1] - a[1]);            // rear ranks first, front rank on top
    for (const [x, y, tw] of slots) {
      if (routed || dis) { g.save(); g.translate(x, y); g.rotate(tw * (routed ? 2.4 : 0.7) + (routed ? Math.PI : 0)); draw(0, 0); g.restore(); }
      else draw(x, y);
    }
  };

  if (L.kind === 'block' || L.kind === 'mob') {
    const files = L.files || 6, s = (W - 8) / files, roof = u.formation === 'testudo';
    place(files, 4, files * 4, s, H * 0.235, (x, y) => footman(g, x, y, Math.min(s, 10.6), L, rnd, roof));
  } else if (L.kind === 'skirm') {
    place(5, 2, 10, W / 5.4, H * 0.42, (x, y) => skirmisher(g, x, y, 11, L, rnd));
  } else if (L.kind === 'cav') {
    place(4, 2, 8, W / 4.3, H * 0.47, (x, y) => horse(g, x, y, 12.5, L, rnd));
  } else if (L.kind === 'lcav') {
    place(3, 2, 6, W / 3.5, H * 0.46, (x, y) => horse(g, x, y, 12, L, rnd));
  } else {
    place(3, 1, 3, W / 3.2, H, (x, y) => (L.item === 'camel' ? camel(g, x, y + H * 0.1, 15, rnd) : wagon(g, x, y, 15)));
  }
  if (u.eagle && !routed) {                       // the aquila
    g.fillStyle = '#f4cf63'; g.strokeStyle = '#5a3a08'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, H * 0.02); g.lineTo(-9, -4); g.lineTo(-4, -1); g.lineTo(0, -7); g.lineTo(4, -1); g.lineTo(9, -4); g.closePath(); g.fill(); g.stroke();
    g.fillRect(-1, 0, 2, 9);
  }
}

function sprite(u) {
  const key = [u.id, u.steps, u.state, u.formation, u.look, u.palette].join('|');
  let cv = cache.get(key);
  if (!cv) {
    cv = document.createElement('canvas');
    const size = Math.ceil(R * 2.4 * SPR); cv.width = cv.height = size;
    const g = cv.getContext('2d'); g.scale(SPR, SPR); g.translate(R * 1.2, R * 1.2);
    paintBlock(g, u);
    if (cache.size > 600) cache.clear();
    cache.set(key, cv);
  }
  return cv;
}

// Draw a unit at world position (x, y).  `v` carries the animated view state.
export function drawUnit(g, u, v, o = {}) {
  const x = v.x + (v.ox || 0), y = v.y + (v.oy || 0);
  const cv = sprite(u), sz = R * 2.4;
  g.save();
  g.globalAlpha = (v.alpha == null ? 1 : v.alpha);
  g.translate(x, y);
  const K = kindOf(u), routed = u.state === 'routed';
  g.save(); g.translate(3.5, 5); g.rotate(v.rot); trayPath(g, K, 1); g.fillStyle = 'rgba(10,6,2,.34)'; g.fill(); g.restore();   // cast shadow, always to the south-east
  if (o.selected) {
    g.save(); g.shadowColor = 'rgba(255,214,110,.95)'; g.shadowBlur = 18;
    g.rotate(v.rot); g.strokeStyle = 'rgba(255,226,140,.95)'; g.lineWidth = 3; g.lineJoin = 'round'; trayPath(g, K, 4); g.stroke(); g.restore();
  }
  g.save(); g.rotate(v.rot); g.drawImage(cv, -sz / 2, -sz / 2, sz, sz);
  if (o.spent) { g.fillStyle = 'rgba(24,18,12,.36)'; trayPath(g, K); g.fill(); }
  if (v.flash > 0) { g.fillStyle = `rgba(255,60,40,${0.55 * v.flash})`; trayPath(g, K); g.fill(); }
  g.restore();

  // The class emblem.  Close in it is a small roundel beside the strength bar;
  // as the camera pulls back it grows to sit over the whole block, so that the
  // armies stay readable when the figures are too small to make out.
  const z = o.zoom || 1, far = Math.max(0, Math.min(1, (1.08 - z) / 0.36)), e = far * far * (3 - 2 * far);
  const er = R * (0.2 + 0.3 * e), ex = -R * 0.72 * (1 - e), ey = R * 0.64 * (1 - e);
  if (o.spent) g.globalAlpha *= 0.72;
  drawEmblem(g, u.type, u.palette, ex, ey, er, routed);
  if (v.flash > 0) { g.fillStyle = `rgba(255,60,40,${0.5 * v.flash})`; g.beginPath(); g.arc(ex, ey, er * 0.9, 0, 7); g.fill(); }
  g.globalAlpha = (v.alpha == null ? 1 : v.alpha);

  // strength bar (always level, under the block)
  const bw = R * 0.92, bh = 5, bx = -bw / 2, by = R * 0.6;
  const frac = u.steps / u.max, seg = bw / u.max;
  g.fillStyle = 'rgba(18,12,8,.85)'; rr(g, bx - 2, by - 2, bw + 4, bh + 4, 3); g.fill();
  g.fillStyle = frac > 0.5 ? '#8fc46a' : frac > 0.25 ? '#e3b34c' : '#d9573f';
  for (let i = 0; i < u.steps; i++) g.fillRect(bx + i * seg + 0.6, by, seg - 1.2, bh);

  // status badges
  let bxp = -R * 0.5; const byp = -R * 0.7;
  const badge = (fill, glyph, ink = '#1b130c') => {
    g.fillStyle = 'rgba(18,12,8,.9)'; g.beginPath(); g.arc(bxp, byp, 8.2, 0, 7); g.fill();
    g.fillStyle = fill; g.beginPath(); g.arc(bxp, byp, 6.8, 0, 7); g.fill();
    g.fillStyle = ink; g.font = '700 10px "EB Garamond", Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(glyph, bxp, byp + 0.5);
    bxp += 17;
  };
  if (u.state === 'disordered') badge('#e8a93a', '≋');
  if (u.state === 'routed') badge('#f1efe6', '⚑');
  if (u.formation === 'testudo') badge('#c9c2b0', '▦');
  if (!u.inCommand && u.state !== 'routed') badge('#8d8578', '∅');
  if (u.maxAmmo) {
    for (let i = 0; i < u.maxAmmo; i++) {
      g.fillStyle = i < u.ammo ? '#f2d98a' : 'rgba(18,12,8,.7)'; g.strokeStyle = 'rgba(18,12,8,.9)'; g.lineWidth = 1;
      g.beginPath(); g.arc(R * 0.5 - i * 6.5, by + 2.5 - 9.5, 2.3, 0, 7); g.fill(); g.stroke();
    }
  }
  if (o.leader) drawBanner(g, R * 0.42, -R * 0.44, o.leader, SIDES[u.palette] || SIDES.rome, o.time || 0);
  g.restore();
}

function drawBanner(g, x, y, leader, S, t) {
  const wave = Math.sin(t / 380 + x) * 1.6;
  g.save(); g.translate(x, y);
  g.strokeStyle = '#2a1c0e'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(0, 12); g.lineTo(0, -24); g.stroke();
  g.strokeStyle = '#d7b45c'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(0, 12); g.lineTo(0, -24); g.stroke();
  g.fillStyle = '#f0cc62'; g.beginPath(); g.arc(0, -26, 2.8, 0, 7); g.fill();
  g.beginPath(); g.moveTo(0, -23); g.quadraticCurveTo(10, -24 + wave, 21, -21 + wave); g.lineTo(21, -7 + wave); g.quadraticCurveTo(10, -9 + wave, 0, -8); g.closePath();
  const gr = g.createLinearGradient(0, -23, 21, -7); gr.addColorStop(0, shade(S.tray, 0.25)); gr.addColorStop(1, S.dark);
  g.fillStyle = gr; g.fill(); g.strokeStyle = '#f0cc62'; g.lineWidth = 1.3; g.stroke();
  g.fillStyle = '#fbe9b0'; g.font = '700 11px Cinzel, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(leader.name[0], 10.5, -15 + wave * 0.6);
  g.restore();
}

// A large portrait of the unit for the side panel.
export function paintPortrait(cv, u) {
  const g = cv.getContext('2d'); const k = cv.width / (R * 1.75);
  g.clearRect(0, 0, cv.width, cv.height);
  g.save(); g.translate(cv.width / 2, cv.height / 2 + 3); g.scale(k, k);
  paintBlock(g, u); g.restore();
  drawEmblem(g, u.type, u.palette, 50, 50, 40, u.state === 'routed');
}

export const rotOf = facingRot;
