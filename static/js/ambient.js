// Weather and small life over the painted map: drifting cloud shadows, light on
// the water, dust on the Apulian wind, rain in the German forest, sand and
// circling vultures at Carrhae.  Purely decorative; nothing here affects play.

import { R, center, worldSize, rng } from './hex.js';

const WIND = { mediterranean: [-0.83, -0.56], forest: [0.92, 0.38], desert: [0.97, 0.24] };

function puff(col, lumps, seed) {                 // a soft-edged cluster of blobs
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d'), r = rng(seed);
  for (let i = 0; i < lumps; i++) {
    const x = 128 + (r() - 0.5) * 120, y = 128 + (r() - 0.5) * 90, rad = 36 + r() * 44;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, `rgba(${col},.5)`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
  }
  return cv;
}
const wrap = (v, lo, hi) => lo + ((((v - lo) % (hi - lo)) + (hi - lo)) % (hi - lo));

export function makeAmbient(map) {
  const theme = WIND[map.theme] ? map.theme : 'mediterranean', wind = WIND[theme];
  const [W, H] = worldSize(map.cols, map.rows), rnd = rng(map.seed + 4242);
  const shadow = puff('18,14,30', 9, map.seed + 1), haze = puff('246,248,240', 7, map.seed + 2);
  const clouds = Array.from({ length: 5 }, () => ({ x: rnd() * W, y: rnd() * H, s: R * (9 + rnd() * 9), v: 0.7 + rnd() * 0.6 }));

  const glints = [], mist = [];
  for (const [c, r, t] of map.hexes) {
    const [x, y] = center(c, r);
    if (t === 'river') for (let i = 0; i < 4; i++) glints.push([x + (rnd() - 0.5) * R * 1.4, y + (rnd() - 0.5) * R * 1.3, rnd() * 7, 3 + rnd() * 5]);
    if (t === 'stream' && rnd() < 0.7) glints.push([x + (rnd() - 0.5) * R * 0.12, y + (rnd() - 0.5) * R, rnd() * 7, 2 + rnd() * 2]);
    if (t === 'marsh' && theme === 'forest' && rnd() < 0.3) mist.push([x, y, rnd() * 7, R * (2.2 + rnd() * 2)]);
  }
  const motes = Array.from({ length: theme === 'forest' ? 0 : theme === 'desert' ? 70 : 46 }, () => ({ x: rnd() * W, y: rnd() * H, v: 0.035 + rnd() * 0.05, l: R * (0.2 + rnd() * 0.5), a: 0.1 + rnd() * 0.22, ph: rnd() * 7 }));
  const rain = Array.from({ length: theme === 'forest' ? 130 : 0 }, () => [rnd(), rnd(), 9 + rnd() * 13, 0.9 + rnd() * 0.6]);
  const birds = Array.from({ length: theme === 'desert' ? 3 : 2 }, () => ({ cx: W * (0.2 + rnd() * 0.6), cy: H * (0.2 + rnd() * 0.6), rad: R * (2.5 + rnd() * 3), ph: rnd() * 7, sp: (theme === 'desert' ? 0.00016 : 0.0003) * (rnd() < 0.5 ? 1 : -1), drift: R * (theme === 'desert' ? 1 : 5) }));

  return {
    // on the map, beneath the troops
    under(g, t) {
      g.lineCap = 'round'; g.strokeStyle = '#fff'; g.lineWidth = 1.5;
      for (const [x, y, ph, l] of glints) {
        const s = Math.sin(t / 820 + ph); if (s < 0.55) continue;
        g.globalAlpha = (s - 0.55) * 1.7; const dx = Math.sin(t / 1900 + ph) * 3;
        g.beginPath(); g.moveTo(x + dx - l, y); g.lineTo(x + dx + l, y); g.stroke();
      }
      for (const [x, y, ph, s] of mist) {
        g.globalAlpha = 0.3 + 0.16 * Math.sin(t / 5200 + ph);
        g.drawImage(haze, x - s / 2 + Math.sin(t / 11000 + ph) * R * 1.2, y - s / 2 + Math.cos(t / 14000 + ph) * R * 0.4, s, s * 0.7);
      }
      g.globalAlpha = 1;
    },
    // over the troops: whatever the sky is doing
    over(g, t) {
      for (const c of clouds) {
        const x = wrap(c.x + wind[0] * t * 0.011 * c.v, -c.s, W + c.s), y = wrap(c.y + wind[1] * t * 0.011 * c.v, -c.s, H + c.s);
        g.globalAlpha = theme === 'forest' ? 0.34 : 0.26; g.drawImage(shadow, x - c.s / 2, y - c.s / 2, c.s, c.s * 0.72);
      }
      g.lineCap = 'round';
      for (const m of motes) {                              // dust and sand running before the wind
        const x = wrap(m.x + wind[0] * t * m.v, 0, W), y = wrap(m.y + wind[1] * t * m.v + Math.sin(t / 900 + m.ph) * 6, 0, H);
        g.globalAlpha = m.a * (0.55 + 0.45 * Math.sin(t / 1300 + m.ph)); g.strokeStyle = '#fff3d2'; g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x - wind[0] * m.l, y - wind[1] * m.l); g.stroke();
      }
      for (const b of birds) {
        const a = b.ph + t * b.sp, ox = Math.sin(t / 47000 + b.ph) * b.drift, oy = Math.cos(t / 61000 + b.ph) * b.drift;
        const x = b.cx + ox + Math.cos(a) * b.rad, y = b.cy + oy + Math.sin(a) * b.rad * 0.72;
        const hd = Math.atan2(Math.cos(a) * 0.72, -Math.sin(a)) + (b.sp < 0 ? Math.PI : 0), flap = theme === 'desert' ? 0.12 * Math.sin(t / 900 + b.ph) : 0.5 * Math.sin(t / 130 + b.ph);
        const span = theme === 'desert' ? 9 : 5.5;
        for (const [dx, dy, col, al] of [[9, 13, '#000', 0.18], [0, 0, '#17120c', 0.85]]) {
          g.save(); g.translate(x + dx, y + dy); g.rotate(hd); g.globalAlpha = al; g.strokeStyle = col; g.lineWidth = 1.7;
          g.beginPath(); g.moveTo(-span * Math.cos(0.3 + flap), -span * Math.sin(0.3 + flap) * 0.6 - 1); g.quadraticCurveTo(-span * 0.4, 1.5, 0, 0);
          g.quadraticCurveTo(span * 0.4, 1.5, span * Math.cos(0.3 + flap), -span * Math.sin(0.3 + flap) * 0.6 - 1); g.stroke(); g.restore();
        }
      }
      g.globalAlpha = 1;
    },
    // in front of everything, in screen space
    screen(g, t, VW, VH, sheet) {
      if (!rain.length) return;
      g.save(); g.beginPath(); g.rect(sheet[0], sheet[1], sheet[2], sheet[3]); g.clip();   // it rains on the map, not on the table
      g.strokeStyle = 'rgba(214,228,236,.26)'; g.lineWidth = 1; g.lineCap = 'butt'; g.beginPath();
      for (const [x0, y0, l, v] of rain) {
        const y = ((y0 + t * v / 1150) % 1) * (VH + 40) - 20, x = ((x0 + t * v / 5200) % 1) * (VW + 40) - 20;
        g.moveTo(x, y); g.lineTo(x + l * 0.22, y + l);
      }
      g.stroke(); g.restore();
    },
  };
}
