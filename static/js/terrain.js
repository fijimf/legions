// Paints the battlefield once, onto an off-screen canvas, in the manner of a
// hand-coloured military atlas: washes of colour for the ground, shaded relief
// for the hills, a patchwork of fields or steppe or meadow, and a parchment
// border with Greek-key ornament, title plate, compass rose and scale.

import { R, SQ3, MARGIN, center, worldSize, corners, hexPath, neighbor, pixelToHex, rng } from './hex.js';

const THEMES = {
  mediterranean: {
    paper: '#ead9b0', ground: ['#dcc67f', '#d5be74', '#e2cf8b', '#cfb86b'], tick: 'rgba(120,96,48,.32)', tints: ['#f2dfa0', '#b7aa5c', '#e6c877'],
    rough: '#a7a65c', hill: '#d9b874', hill2: '#e6cb8b', forest: '#6c8746', trees: ['#55733a', '#4a6a35', '#6a8444', '#7d8f4e'],
    marsh: '#8fa07a', water: '#63b0d0', deep: '#2f83aa', bank: '#c2b17a', lush: '#9fb05a', dunes: '#e4d19a', ink: '#3b2a18',
    roof: ['#b5593a', '#c46d47', '#a84f33'], track: '#eddcae', lone: ['#7f9160', '#8c9a66', '#6f8554'],
  },
  forest: {
    paper: '#dbd3b0', ground: ['#a3b36b', '#9aab63', '#adba75', '#93a55e'], tick: 'rgba(60,72,36,.3)', tints: ['#bcc87c', '#7f9656', '#a9a765'],
    rough: '#8c9460', hill: '#8f9f62', hill2: '#7f8f58', forest: '#3d5c3a', trees: ['#2c4a30', '#35583a', '#274229', '#44663c', '#5a6b34', '#7a6a2e', '#8a5a2a'],
    marsh: '#69867c', water: '#6b97a3', deep: '#3d606c', bank: '#7d8562', lush: '#8fae62', dunes: '#b8b283', ink: '#242a1c',
    roof: ['#6b5a40'], track: '#b9a878', lone: ['#3f6238', '#4c6f3c', '#6a7a36'],
  },
  desert: {
    paper: '#ecdbb0', ground: ['#e4c587', '#debb7b', '#e9ce94', '#d9b373'], tick: 'rgba(140,104,52,.28)', tints: ['#f3dfaa', '#c99c5c', '#e0b06e'],
    rough: '#c4a468', hill: '#d0a468', hill2: '#c2925a', forest: '#8a9156', trees: ['#6f7d44', '#7b8a4c'],
    marsh: '#a9ad7c', water: '#74b6b8', deep: '#3f8f98', bank: '#c7ad72', lush: '#a9aa62', dunes: '#f1dba4', ink: '#3d2b16',
    roof: ['#c9a777', '#b8935f'], track: '#f0deb0', lone: ['#8a8c50', '#7b7f46'],
  },
};

const shade = (hex, k) => {           // lighten (k>0) or darken (k<0) a #rrggbb colour
  const n = parseInt(hex.slice(1), 16);
  const f = v => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k))));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const mix = (hex, k, a) => { const n = parseInt(hex.slice(1), 16), f = v => Math.round(v * (1 + k)); return `rgba(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)},${a})`; };   // darken and fade

// Smooth value noise, for rolling ground and dune ridges.
function makeNoise(seed) {
  const p = new Float32Array(4096), r = rng(seed); for (let i = 0; i < 4096; i++) p[i] = r();
  const h = (x, y) => p[(Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) & 4095];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}
const fbm = (n, x, y, oct) => { let v = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { v += a * n(x * f, y * f); a *= 0.5; f *= 2; } return v; };
function boxBlur(a, w, h, rad, passes) {
  const t = new Float32Array(a.length), k = 1 / (rad * 2 + 1);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) { let s = 0; const o = y * w;
      for (let x = -rad; x <= rad; x++) s += a[o + Math.max(0, Math.min(w - 1, x))];
      for (let x = 0; x < w; x++) { t[o + x] = s * k; s += a[o + Math.min(w - 1, x + rad + 1)] - a[o + Math.max(0, x - rad)]; } }
    for (let x = 0; x < w; x++) { let s = 0;
      for (let y = -rad; y <= rad; y++) s += t[Math.max(0, Math.min(h - 1, y)) * w + x];
      for (let y = 0; y < h; y++) { a[y * w + x] = s * k; s += t[Math.min(h - 1, y + rad + 1) * w + x] - t[Math.max(0, y - rad) * w + x]; } }
  }
}

