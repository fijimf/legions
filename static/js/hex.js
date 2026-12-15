// Hex geometry shared by the painters and the controller.
// Pointy-top hexes, odd-r offset layout — mirrors legions/hexgrid.py.

export const R = 48;                       // hex radius in world pixels
export const SQ3 = Math.sqrt(3);
export const MARGIN = R * 2.0;             // parchment border around the grid
export const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];   // E NE NW W SW SE

export function center(c, r) {
  return [MARGIN + SQ3 * R * (c + 0.5 * (r & 1)) + SQ3 * R / 2, MARGIN + 1.5 * R * r + R];
}

export function worldSize(cols, rows) {
  return [MARGIN * 2 + SQ3 * R * (cols + 0.5), MARGIN * 2 + R * (1.5 * rows + 0.5)];
}

export function corners(cx, cy, rad = R) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const a = (60 * i - 30) * Math.PI / 180;
    pts.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]);
  }
  return pts;
}

export function hexPath(g, cx, cy, rad = R) {
  const p = corners(cx, cy, rad);
  g.beginPath();
  g.moveTo(p[0][0], p[0][1]);
  for (let i = 1; i < 6; i++) g.lineTo(p[i][0], p[i][1]);
  g.closePath();
}

const toAxial = (c, r) => [c - ((r - (r & 1)) >> 1), r];
const toOffset = (q, r) => [q + ((r - (r & 1)) >> 1), r];

export function neighbor(c, r, d) {
  const [q, rr] = toAxial(c, r);
  const [dq, dr] = DIRS[((d % 6) + 6) % 6];
  return toOffset(q + dq, rr + dr);
}

export function distance(a, b) {
  const [aq, ar] = toAxial(a[0], a[1]), [bq, br] = toAxial(b[0], b[1]);
  const dq = aq - bq, dr = ar - br;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

export function pixelToHex(x, y) {
  const px = x - MARGIN - SQ3 * R / 2, py = y - MARGIN - R;
  const q = (SQ3 / 3 * px - py / 3) / R, r = (2 / 3 * py) / R;
  let rx = Math.round(q), rz = Math.round(r), ry = Math.round(-q - r);
  const dx = Math.abs(rx - q), dz = Math.abs(rz - r), dy = Math.abs(ry + q + r);
  if (dx > dy && dx > dz) rx = -ry - rz; else if (dy <= dz) rz = -rx - ry;
  return toOffset(rx, rz);
}

// Facing f is the vertex between direction f and f+1; facing 1 is north.
export const facingAngle = f => (30 + 60 * (((f % 6) + 6) % 6)) * Math.PI / 180;
export const facingRot = f => Math.PI / 2 - facingAngle(f);      // canvas rotation, "up" = forward
export function vertexPos(cx, cy, f, rad = R) {
  const a = facingAngle(f);
  return [cx + rad * Math.cos(a), cy - rad * Math.sin(a)];
}
export function frontHexes(c, r, f) { return [neighbor(c, r, f), neighbor(c, r, f + 1)]; }
export function flankHexes(c, r, f) { return [neighbor(c, r, f - 1), neighbor(c, r, f + 2)]; }
export function rearHexes(c, r, f) { return [neighbor(c, r, f + 3), neighbor(c, r, f + 4)]; }

// Small deterministic PRNG so every map and unit is painted the same way each time.
export function rng(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export const hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