export function paintMap(map, scale = 1.5, meta = {}) {
  const theme = THEMES[map.theme] ? map.theme : 'mediterranean', T = THEMES[theme];
  const [W, H] = worldSize(map.cols, map.rows);
  const cv = document.createElement('canvas');
  cv.width = Math.round(W * scale); cv.height = Math.round(H * scale);
  const g = cv.getContext('2d');
  g.scale(scale, scale);
  const rnd = rng(map.seed * 7919 + 13);
  const pick = a => a[Math.floor(rnd() * a.length)];
  const key = (c, r) => c + ',' + r;
  const H_ = new Map();
  for (const [c, r, t, e, road, feat] of map.hexes) H_.set(key(c, r), { c, r, t, e, road, feat, xy: center(c, r) });
  const at = (c, r) => H_.get(key(c, r));
  const hexes = [...H_.values()];
  const inset = Math.round(MARGIN * 0.5);
  const seg = (x0, y0, x1, y1) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  const wet = h => h.t === 'river' || h.t === 'stream';
  const nearWater = h => { for (let d = 0; d < 6; d++) { const [nc, nr] = neighbor(h.c, h.r, d), n = at(nc, nr); if (n && wet(n)) return n; } return null; };

  // ---- parchment ---------------------------------------------------------
  g.fillStyle = T.paper; g.fillRect(0, 0, W, H);
  g.save();
  roundRect(g, inset, inset, W - inset * 2, H - inset * 2, 10); g.clip();
  g.fillStyle = T.ground[0]; g.fillRect(0, 0, W, H);

  const blob = (x, y, rad, col, a = 1) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, rgba(col, a)); gr.addColorStop(0.55, rgba(col, a)); gr.addColorStop(1, rgba(col, 0));
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
  };
  // edge hexes spill their colour outward so the border has no bald patches
  const spill = h => {
    const out = [];
    for (let d = 0; d < 6; d++) { const [nc, nr] = neighbor(h.c, h.r, d); if (!at(nc, nr)) out.push(center(nc, nr)); }
    return out;
  };
  const inHex = (h, k = 0.9) => {                         // random point inside a hex
    for (;;) {
      const x = (rnd() * 2 - 1) * R * k, y = (rnd() * 2 - 1) * R * k;
      if (Math.abs(x) * 1.1547 + Math.abs(y) * 0.5 < R * k && Math.abs(y) < R * k) return [h.xy[0] + x, h.xy[1] + y];
    }
  };

  // ---- ground washes, then broad drifts of lighter and darker colour -------------
  for (const h of hexes) {
    const col = pick(T.ground);
    blob(h.xy[0], h.xy[1], R * 1.45, col, 0.9);
    for (const p of spill(h)) blob(p[0], p[1], R * 1.45, col, 0.9);
  }
  for (let i = 0, n = Math.round(W * H / 30000); i < n; i++) blob(rnd() * W, rnd() * H, R * (1.6 + rnd() * 2.6), pick(T.tints), 0.1 + rnd() * 0.14);
  for (const h of hexes) if (!wet(h) && h.t !== 'marsh' && nearWater(h)) blob(h.xy[0], h.xy[1], R * 1.2, T.lush, 0.4);   // green along the water

  // ---- what people and weather have made of the open ground -----------------------
  const open = h => h.t === 'clear' && h.e === 0;
  if (theme === 'mediterranean') {                        // a patchwork of stubble, plough and fallow
    const cols = ['#ecd17c', '#c9a663', '#b9b765', '#f1dfa2', '#d6b66a', '#a9ab5c', '#e3be6c'], base = (map.seed % 9) * 0.17;
    for (const h of hexes) if (open(h) && rnd() < 0.5) {
      const w = R * (1.1 + rnd() * 1.6), hh = R * (0.7 + rnd() * 0.9), col = pick(cols);
      g.save(); g.translate(h.xy[0] + (rnd() - 0.5) * R * 0.7, h.xy[1] + (rnd() - 0.5) * R * 0.7); g.rotate(base + (rnd() < 0.5 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.22);
      g.fillStyle = rgba(col, 0.5); g.fillRect(-w / 2, -hh / 2, w, hh);
      g.strokeStyle = rgba(T.ink, 0.08); g.lineWidth = 1; const step = 3.5 + rnd() * 3.5;
      for (let y = -hh / 2 + 2; y < hh / 2 - 1; y += step) seg(-w / 2 + 1, y, w / 2 - 1, y);                 // furrows
      g.strokeStyle = 'rgba(96,98,44,.34)'; g.lineWidth = 1.3; g.strokeRect(-w / 2, -hh / 2, w, hh);         // the field boundary
      g.restore();
    }
  } else if (theme === 'desert') {                        // wind-combed steppe
    for (const h of hexes) if (h.t === 'clear') {
      for (let i = 0; i < 3; i++) {
        const [x, y] = inHex(h, 1), l = R * (0.5 + rnd() * 1.3), a = 0.2 + (rnd() - 0.5) * 0.16;
        g.strokeStyle = rnd() < 0.6 ? 'rgba(255,246,216,.3)' : 'rgba(140,98,48,.14)'; g.lineWidth = 1 + rnd() * 2.4; g.lineCap = 'round';
        seg(x - Math.cos(a) * l, y - Math.sin(a) * l, x + Math.cos(a) * l, y + Math.sin(a) * l);
      }
      if (rnd() < 0.16) {                                 // cracked pan
        const [x, y] = inHex(h, 0.6), a = rnd() * 7; g.strokeStyle = rgba(T.ink, 0.2); g.lineWidth = 0.9;
        for (let b = 0; b < 3; b++) { let px = x, py = y, pa = a + b * 2.1; g.beginPath(); g.moveTo(px, py);
          for (let i = 0; i < 5; i++) { pa += (rnd() - 0.5) * 1.3; px += Math.cos(pa) * R * 0.14; py += Math.sin(pa) * R * 0.14; g.lineTo(px, py); } g.stroke(); }
      }
    }
  } else {                                                // meadow: darker grass in drifts, flowers in summer colours
    for (const h of hexes) if (h.t === 'clear') {
      for (let i = 0; i < 3; i++) { const [x, y] = inHex(h, 1); blob(x, y, R * (0.25 + rnd() * 0.3), rnd() < 0.5 ? '#86a058' : '#b7c47e', 0.3); }
      for (let i = 0; i < 12; i++) { const [x, y] = inHex(h, 0.95); g.fillStyle = rgba(pick(['#f3efc2', '#e6d9f0', '#f6f2e6', '#f0d77a', '#d9b0c4']), 0.7); g.beginPath(); g.arc(x, y, 0.9 + rnd() * 0.9, 0, 7); g.fill(); }
    }
  }

  // ---- terrain washes ---------------------------------------------------------------
  const wash = (pred, col, rad = 1.22, a = 0.92) => {
    for (const h of hexes) if (pred(h)) {
      blob(h.xy[0], h.xy[1], R * rad, col, a);
      for (const p of spill(h)) blob(p[0], p[1], R * rad, col, a);
    }
  };
  wash(h => h.t === 'rough', T.rough, 1.15, 0.72);
  wash(h => h.t === 'dunes', T.dunes, 1.2, 0.88);
  wash(h => h.e >= 1, T.hill, 1.25, 0.88);
  wash(h => h.e >= 2, T.hill2, 1.1, 0.92);
  wash(h => h.t === 'marsh', T.marsh, 1.25, 0.92);
  wash(h => h.t === 'forest', T.forest, 1.2, 0.85);
  wash(h => h.t === 'town' || h.t === 'camp', T.ground[2], 1.0, 0.8);

  // ---- shaded relief: light from the north-west ----------------------------------------
  {
    const cell = 5, gw = Math.ceil(W / cell) + 2, gh = Math.ceil(H / cell) + 2, N = gw * gh;
    const hgt = new Float32Array(N), dune = new Float32Array(N), rough = new Float32Array(N), wood = new Float32Array(N);
    const cl = (v, hi) => Math.max(0, Math.min(hi, v));
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const [c, r] = pixelToHex(x * cell, y * cell), h = at(cl(c, map.cols - 1), cl(r, map.rows - 1)), i = y * gw + x;
      hgt[i] = h.e + (h.t === 'river' ? -0.5 : h.t === 'stream' ? -0.14 : h.t === 'marsh' ? -0.14 : h.t === 'town' ? 0.15 : 0);
      dune[i] = h.t === 'dunes' ? 1 : 0; rough[i] = h.t === 'rough' ? 1 : 0; wood[i] = h.t === 'forest' ? 1 : 0;
    }
    boxBlur(hgt, gw, gh, 4, 3); boxBlur(dune, gw, gh, 5, 2); boxBlur(rough, gw, gh, 4, 2); boxBlur(wood, gw, gh, 4, 2);
    const n1 = makeNoise(map.seed + 101), n2 = makeNoise(map.seed + 202), n3 = makeNoise(map.seed + 303);
    const ca = Math.cos(0.32), sa = Math.sin(0.32);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const i = y * gw + x, wx = x * cell, wy = y * cell, e = Math.max(0, hgt[i]);
      const u = wx * ca + wy * sa, v = -wx * sa + wy * ca, rv = n3(u / 26 + n1(wx / 190, wy / 190) * 3, v / 82);
      hgt[i] += (fbm(n1, wx / 180, wy / 180, 4) - 0.47) * 0.6                               // rolling ground
              + (fbm(n2, wx / 40, wy / 40, 3) - 0.44) * (0.1 + 0.4 * rough[i] + 0.34 * e)   // broken ground, craggy slopes
              + dune[i] * (1 - Math.abs(2 * rv - 1)) * 0.3;                                 // dune crests
    }
    const rc = document.createElement('canvas'); rc.width = gw; rc.height = gh;
    const rg = rc.getContext('2d'), img = rg.createImageData(gw, gh), px = img.data, ZS = 42, lx = -0.55, ly = -0.6, lz = 0.58;
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const xm = Math.max(0, x - 1), xp = Math.min(gw - 1, x + 1), ym = Math.max(0, y - 1), yp = Math.min(gh - 1, y + 1);
      const nx = -(hgt[y * gw + xp] - hgt[y * gw + xm]) / (2 * cell) * ZS, ny = -(hgt[yp * gw + x] - hgt[ym * gw + x]) / (2 * cell) * ZS;
      const d = (nx * lx + ny * ly + lz) / Math.sqrt(nx * nx + ny * ny + 1) - lz, o = (y * gw + x) * 4;
      if (d > 0) { px[o] = 255; px[o + 1] = 246; px[o + 2] = 214; px[o + 3] = Math.min(140, d * 420) * (1 - 0.8 * wood[y * gw + x]); }   // woods stay dark under their canopy
      else { px[o] = 54; px[o + 1] = 34; px[o + 2] = 22; px[o + 3] = Math.min(150, -d * 300); }
    }
    rg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(rc, -cell / 2, -cell / 2, gw * cell, gh * cell);
  }
  // hachures down the steeper faces, and bare rock on the heights
  for (const h of hexes) if (h.e > 0) {
    for (let d = 0; d < 6; d++) {
      const [nc, nr] = neighbor(h.c, h.r, d); const n = at(nc, nr);
      const drop = h.e - (n ? n.e : h.e);
      if (drop <= 0) continue;
      const cs = corners(h.xy[0], h.xy[1], R);
      const a = cs[(6 - d) % 6], b = cs[(7 - d) % 6];
      const ox = (a[0] + b[0]) / 2 - h.xy[0], oy = (a[1] + b[1]) / 2 - h.xy[1], ol = Math.hypot(ox, oy);
      g.strokeStyle = rgba(T.ink, 0.17); g.lineWidth = 0.9; g.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const t = (i + 0.15 + rnd() * 0.7) / 6;
        const px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t;
        const len = R * (0.1 + rnd() * 0.2) * (1 + 0.3 * drop);
        seg(px - ox / ol * len * 0.7, py - oy / ol * len * 0.7, px + ox / ol * len * 0.5, py + oy / ol * len * 0.5);
      }
    }
    if (h.e >= 2 && h.t !== 'forest' && h.t !== 'town') for (let i = 0; i < 4; i++) {
      const [x, y] = inHex(h, 0.75), s = R * (0.07 + rnd() * 0.07);
      g.fillStyle = 'rgba(60,44,28,.3)'; g.beginPath(); g.moveTo(x - s, y + s * 0.6); g.lineTo(x - s * 0.3, y - s); g.lineTo(x + s, y - s * 0.2); g.lineTo(x + s * 1.2, y + s * 0.7); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,244,214,.45)'; g.beginPath(); g.moveTo(x - s, y + s * 0.6); g.lineTo(x - s * 0.3, y - s); g.lineTo(x + s * 0.1, y + s * 0.1); g.closePath(); g.fill();
    }
  }

  // ---- water -------------------------------------------------------------------
  const linkStroke = (type, width, style) => {
    g.strokeStyle = style; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const h of hexes) if (h.t === type) {
      g.beginPath(); g.moveTo(h.xy[0], h.xy[1]); g.lineTo(h.xy[0] + 0.01, h.xy[1]); g.stroke();
      for (let d = 0; d < 6; d++) {
        const [nc, nr] = neighbor(h.c, h.r, d); const n = at(nc, nr);
        const edge = !n && (nc < 0 || nr < 0 || nc >= map.cols || nr >= map.rows);
        if ((n && n.t === type && d < 3) || (edge && type === 'river') || (edge && type === 'stream' && (nr < 0 || nr >= map.rows))) {
          const q = n ? n.xy : center(nc, nr);
          g.beginPath(); g.moveTo(h.xy[0], h.xy[1]); g.lineTo(q[0], q[1]); g.stroke();
        }
      }
    }
  };
  linkStroke('river', R * 2.3, rgba(T.bank, 0.95));                 // wet sand
  linkStroke('river', R * 2.04, 'rgba(255,255,255,.5)');            // the line of the shore
  linkStroke('river', R * 1.95, T.deep);
  linkStroke('river', R * 1.45, rgba(T.water, 0.55));
  linkStroke('river', R * 0.8, rgba(T.water, 0.5));                 // the shallows catch the light midstream
  for (const h of hexes) if (h.t === 'river') {
    g.lineCap = 'round';
    for (let i = 0; i < 7; i++) {                                    // current
      const x = h.xy[0] + (rnd() - 0.5) * R * 1.4, y = h.xy[1] + (rnd() - 0.5) * R * 1.3, l = R * (0.12 + rnd() * 0.26);
      g.strokeStyle = `rgba(255,255,255,${0.14 + rnd() * 0.2})`; g.lineWidth = 0.9 + rnd() * 0.8;
      g.beginPath(); g.moveTo(x, y - l); g.quadraticCurveTo(x + 3 + rnd() * 3, y, x, y + l); g.stroke();
    }
    if (rnd() < 0.3) {                                               // a gravel bar
      const x = h.xy[0] + (rnd() - 0.5) * R * 0.8, y = h.xy[1] + (rnd() - 0.5) * R * 0.8, a = 1.3 + rnd() * 0.5;
      g.fillStyle = 'rgba(255,255,255,.3)'; g.beginPath(); g.ellipse(x, y, R * 0.36, R * 0.13, a, 0, 7); g.fill();
      g.fillStyle = rgba(T.bank, 0.92); g.beginPath(); g.ellipse(x, y, R * 0.31, R * 0.09, a, 0, 7); g.fill();
    }
  }
  linkStroke('stream', R * 0.7, rgba(T.lush, 0.5));
  linkStroke('stream', R * 0.36, rgba(T.bank, 0.8));
  linkStroke('stream', R * 0.25, T.deep);
  linkStroke('stream', R * 0.11, rgba(T.water, 0.95));
  // reeds and rushes where the land meets the water
  for (const h of hexes) if (!wet(h)) {
    const n = nearWater(h); if (!n) continue;
    const dx = n.xy[0] - h.xy[0], dy = n.xy[1] - h.xy[1], dl = Math.hypot(dx, dy), k = n.t === 'river' ? 0.36 : 0.74;
    g.strokeStyle = mix(T.lush, -0.45, 0.75); g.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      const along = (rnd() - 0.5) * R * 0.9, out = k + rnd() * 0.08, x = h.xy[0] + dx * out - dy / dl * along, y = h.xy[1] + dy * out + dx / dl * along;
      for (let b = -1; b <= 1; b++) seg(x, y, x + b * 2.2, y - 4.5 - rnd() * 3);
    }
  }

  // ---- ground texture ----------------------------------------------------------
  const trees = [];
  for (const h of hexes) {
    if (h.t === 'clear' || h.t === 'rough' || h.t === 'dunes') {
      g.strokeStyle = T.tick; g.lineWidth = 1;
      for (let i = 0, n = h.t === 'clear' ? 6 : 4; i < n; i++) {
        const [x, y] = inHex(h); const l = 2 + rnd() * 3;
        seg(x - l, y, x + l, y + (rnd() - 0.5) * 1.5);
      }
    }
    if (h.t === 'clear' && !h.road && rnd() < (theme === 'desert' ? 0.2 : 0.11)) {      // a lone tree, a thorn bush
      const [x, y] = inHex(h, 0.7); trees.push([x, y, R * (theme === 'desert' ? 0.07 + rnd() * 0.04 : 0.1 + rnd() * 0.06), pick(T.lone), rnd(), false]);
    }
    if (theme === 'desert' && !wet(h)) for (let i = 0; i < 3; i++) {   // stones
      const [x, y] = inHex(h), s = 1.2 + rnd() * 1.6;
      g.fillStyle = 'rgba(70,48,24,.3)'; g.beginPath(); g.ellipse(x + 1, y + 1.2, s, s * 0.7, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(214,190,150,.9)'; g.beginPath(); g.ellipse(x, y, s, s * 0.7, 0, 0, 7); g.fill();
    }
    if (h.t === 'rough') {
      for (let i = 0; i < 9; i++) {
        const [x, y] = inHex(h, 0.85); const s = 2.2 + rnd() * 3.2;
        g.fillStyle = 'rgba(40,30,10,.25)'; g.beginPath(); g.ellipse(x + 1.5, y + 2, s, s * 0.7, 0, 0, 7); g.fill();
        g.fillStyle = shade(T.trees[i % T.trees.length], -0.05 + rnd() * 0.2); g.beginPath(); g.arc(x, y, s, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,250,210,.22)'; g.beginPath(); g.arc(x - s * 0.3, y - s * 0.3, s * 0.45, 0, 7); g.fill();
      }
      for (let i = 0; i < 5; i++) { const [x, y] = inHex(h); g.fillStyle = 'rgba(110,100,85,.6)'; g.beginPath(); g.ellipse(x, y, 2.4, 1.6, rnd() * 3, 0, 7); g.fill(); }
    }
    if (h.t === 'dunes') {
      for (let i = 0; i < 3; i++) {
        const [x, y] = inHex(h, 0.7); const w = R * (0.3 + rnd() * 0.3);
        g.lineWidth = 2; g.strokeStyle = 'rgba(255,248,220,.5)';
        g.beginPath(); g.moveTo(x - w, y); g.quadraticCurveTo(x, y - w * 0.55, x + w, y); g.stroke();
        g.lineWidth = 1.3; g.strokeStyle = 'rgba(120,84,36,.26)';
        g.beginPath(); g.moveTo(x - w, y + 2.5); g.quadraticCurveTo(x, y - w * 0.55 + 3.5, x + w, y + 2.5); g.stroke();
      }
    }
    if (h.t === 'marsh') {
      for (let i = 0; i < 4; i++) {                        // peat-dark pools with a rim of light
        const [x, y] = inHex(h, 0.72), rx = R * (0.12 + rnd() * 0.2), ry = R * (0.05 + rnd() * 0.07);
        g.fillStyle = mix(T.deep, -0.3, 0.55); g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill();
        g.strokeStyle = 'rgba(230,244,244,.4)'; g.lineWidth = 1; g.beginPath(); g.ellipse(x, y - 0.6, rx * 0.8, ry * 0.6, 0, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
      }
      g.strokeStyle = 'rgba(225,240,240,.36)'; g.lineWidth = 1.1;
      for (let i = 0; i < 5; i++) { const [x, y] = inHex(h); const l = 3 + rnd() * 5; seg(x - l, y, x + l, y); }
      for (let i = 0; i < 7; i++) {                        // sedge, some of it in seed
        const [x, y] = inHex(h, 0.85); g.strokeStyle = rgba(T.ink, 0.55); g.lineWidth = 1;
        for (let k = -1; k <= 1; k++) seg(x, y, x + k * 2.4, y - 5 - rnd() * 3);
        if (rnd() < 0.4) { g.fillStyle = 'rgba(250,250,240,.85)'; g.beginPath(); g.arc(x, y - 7.5, 1.2, 0, 7); g.fill(); }
      }
      if (rnd() < 0.3) {                                   // a drowned tree
        const [x, y] = inHex(h, 0.6); g.strokeStyle = 'rgba(40,34,26,.75)'; g.lineWidth = 1.5; g.lineCap = 'round';
        seg(x, y, x + 1, y - 11); seg(x + 0.5, y - 6, x - 4, y - 10); seg(x + 0.8, y - 8, x + 5, y - 12);
      }
    }
    if (h.t === 'forest') {
      const n = 15 + Math.floor(rnd() * 5);
      for (let i = 0; i < n; i++) {
        const [x, y] = inHex(h, 1.0);
        trees.push([x, y, R * (0.13 + rnd() * 0.11), pick(T.trees), rnd(), theme === 'forest' && rnd() < 0.32 + 0.2 * h.e]);
      }
    }
  }
  // trees, back to front, each with a cast shadow and a sun-lit crown; firs are darker and pointed
  trees.sort((a, b) => a[1] - b[1]);
  for (const [x, y, s] of trees) { g.fillStyle = 'rgba(20,24,10,.3)'; g.beginPath(); g.ellipse(x + s * 0.55, y + s * 0.65, s, s * 0.8, 0.5, 0, 7); g.fill(); }
  for (const [x, y, s, col, v, fir] of trees) {
    const gr = g.createRadialGradient(x - s * 0.35, y - s * 0.4, s * 0.1, x, y, s), dk = fir ? -0.22 : 0;
    gr.addColorStop(0, shade(col, 0.3 + v * 0.1 + dk)); gr.addColorStop(0.7, shade(col, dk)); gr.addColorStop(1, shade(col, -0.38 + dk));
    g.fillStyle = gr; g.beginPath();
    if (fir) { for (let i = 0; i < 14; i++) { const a = i * Math.PI / 7 + v * 6, d = i % 2 ? s * 0.58 : s * 1.08; i ? g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d) : g.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d); } g.closePath(); }
    else g.arc(x, y, s, 0, 7);
    g.fill();
    if (!fir && s > R * 0.15) { g.fillStyle = 'rgba(20,30,12,.16)'; g.beginPath(); g.arc(x + s * 0.3, y + s * 0.34, s * 0.5, 0, 7); g.fill(); }   // a fold in the canopy
  }
  if (theme === 'forest') for (const h of hexes) if (h.t === 'marsh' && rnd() < 0.5) blob(h.xy[0] + (rnd() - 0.5) * R, h.xy[1] + (rnd() - 0.5) * R, R * (0.8 + rnd() * 0.7), '#f4f7ee', 0.11);   // ground mist

  // ---- tracks ------------------------------------------------------------------
  for (const path of map.tracks || []) {
    const pts = path.map(p => center(p[0], p[1]));
    const first = pts[0], last = pts[pts.length - 1];
    const extend = (p, q) => [p[0] + (p[0] - q[0]) * 1.2, p[1] + (p[1] - q[1]) * 1.2];
    const onEdge = p => p[0] === 0 || p[1] === 0 || p[0] === map.cols - 1 || p[1] === map.rows - 1;
    if (onEdge(path[0])) pts.unshift(extend(first, pts[1]));
    if (onEdge(path[path.length - 1])) pts.push(extend(last, pts[pts.length - 2]));
    const run = () => {
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
        g.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
      }
      g.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]); g.stroke();
    };
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = rgba(T.ink, 0.2); g.lineWidth = R * 0.33; run();
    g.strokeStyle = rgba(T.track, 0.85); g.lineWidth = R * 0.26; run();
    g.strokeStyle = rgba(T.ink, 0.14); g.lineWidth = R * 0.1; run();                  // the worn middle
    g.strokeStyle = 'rgba(96,66,34,.5)'; g.lineWidth = 1.4; g.setLineDash([7, 6]); run(); g.setLineDash([]);
  }

  // ---- ramparts: a turf wall with a wattle fence, drawn as one continuous bank --
  const ram = hexes.filter(h => h.feat === 'rampart').sort((a, b) => a.c - b.c);
  if (ram.length) {
    const pts = ram.map(h => [h.xy[0], h.xy[1] - R * 0.52]);
    pts.unshift([pts[0][0] - R * 0.8, pts[0][1] + R * 0.25]); pts.push([pts[pts.length - 1][0] + R * 0.8, pts[pts.length - 1][1] + R * 0.25]);
    const line = () => { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) g.lineTo(p[0], p[1]); g.stroke(); };
    const lifted = (dx, dy) => { g.save(); g.translate(dx, dy); line(); g.restore(); };
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = 'rgba(30,22,10,.4)'; g.lineWidth = R * 0.34; lifted(3, 5);
    g.strokeStyle = '#5f4d30'; g.lineWidth = R * 0.28; line();
    g.strokeStyle = '#8a7a4c'; g.lineWidth = R * 0.2; lifted(0, -1);
    g.strokeStyle = '#a9a060'; g.lineWidth = R * 0.08; lifted(0, -3);                 // turf on the crest
    g.strokeStyle = '#33261a'; g.lineWidth = 1.6;
    for (let i = 0; i < pts.length - 1; i++) for (let t = 0; t < 1; t += 0.08) {
      const x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t;
      seg(x, y - R * 0.2, x, y - R * 0.04);
    }
    g.strokeStyle = 'rgba(51,38,26,.8)'; g.lineWidth = 1; lifted(0, -R * 0.13);
  }

  // ---- towns and camps -------------------------------------------------------------
  for (const h of hexes) {
    const [x, y] = h.xy;
    if (h.t === 'town') {
      g.fillStyle = 'rgba(30,20,10,.3)'; hexPath(g, x + 3, y + 4, R * 0.8); g.fill();
      g.fillStyle = shade(T.ground[2], 0.12); hexPath(g, x, y, R * 0.78); g.fill();
      g.strokeStyle = '#7a6444'; g.lineWidth = 5; hexPath(g, x, y, R * 0.78); g.stroke();
      g.strokeStyle = '#e4d6b0'; g.lineWidth = 2; hexPath(g, x, y, R * 0.78); g.stroke();
      for (const [tx, ty] of corners(x, y, R * 0.78)) { g.fillStyle = '#7a6444'; g.fillRect(tx - 4.5, ty - 4.5, 9, 9); g.fillStyle = '#e9dcb8'; g.fillRect(tx - 3, ty - 3, 6, 6); }
      for (let i = 0; i < 12; i++) {
        const a = rnd() * 7, d = rnd() * R * 0.5, bx = x + Math.cos(a) * d, by = y + Math.sin(a) * d, w = 7 + rnd() * 8, hh = 6 + rnd() * 5;
        g.save(); g.translate(bx, by); g.rotate(rnd() * 0.6 - 0.3);
        g.fillStyle = 'rgba(30,20,10,.35)'; g.fillRect(-w / 2 + 2, -hh / 2 + 2.5, w, hh);
        g.fillStyle = T.roof[i % T.roof.length]; g.fillRect(-w / 2, -hh / 2, w, hh);
        g.fillStyle = 'rgba(255,240,210,.28)'; g.fillRect(-w / 2, -hh / 2, w, hh / 2);
        g.strokeStyle = 'rgba(60,30,16,.5)'; g.lineWidth = 0.7; seg(-w / 2, 0, w / 2, 0);
        g.restore();
      }
    }
    if (h.t === 'camp') {
      const w = R * 1.2, hh = R * 1.0;
      g.fillStyle = 'rgba(30,20,10,.25)'; roundRect(g, x - w / 2 + 2, y - hh / 2 + 3, w, hh, 5); g.fill();
      g.fillStyle = shade(T.ground[2], 0.1); roundRect(g, x - w / 2, y - hh / 2, w, hh, 5); g.fill();
      g.strokeStyle = 'rgba(70,50,28,.45)'; g.lineWidth = 5; roundRect(g, x - w / 2 - 3, y - hh / 2 - 3, w + 6, hh + 6, 7); g.stroke();      // the ditch
      g.strokeStyle = '#5d4426'; g.lineWidth = 2.6; g.setLineDash([3, 2.2]); roundRect(g, x - w / 2, y - hh / 2, w, hh, 5); g.stroke(); g.setLineDash([]);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
        const tx = x - w * 0.29 + i * w * 0.29, ty = y - hh * 0.2 + j * hh * 0.4;
        g.fillStyle = 'rgba(30,20,10,.3)'; g.fillRect(tx - 5, ty - 2, 12, 8);
        g.fillStyle = '#efe5cc'; g.fillRect(tx - 6, ty - 4, 12, 8);
        g.fillStyle = 'rgba(120,96,60,.35)'; g.fillRect(tx - 6, ty, 12, 4);
        g.strokeStyle = '#8a7a5c'; g.lineWidth = 1; seg(tx - 6, ty, tx + 6, ty);
      }
    }
    if (h.feat && h.feat.startsWith('exit')) {
      g.fillStyle = 'rgba(230,186,84,.9)'; g.strokeStyle = 'rgba(60,40,10,.7)'; g.lineWidth = 1.2;
      for (let k = 0; k < 2; k++) {
        const ax = x - R * 0.1 - k * R * 0.3;
        g.beginPath(); g.moveTo(ax - R * 0.22, y); g.lineTo(ax, y - R * 0.2); g.lineTo(ax, y - R * 0.08);
        g.lineTo(ax + R * 0.16, y - R * 0.08); g.lineTo(ax + R * 0.16, y + R * 0.08); g.lineTo(ax, y + R * 0.08); g.lineTo(ax, y + R * 0.2);
        g.closePath(); g.fill(); g.stroke();
      }
    }
  }

  // ---- hex grid --------------------------------------------------------------------
  g.strokeStyle = rgba(T.ink, 0.17); g.lineWidth = 1;
  for (const h of hexes) { hexPath(g, h.xy[0], h.xy[1], R - 0.5); g.stroke(); }

  // ---- labels ----------------------------------------------------------------------
  for (const L of map.labels || []) {
    const x = MARGIN + SQ3 * R * (L.c + 0.5), y = MARGIN + 1.5 * R * L.r + R;
    g.save(); g.translate(x, y); g.rotate((L.rot || 0) * Math.PI / 180);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (L.kind === 'region') {
      g.font = `600 ${R * 0.52}px Cinzel, "Trajan Pro", serif`; g.fillStyle = rgba(T.ink, 0.5);
      spaced(g, L.text, R * 0.42);
    } else if (L.kind === 'river') {
      g.font = `italic 600 ${R * 0.4}px "EB Garamond", Georgia, serif`; g.fillStyle = 'rgba(236,247,250,.85)';
      spaced(g, L.text, R * 0.3);
    } else {
      g.font = `italic ${L.kind === 'town' ? 600 : 500} ${R * (L.kind === 'town' ? 0.42 : 0.33)}px "EB Garamond", Georgia, serif`;
      g.lineWidth = 3.5; g.strokeStyle = rgba(T.paper, 0.7); g.strokeText(L.text, 0, 0);
      g.fillStyle = rgba(T.ink, 0.86); g.fillText(L.text, 0, 0);
    }
    g.restore();
  }

  // ---- ageing: speckle, a stain or two, the creases of a folded sheet -----------------
  const sp = document.createElement('canvas'); sp.width = sp.height = 220;
  const sg = sp.getContext('2d'); const r2 = rng(map.seed + 99);
  for (let i = 0; i < 2600; i++) { sg.fillStyle = `rgba(${r2() < 0.5 ? '60,40,20' : '255,250,230'},${r2() * 0.1})`; sg.fillRect(r2() * 220, r2() * 220, 1 + r2() * 1.6, 1 + r2() * 1.6); }
  g.fillStyle = g.createPattern(sp, 'repeat'); g.fillRect(0, 0, W, H);
  for (let i = 0; i < 3; i++) {
    const x = W * (0.15 + r2() * 0.7), y = H * (0.15 + r2() * 0.7), rad = R * (1.2 + r2() * 1.6);
    const gr = g.createRadialGradient(x, y, rad * 0.7, x, y, rad); gr.addColorStop(0, 'rgba(110,72,30,.035)'); gr.addColorStop(0.86, 'rgba(110,72,30,.085)'); gr.addColorStop(1, 'rgba(110,72,30,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
  }
  for (const [vertical, f] of [[true, 1 / 3], [true, 2 / 3], [false, 0.5]]) {
    const p = Math.round((vertical ? W : H) * f) + 0.5;
    g.lineWidth = 1.2; g.strokeStyle = 'rgba(60,40,20,.06)'; vertical ? seg(p, 0, p, H) : seg(0, p, W, p);
    g.strokeStyle = 'rgba(255,250,235,.07)'; vertical ? seg(p + 1.5, 0, p + 1.5, H) : seg(0, p + 1.5, W, p + 1.5);
  }
  const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.72);
  vg.addColorStop(0, 'rgba(40,24,8,0)'); vg.addColorStop(1, 'rgba(40,24,8,.3)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(30,18,6,.3)'; g.lineWidth = 14; roundRect(g, inset, inset, W - inset * 2, H - inset * 2, 10); g.stroke();   // the frame's shadow on the sheet
  g.restore();

  // ---- the margin: neat lines, Greek key, corner pieces ---------------------------------
  g.fillStyle = g.createPattern(sp, 'repeat'); g.fillRect(0, 0, W, inset - 3); g.fillRect(0, H - inset + 3, W, inset); g.fillRect(0, 0, inset - 3, H); g.fillRect(W - inset + 3, 0, inset, H);
  g.strokeStyle = rgba(T.ink, 0.9); g.lineWidth = 2.6; roundRect(g, inset, inset, W - inset * 2, H - inset * 2, 10); g.stroke();
  g.strokeStyle = rgba(T.ink, 0.55); g.lineWidth = 1; roundRect(g, inset - 6, inset - 6, W - inset * 2 + 12, H - inset * 2 + 12, 14); g.stroke();
  const bandY = 13, bandH = inset - 6 - bandY - 7;         // the ornament runs between the sheet edge and the neat line
  g.strokeStyle = rgba(T.ink, 0.6); g.lineWidth = 1; g.strokeRect(bandY - 4.5, bandY - 4.5, W - bandY * 2 + 9, H - bandY * 2 + 9);
  const greekKey = len => {
    const n = Math.max(1, Math.round(len / (bandH * 1.7))), p = len / n;
    g.beginPath();
    for (let i = 0; i < n; i++) { const x = i * p; g.moveTo(x, bandH); g.lineTo(x, 0); g.lineTo(x + p * 0.78, 0); g.lineTo(x + p * 0.78, bandH * 0.68); g.lineTo(x + p * 0.36, bandH * 0.68); g.lineTo(x + p * 0.36, bandH * 0.36); g.lineTo(x + p * 0.57, bandH * 0.36); }
    g.moveTo(0, bandH); g.lineTo(len, bandH); g.stroke();
  };
  g.strokeStyle = rgba(T.ink, 0.5); g.lineWidth = 1.5; g.lineJoin = 'miter'; g.lineCap = 'butt';
  const c0 = bandY + bandH + 8;                              // leave the corners for their own ornament
  g.save(); g.translate(c0, bandY); greekKey(W - c0 * 2); g.restore();
  g.save(); g.translate(W - c0, H - bandY); g.rotate(Math.PI); greekKey(W - c0 * 2); g.restore();
  g.save(); g.translate(W - bandY, c0); g.rotate(Math.PI / 2); greekKey(H - c0 * 2); g.restore();
  g.save(); g.translate(bandY, H - c0); g.rotate(-Math.PI / 2); greekKey(H - c0 * 2); g.restore();
  for (const [x, y] of [[bandY, bandY], [W - bandY - bandH, bandY], [bandY, H - bandY - bandH], [W - bandY - bandH, H - bandY - bandH]]) {
    const mx = x + bandH / 2, my = y + bandH / 2;
    g.strokeStyle = rgba(T.ink, 0.6); g.lineWidth = 1.3; g.strokeRect(x, y, bandH, bandH);
    g.fillStyle = '#8c2f24'; g.beginPath(); g.arc(mx, my, bandH * 0.24, 0, 7); g.fill();
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; seg(mx + Math.cos(a) * bandH * 0.3, my + Math.sin(a) * bandH * 0.3, mx + Math.cos(a) * bandH * 0.62, my + Math.sin(a) * bandH * 0.62); }
  }

  // ---- title plate, compass, scale ------------------------------------------------------
  if (meta.title) titlePlate(g, W / 2, inset + 3, meta.title.toUpperCase(), meta.sub || '', T);
  compass(g, W - inset - R * 1.4, H - inset - R * 1.4, R * 0.95, map.north, T);
  if (map.scale) {
    const sx = inset + R * 0.6, sy = H - inset - R * 0.5, hw = SQ3 * R;
    g.fillStyle = rgba(T.paper, 0.86); roundRect(g, sx - 10, sy - 26, hw * 2 + 20, 38, 6); g.fill();
    g.strokeStyle = rgba(T.ink, 0.5); g.lineWidth = 1; roundRect(g, sx - 10, sy - 26, hw * 2 + 20, 38, 6); g.stroke();
    for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? T.paper : T.ink; g.fillRect(sx + i * hw / 2, sy - 4, hw / 2, 6); }
    g.strokeStyle = T.ink; g.lineWidth = 1; g.strokeRect(sx, sy - 4, hw * 2, 6);
    g.fillStyle = T.ink; g.font = `italic 500 ${R * 0.3}px "EB Garamond", Georgia, serif`; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.fillText('one hex ≈ ' + map.scale, sx, sy - 9);
  }
  // the worn edge of the sheet
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[0, 0, 0, 16, 0, 0, W, 16], [0, H, 0, H - 16, 0, H - 16, W, 16], [0, 0, 16, 0, 0, 0, 16, H], [W, 0, W - 16, 0, W - 16, 0, 16, H]]) {
    const eg = g.createLinearGradient(x0, y0, x1, y1); eg.addColorStop(0, 'rgba(70,44,16,.42)'); eg.addColorStop(1, 'rgba(70,44,16,0)'); g.fillStyle = eg; g.fillRect(rx, ry, rw, rh);
  }
  return cv;
}

const spacedWidth = (g, text, gap) => [...text].reduce((a, ch) => a + g.measureText(ch).width, 0) + gap * (text.length - 1);
function spaced(g, text, gap) {            // letter-spaced text, centred on the origin
  let x = -spacedWidth(g, text, gap) / 2; g.textAlign = 'left';
  for (const ch of text) { g.fillText(ch, x, 0); x += g.measureText(ch).width + gap; }
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// A ribbon across the top neat line carrying the name and date of the battle.
function titlePlate(g, cx, cy, title, sub, T) {
  const fs = R * 0.62, gap = R * 0.24, subFont = `italic 500 ${R * 0.36}px "EB Garamond", Georgia, serif`, titleFont = `600 ${fs}px Cinzel, "Trajan Pro", serif`;
  g.save(); g.translate(cx, cy);
  g.font = titleFont; const tw = spacedWidth(g, title, gap);
  g.font = subFont; const sw = g.measureText(sub).width;
  const w = Math.max(tw, sw) + R * 1.7, h = R * (sub ? 1.36 : 1.0), tail = R * 0.7;
  for (const k of [-1, 1]) {                         // swallow-tailed ends, folded behind
    g.fillStyle = shade(T.paper, -0.28); g.strokeStyle = rgba(T.ink, 0.75); g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(k * (w / 2 - 8), -h / 2 + 9); g.lineTo(k * (w / 2 + tail), -h / 2 + 9); g.lineTo(k * (w / 2 + tail - 13), 9); g.lineTo(k * (w / 2 + tail), h / 2 + 9); g.lineTo(k * (w / 2 - 8), h / 2 + 9); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = shade(T.paper, -0.5); g.beginPath(); g.moveTo(k * (w / 2 - 8), h / 2 + 9); g.lineTo(k * w / 2, h / 2); g.lineTo(k * (w / 2 - 8), h / 2); g.closePath(); g.fill();
  }
  g.save(); g.shadowColor = 'rgba(30,18,6,.45)'; g.shadowBlur = 10; g.shadowOffsetY = 4;
  const pg = g.createLinearGradient(0, -h / 2, 0, h / 2); pg.addColorStop(0, shade(T.paper, 0.5)); pg.addColorStop(1, shade(T.paper, 0.08));
  g.fillStyle = pg; roundRect(g, -w / 2, -h / 2, w, h, 4); g.fill(); g.restore();
  g.strokeStyle = rgba(T.ink, 0.85); g.lineWidth = 1.6; roundRect(g, -w / 2, -h / 2, w, h, 4); g.stroke();
  g.strokeStyle = rgba(T.ink, 0.4); g.lineWidth = 0.8; roundRect(g, -w / 2 + 4, -h / 2 + 4, w - 8, h - 8, 2); g.stroke();
  g.textBaseline = 'middle'; g.fillStyle = T.ink;
  g.font = titleFont; g.save(); g.translate(0, sub ? -h * 0.14 : 1); spaced(g, title, gap); g.restore();
  if (sub) { g.font = subFont; g.textAlign = 'center'; g.fillStyle = '#8c2f24'; g.fillText(sub, 0, h * 0.26); }
  g.restore();
}

function compass(g, x, y, rad, northDeg, T) {
  g.save(); g.translate(x, y);
  g.save(); g.shadowColor = 'rgba(30,18,6,.4)'; g.shadowBlur = 8; g.shadowOffsetY = 3;
  g.fillStyle = rgba(T.paper, 0.92); g.beginPath(); g.arc(0, 0, rad * 1.22, 0, 7); g.fill(); g.restore();
  g.strokeStyle = rgba(T.ink, 0.75); g.lineWidth = 1.4; g.beginPath(); g.arc(0, 0, rad * 1.22, 0, 7); g.stroke();
  g.lineWidth = 0.7; g.beginPath(); g.arc(0, 0, rad * 1.12, 0, 7); g.stroke(); g.beginPath(); g.arc(0, 0, rad * 0.78, 0, 7); g.stroke();
  g.rotate((90 - northDeg) * Math.PI / 180);
  g.strokeStyle = rgba(T.ink, 0.6); g.lineWidth = 0.8;
  for (let i = 0; i < 32; i++) { const a = i * Math.PI / 16, r0 = rad * (i % 4 ? 1.06 : 1.0); g.beginPath(); g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); g.lineTo(Math.cos(a) * rad * 1.12, Math.sin(a) * rad * 1.12); g.stroke(); }
  for (let i = 0; i < 8; i++) {
    const long = i % 2 === 0, len = rad * (long ? 0.84 : 0.5), w = rad * (long ? 0.16 : 0.1);
    g.save(); g.rotate(i * Math.PI / 4);
    g.beginPath(); g.moveTo(0, -len); g.lineTo(w, 0); g.lineTo(0, 0); g.closePath(); g.fillStyle = i === 0 ? '#8c2f24' : T.ink; g.fill();
    g.beginPath(); g.moveTo(0, -len); g.lineTo(-w, 0); g.lineTo(0, 0); g.closePath(); g.fillStyle = rgba(T.paper, 1); g.fill();
    g.strokeStyle = T.ink; g.lineWidth = 0.8; g.beginPath(); g.moveTo(0, -len); g.lineTo(-w, 0); g.lineTo(0, 0); g.stroke();
    g.restore();
  }
  g.fillStyle = '#8c2f24'; g.font = `700 ${rad * 0.3}px Cinzel, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('N', 0, -rad * 0.96);
  g.restore();
}

// A small picture of a battlefield for the menu cards.
export function paintThumb(cv, sc) {
  const rows = sc.map.rows, nR = rows.length, nC = rows[0].length;
  const T = THEMES[sc.map.theme] || THEMES.mediterranean;
  const g = cv.getContext('2d'); const W = cv.width, H = cv.height;
  const s = Math.min(W / (nC + 0.5), H / (nR * 0.866 + 0.2));
  const ox = (W - s * (nC + 0.5)) / 2, oy = (H - s * nR * 0.866) / 2;
  g.fillStyle = T.ground[0]; g.fillRect(0, 0, W, H);
  const pos = (c, r) => [ox + s * (c + 0.5 + 0.5 * (r & 1)), oy + s * 0.866 * (r + 0.5)];
  const colour = ch => ({ '~': T.deep, 's': T.water, 'm': T.marsh, 'f': T.forest, 'w': shade(T.forest, -0.15), 'W': shade(T.forest, -0.3),
    'h': T.hill, 'H': T.hill2, 'r': T.rough, 'R': T.rough, ',': T.rough, 'd': T.dunes, 'D': T.dunes, 't': '#b5593a', 'T': '#b5593a', 'c': '#eadfc6' }[ch]);
  rows.forEach((row, r) => [...row].forEach((ch, c) => {
    const col = colour(ch); if (!col) return;
    const [x, y] = pos(c, r); g.fillStyle = col; g.beginPath(); g.arc(x, y, s * 0.62, 0, 7); g.fill();
  }));
  g.strokeStyle = 'rgba(96,66,34,.7)'; g.lineWidth = Math.max(1, s * 0.14); g.setLineDash([s * 0.4, s * 0.3]);
  for (const path of sc.map.tracks || []) { g.beginPath(); path.forEach((p, i) => { const [x, y] = pos(p[0], p[1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); }
  g.setLineDash([]);
  for (const [side, c, r] of sc.units) {
    const [x, y] = pos(c, r); const pal = SIDE_COL[sc.sides[side].palette] || '#888';
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x - s * 0.42 + 1, y - s * 0.3 + 1.5, s * 0.84, s * 0.6);
    g.fillStyle = pal; g.fillRect(x - s * 0.42, y - s * 0.3, s * 0.84, s * 0.6);
    g.strokeStyle = 'rgba(255,240,200,.7)'; g.lineWidth = 0.8; g.strokeRect(x - s * 0.42, y - s * 0.3, s * 0.84, s * 0.6);
  }
  const vg = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.75);
  vg.addColorStop(0, 'rgba(30,18,6,0)'); vg.addColorStop(1, 'rgba(30,18,6,.55)'); g.fillStyle = vg; g.fillRect(0, 0, W, H);
}

export const SIDE_COL = { rome: '#b0262d', carthage: '#4a3cab', germans: '#2f6199', parthia: '#16848b' };
