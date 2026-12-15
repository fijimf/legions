// LEGIONS — client controller: menu, camera, input, animation and panels.
// The Python server is the referee; this file only shows what it decides.

import { R, center, worldSize, corners, hexPath, neighbor, distance, pixelToHex, facingRot, vertexPos } from './hex.js';
import { paintMap, paintThumb, SIDE_COL } from './terrain.js';
import { drawUnit, paintPortrait, paintEmblem, SIDES, TRAY_W } from './units.js';
import { makeAmbient } from './ambient.js';

const $ = s => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const key = (c, r) => c + ',' + r;

const A = {
  diff: 'normal', scenarios: [], rules: null, S: null, sc: null, map: null, mapCv: null,
  units: new Map(), views: new Map(), leaderAt: new Map(), hexes: new Map(),
  cam: { x: 0, y: 0, z: 1 }, sel: null, hover: null, hoverUnit: null, mode: null,
  busy: false, fx: [], speed: 1, time: 0, drag: null, shown: null, amb: null,
  weather: localStorage.getItem('legions.weather') !== 'off' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
};
const SPEEDS = [[1, '▶ Normal'], [2, '▶▶ Fast'], [4, '▶▶▶ Blitz']];
const sleep = ms => new Promise(r => setTimeout(r, ms / A.speed));

async function call(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ error: 'Bad response from server.' }));
  if (!r.ok) throw new Error(j.error || 'Request failed.');
  return j;
}

// =========================================================== menu
async function boot() {
  const [sc, rules] = await Promise.all([call('GET', '/api/scenarios'), call('GET', '/api/rules')]);
  A.scenarios = sc.scenarios; A.rules = rules;
  const wrap = $('#cards');
  for (const s of A.scenarios) {
    const card = el('article', 'bcard');
    const cv = el('canvas'); cv.width = 800; cv.height = 356; card.append(cv);
    card.append(el('div', 'date', esc(s.date)));
    const body = el('div', 'body', `<h2>${esc(s.name)}</h2><p class="sub">${esc(s.subtitle)}</p><div class="place">${esc(s.place)}</div><p class="teaser">${esc(s.teaser)}</p>`);
    const vs = el('div', 'vs');
    for (const side of s.order) {
      const d = s.sides[side], stars = '●'.repeat(s.difficulty[side] || 2) + '○'.repeat(3 - (s.difficulty[side] || 2));
      const b = el('button', 'side', `<b>${esc(d.name)}</b><span>${esc(d.commander)}</span><em>challenge ${stars}</em>`);
      b.style.setProperty('--sc', SIDE_COL[d.palette]);
      b.onclick = () => startGame(s.id, Object.fromEntries(s.order.map(x => [x, x === side ? 'human' : 'ai'])));
      vs.append(b);
    }
    const more = el('div', 'more');
    const two = el('button', '', 'Two players'); two.onclick = () => startGame(s.id, Object.fromEntries(s.order.map(x => [x, 'human'])));
    const watch = el('button', '', 'Watch the battle'); watch.onclick = () => startGame(s.id, Object.fromEntries(s.order.map(x => [x, 'ai'])));
    more.append(two, watch); body.append(vs, more); card.append(body); wrap.append(card);
    paintThumb(cv, s);
  }
  document.querySelectorAll('.diff button').forEach(b => b.onclick = () => {
    A.diff = b.dataset.diff; document.querySelectorAll('.diff button').forEach(x => x.classList.toggle('on', x === b));
  });
  $('#btn-codex-menu').onclick = showCodex; $('#btn-codex').onclick = showCodex;
  $('#btn-brief').onclick = () => showBriefing(false);
  const wx = $('#btn-weather'); wx.classList.toggle('off', !A.weather);
  wx.onclick = () => { A.weather = !A.weather; localStorage.setItem('legions.weather', A.weather ? 'on' : 'off'); wx.classList.toggle('off', !A.weather); };
  $('#btn-menu').onclick = () => { $('#game').classList.add('hidden'); $('#menu').classList.remove('hidden'); A.S = null; A.mapCv = null; checkResume(); };
  $('#btn-end').onclick = () => endTurn(); $('#btn-undo').onclick = () => act({ type: 'undo' }); $('#btn-next').onclick = nextUnit;
  $('#btn-speed').onclick = () => { const i = (SPEEDS.findIndex(s => s[0] === A.speed) + 1) % SPEEDS.length; A.speed = SPEEDS[i][0]; $('#btn-speed').textContent = SPEEDS[i][1]; };
  $('#btn-resume').onclick = async () => { try { const r = await call('GET', '/api/games/' + localStorage.getItem('legions.game')); initGame(r.state, true); } catch (e) { $('#btn-resume').classList.add('hidden'); } };
  checkResume(); bindInput(); requestAnimationFrame(frame);
}
async function checkResume() {
  const id = localStorage.getItem('legions.game'); let ok = false;
  if (id) { try { const r = await call('GET', '/api/games/' + id); ok = !r.state.winner; } catch (e) { /* gone */ } }
  $('#btn-resume').classList.toggle('hidden', !ok);
}
async function startGame(scenario, controllers) {
  try { const r = await call('POST', '/api/games', { scenario, controllers, difficulty: A.diff }); initGame(r.state, false); }
  catch (e) { alert(e.message); }
}

// =========================================================== game setup
async function initGame(state, resumed) {
  $('#menu').classList.add('hidden'); $('#game').classList.remove('hidden'); $('#loading').classList.remove('hidden');
  A.S = state; A.sc = state.scenario; A.map = state.map; A.sel = null; A.mode = null; A.fx = []; A.views.clear(); A.busy = true; A.mapCv = null;
  A.hexes = new Map(state.map.hexes.map(h => [key(h[0], h[1]), { t: h[2], e: h[3], road: h[4], feat: h[5] }]));
  localStorage.setItem('legions.game', state.id);
  try { await Promise.all([document.fonts.load('600 20px Cinzel'), document.fonts.load('italic 20px "EB Garamond"'), document.fonts.load('20px "EB Garamond"')]); } catch (e) { /* fall back */ }
  await new Promise(r => setTimeout(r, 30));
  A.mapCv = paintMap(A.map, 1.5, { title: A.sc.name, sub: A.sc.date });
  A.amb = makeAmbient(A.map);
  ingest(state); resize(); A.camUser = false; fitCamera();
  $('#bt-name').textContent = A.sc.name; $('#bt-date').textContent = A.sc.date;
  $('#turn-pips').innerHTML = ''; for (let i = 0; i < state.maxTurns; i++) $('#turn-pips').append(el('i'));
  $('#log').innerHTML = ''; for (const l of state.log || []) logLine(l.text, l.kind, l.side);
  refreshChrome(); renderCard();
  $('#loading').classList.add('hidden'); A.busy = false;
  if (state.winner) return showEnd();
  if (resumed) return afterAct();
  showBriefing(true);
}

const palette = side => A.sc.sides[side].palette;
const sideCol = side => SIDE_COL[palette(side)];
const isHuman = side => A.S.controllers[side] === 'human';
const myTurn = () => A.S && !A.S.winner && isHuman(A.S.active);
const optsOf = id => (A.S.options || {})[id];

function ingest(state) {
  A.S = Object.assign({}, A.S, state);
  const next = new Map();
  for (const u of state.units) {
    u.palette = palette(u.side); next.set(u.id, u);
    const [x, y] = center(u.c, u.r);
    const v = A.views.get(u.id) || {};
    Object.assign(v, { x, y, rot: facingRot(u.facing), alpha: 1, ox: 0, oy: 0, flash: 0 });
    A.views.set(u.id, v);
  }
  for (const id of [...A.views.keys()]) if (!next.has(id)) A.views.delete(id);
  A.units = next;
  A.leaderAt = new Map(state.leaders.filter(l => l.alive).map(l => [l.unit, l]));
  if (A.sel && (!A.units.has(A.sel) || !myTurn() || A.units.get(A.sel).side !== A.S.active)) A.sel = null;
  refreshChrome(); renderCard();
}

function refreshChrome() {
  const S = A.S; if (!S) return;
  [...$('#turn-pips').children].forEach((p, i) => { p.className = i + 1 < S.turn ? 'done' : i + 1 === S.turn ? 'now' : ''; });
  $('#turn-label').textContent = `Turn ${S.turn} of ${S.maxTurns}`;
  const b = $('#active-banner'), side = A.sc.sides[S.active];
  const anyHuman = A.sc.order.some(isHuman);
  b.textContent = S.winner ? 'Battle over' : `${side.name} ${isHuman(S.active) ? 'to move' : anyHuman ? '· the enemy moves' : 'moves'}`;
  b.style.background = S.winner ? '#3a2a19' : sideCol(S.active);
  const wrap = $('#armies'); wrap.innerHTML = '';
  for (const s of A.sc.order) {
    const d = A.sc.sides[s], m = S.morale[s], left = Math.max(0, m.break - m.lost), f = left / m.break;
    const n = [...A.units.values()].filter(u => u.side === s && u.state !== 'routed').length;
    const leaders = S.leaders.filter(l => l.side === s).map(l => l.alive ? esc(l.name) : `<s>${esc(l.name)}</s>`).join(' · ');
    const goal = A.sc.exitGoal && A.sc.exitGoal.side === s ? `<div class="nums"><span>Broken out</span><span>${m.exited} / ${A.sc.exitGoal.points}</span></div>` : '';
    const a = el('div', 'army' + (s === S.active && !S.winner ? ' active' : ''),
      `<h4>${esc(d.name)}<small>${s === S.active && !S.winner ? 'TO MOVE' : ''}</small></h4><div class="cmd">${esc(d.commander)} · ${isHuman(s) ? 'you' : 'computer'}</div>
       <div class="bar ${f <= 0.25 ? 'crit' : f <= 0.5 ? 'low' : ''}"><i style="width:${f * 100}%"></i></div>
       <div class="nums"><span>Army morale</span><span>${left} / ${m.break}</span></div>${goal}
       <div class="nums"><span>Units in the fight</span><span>${n}</span></div><div class="leaders">${leaders}</div>`);
    a.style.setProperty('--sc', sideCol(s)); wrap.append(a);
  }
  const mine = myTurn() && !A.busy;
  $('#btn-end').disabled = !mine; $('#btn-undo').disabled = !(mine && S.canUndo); $('#btn-next').disabled = !mine;
}

function logLine(text, kind, side) {
  const p = el('p', kind || '', esc(text)); if (side && A.sc.sides[side]) p.style.setProperty('--sc', sideCol(side));
  const log = $('#log'); log.append(p); while (log.children.length > 260) log.firstChild.remove(); log.scrollTop = log.scrollHeight;
}

// =========================================================== camera & canvas
const cv = $('#board'), ctx = cv.getContext('2d');
let dpr = 1, VW = 0, VH = 0;
function resize() { const r = cv.parentElement.getBoundingClientRect(); dpr = window.devicePixelRatio || 1; VW = r.width; VH = r.height; cv.width = Math.round(VW * dpr); cv.height = Math.round(VH * dpr); }
function fitCamera() {
  const [W, H] = worldSize(A.map.cols, A.map.rows); A.minZ = Math.min(VW / W, VH / H) * 0.995;
  // open on the armies rather than on the whole sheet
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const v of A.views.values()) { x0 = Math.min(x0, v.x); y0 = Math.min(y0, v.y); x1 = Math.max(x1, v.x); y1 = Math.max(y1, v.y); }
  const pad = R * 3.2, bw = x1 - x0 + pad * 2, bh = y1 - y0 + pad * 2;
  const fit = Math.min(1.15, VW / bw, VH / bh), z = Math.max(A.minZ, fit, 0.5);
  let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  if (fit < 0.5) {               // a long map: open close enough to read, on the side about to be played
    const mine = A.S.units.filter(u => isHuman(u.side)), pick = mine.length && mine.length < A.S.units.length ? mine : A.S.units;
    const pts = pick.map(u => A.views.get(u.id)).filter(Boolean);
    if (pts.length) { cx = pts.reduce((a, v) => a + v.x, 0) / pts.length; cy = pts.reduce((a, v) => a + v.y, 0) / pts.length; }
  }
  A.cam.z = z; A.cam.x = cx - VW / z / 2; A.cam.y = cy - VH / z / 2; clampCam();
}
function clampCam() {
  const [W, H] = worldSize(A.map.cols, A.map.rows), c = A.cam, vw = VW / c.z, vh = VH / c.z;
  c.x = vw >= W ? (W - vw) / 2 : Math.max(0, Math.min(W - vw, c.x)); c.y = vh >= H ? (H - vh) / 2 : Math.max(0, Math.min(H - vh, c.y));
}
const toWorld = (sx, sy) => [sx / A.cam.z + A.cam.x, sy / A.cam.z + A.cam.y];
const toScreen = (wx, wy) => [(wx - A.cam.x) * A.cam.z, (wy - A.cam.y) * A.cam.z];
function tween(ms, fn) {
  return new Promise(res => { const t0 = performance.now(), d = Math.max(1, ms / A.speed);
    const step = now => { const t = Math.min(1, (now - t0) / d); fn(t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2, t); t < 1 ? requestAnimationFrame(step) : res(); };
    requestAnimationFrame(step); });
}
async function lookAt(wx, wy) {
  const [sx, sy] = toScreen(wx, wy), mx = VW * 0.14, my = VH * 0.16;
  if (sx > mx && sx < VW - mx && sy > my && sy < VH - my) return;
  const c = A.cam, x0 = c.x, y0 = c.y, x1 = wx - VW / c.z / 2, y1 = wy - VH / c.z / 2;
  await tween(260, t => { c.x = x0 + (x1 - x0) * t; c.y = y0 + (y1 - y0) * t; clampCam(); });
}
const unitAt = (c, r) => { for (const u of A.units.values()) if (u.c === c && u.r === r) return u; return null; };

// =========================================================== drawing
function edge(g, cx, cy, d, inset = 0.93) { const cs = corners(cx, cy, R * inset), a = cs[(6 - d) % 6], b = cs[(7 - d) % 6]; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
const mod6 = n => ((n % 6) + 6) % 6;

function frame(t) {
  A.time = t; requestAnimationFrame(frame);
  if (!A.S || !A.mapCv || $('#game').classList.contains('hidden')) return;
  const g = ctx, c = A.cam; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, VW, VH);
  g.save(); g.scale(c.z, c.z); g.translate(-c.x, -c.y);
  const [W, H] = worldSize(A.map.cols, A.map.rows), fxOn = A.weather && A.amb;
  for (const [d, a] of [[18, 0.16], [11, 0.2], [5, 0.26]]) { g.fillStyle = `rgba(0,0,0,${a})`; g.fillRect(d * 0.6, d, W, H); }   // the sheet lies on the table
  g.imageSmoothingQuality = 'high'; g.drawImage(A.mapCv, 0, 0, W, H);
  if (fxOn) A.amb.under(g, t);
  const pulse = 0.5 + 0.5 * Math.sin(t / 260), sel = A.sel && A.units.get(A.sel), o = sel && optsOf(sel.id), idle = !A.busy;

  if (sel && idle) {
    const [sx, sy] = center(sel.c, sel.r), L = A.leaderAt.get(sel.id);
    if (L) {                                             // command radius
      g.strokeStyle = 'rgba(255,226,140,.55)'; g.lineWidth = 2.2; g.setLineDash([9, 7]);
      for (const [k] of A.hexes) { const [hc, hr] = k.split(',').map(Number); if (distance([hc, hr], [sel.c, sel.r]) !== L.radius) continue;
        const [x, y] = center(hc, hr); for (let d = 0; d < 6; d++) { const n = neighbor(hc, hr, d); if (distance(n, [sel.c, sel.r]) > L.radius) edge(g, x, y, d, 1); } }
      g.setLineDash([]);
    }
    if (o && A.mode !== 'transfer') {
      for (const m of o.moves) if (m[5]) {               // where it can go
        const [x, y] = center(m[0], m[1]); hexPath(g, x, y, R * 0.93);
        g.fillStyle = m[2] >= o.ma ? 'rgba(255,214,120,.2)' : 'rgba(255,244,190,.3)'; g.fill(); g.strokeStyle = 'rgba(255,236,160,.8)'; g.lineWidth = 1.8; g.stroke();
      }
      const hv = A.hover && o.moves.find(m => m[0] === A.hover[0] && m[1] === A.hover[1] && m[5]);
      if (hv) {                                          // route preview
        const by = new Map(o.moves.map(m => [key(m[0], m[1]), m])); const pts = []; let cur = hv;
        while (cur) { pts.push(center(cur[0], cur[1])); cur = by.get(key(cur[3], cur[4])); }
        pts.push([sx, sy]); pts.reverse();
        g.strokeStyle = 'rgba(255,244,200,.95)'; g.lineWidth = 4; g.lineCap = 'round'; g.lineJoin = 'round'; g.setLineDash([2, 10]);
        g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke(); g.setLineDash([]);
        const e = pts[pts.length - 1]; g.fillStyle = 'rgba(255,244,200,.95)'; g.beginPath(); g.arc(e[0], e[1], 7, 0, 7); g.fill();
        g.fillStyle = '#2a1f14'; g.font = '700 9px Cinzel, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(hv[2], e[0], e[1] + 0.5);
      }
    }
    if (!sel.traits.includes('open') && sel.state !== 'routed') {   // front / flank / rear of the selected unit
      g.lineWidth = 4.5; g.lineCap = 'round';
      const cols = ['rgba(255,220,110,.95)', 'rgba(255,220,110,.95)', 'rgba(215,190,150,.55)', 'rgba(200,70,55,.7)', 'rgba(200,70,55,.7)', 'rgba(215,190,150,.55)'];
      for (let k = 0; k < 6; k++) { g.strokeStyle = cols[k]; edge(g, sx, sy, mod6(sel.facing + k), 0.985); }
    }
  }
  const P = A.S.pending;
  if (P && idle && myTurn()) { const [x, y] = center(P.hex[0], P.hex[1]); hexPath(g, x, y, R * 0.9); g.fillStyle = `rgba(160,230,120,${0.22 + 0.2 * pulse})`; g.fill(); g.strokeStyle = 'rgba(190,255,150,.95)'; g.lineWidth = 3; g.stroke();
    g.fillStyle = '#eaffd8'; g.font = '700 11px Cinzel, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ADVANCE', x, y); }
  if (A.hover && A.hexes.has(key(A.hover[0], A.hover[1]))) { const [x, y] = center(A.hover[0], A.hover[1]); hexPath(g, x, y, R * 0.96); g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.5; g.stroke(); }

  // units, back to front
  const list = [...A.units.values()].sort((a, b) => (A.views.get(a.id).y - A.views.get(b.id).y) || (a.id < b.id ? -1 : 1));
  const showSpent = myTurn() && idle;
  for (const u of list) {
    const v = A.views.get(u.id), op = optsOf(u.id);
    const spent = showSpent && u.side === A.S.active && u.state !== 'routed' && (!op || !(op.moves.some(m => m[5]) || op.melee.length || op.fire.length));
    drawUnit(g, u, v, { selected: u.id === A.sel, spent, leader: A.leaderAt.get(u.id), time: t, zoom: c.z });
  }
  if (fxOn) A.amb.over(g, t);

  if (sel && idle && o) {
    const ring = (id, col, dash) => { const v = A.views.get(id); if (!v) return; g.strokeStyle = col; g.lineWidth = 3.2; g.setLineDash(dash || []); g.beginPath(); g.arc(v.x, v.y, R * (0.8 + 0.05 * pulse), 0, 7); g.stroke(); g.setLineDash([]); };
    if (A.mode === 'transfer') for (const id of o.transfer) ring(id, 'rgba(255,226,140,.95)', [6, 5]);
    else {
      for (const f of o.fire) ring(f.target, 'rgba(140,210,255,.95)', [5, 6]);
      for (const m of o.melee) ring(m.target, 'rgba(255,90,70,.98)');
      if (o.canFace) {                                   // facing handles on the six corners
        const [sx, sy] = center(sel.c, sel.r);
        for (let f = 0; f < 6; f++) {
          const [hx, hy] = vertexPos(sx, sy, f, R * 0.98), on = f === sel.facing;
          g.fillStyle = on ? '#ffd76a' : 'rgba(26,18,10,.82)'; g.strokeStyle = on ? '#2a1f14' : 'rgba(255,226,140,.9)'; g.lineWidth = 1.5;
          g.beginPath(); g.arc(hx, hy, 9.5, 0, 7); g.fill(); g.stroke();
          g.save(); g.translate(hx, hy); g.rotate(facingRot(f)); g.fillStyle = on ? '#2a1f14' : '#ffe9a8';
          g.beginPath(); g.moveTo(0, -5.5); g.lineTo(4.6, 3.6); g.lineTo(-4.6, 3.6); g.closePath(); g.fill(); g.restore();
        }
      }
    }
  }
  drawFx(g, t);
  g.restore();
  if (fxOn) A.amb.screen(g, t, VW, VH, [-c.x * c.z, -c.y * c.z, W * c.z, H * c.z]);
}

function drawFx(g, now) {
  A.fx = A.fx.filter(f => now - f.t0 < f.dur);
  for (const f of A.fx) {
    const t = (now - f.t0) / f.dur;
    if (f.kind === 'text') {
      g.globalAlpha = t < 0.75 ? 1 : (1 - t) * 4; g.font = `800 ${f.size || 17}px Cinzel, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 4; g.strokeStyle = 'rgba(15,9,4,.9)'; g.strokeText(f.text, f.x, f.y - 26 - t * 30); g.fillStyle = f.col; g.fillText(f.text, f.x, f.y - 26 - t * 30); g.globalAlpha = 1;
    } else if (f.kind === 'volley') {
      for (let i = 0; i < f.n; i++) {
        const tt = Math.min(1, Math.max(0, t * 1.35 - i * 0.035)); if (tt <= 0 || tt >= 1) continue;
        const ox = ((i * 37) % 23 - 11) * 1.5, oy = ((i * 53) % 19 - 9) * 1.5, arc = Math.sin(tt * Math.PI) * f.arc;
        const x = f.x0 + (f.x1 + ox - f.x0) * tt, y = f.y0 + (f.y1 + oy - f.y0) * tt - arc;
        const t2 = tt + 0.04, x2 = f.x0 + (f.x1 + ox - f.x0) * t2, y2 = f.y0 + (f.y1 + oy - f.y0) * t2 - Math.sin(t2 * Math.PI) * f.arc;
        g.strokeStyle = 'rgba(40,26,12,.95)'; g.lineWidth = 2; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
        g.strokeStyle = 'rgba(255,244,214,.9)'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
      }
    } else if (f.kind === 'clash') {
      g.strokeStyle = `rgba(255,236,170,${1 - t})`; g.lineWidth = 3 * (1 - t) + 0.5; g.beginPath(); g.arc(f.x, f.y, 8 + t * 30, 0, 7); g.stroke();
      for (let i = 0; i < 9; i++) { const a = i * 0.7 + f.x, r0 = 6 + t * 16, r1 = 12 + t * 38; g.beginPath(); g.moveTo(f.x + Math.cos(a) * r0, f.y + Math.sin(a) * r0); g.lineTo(f.x + Math.cos(a) * r1, f.y + Math.sin(a) * r1); g.stroke(); }
    } else if (f.kind === 'dust') {
      for (let i = 0; i < 10; i++) { const a = i * 0.63, d = 10 + t * 44 + (i % 3) * 7; g.fillStyle = `rgba(214,196,160,${0.5 * (1 - t)})`; g.beginPath(); g.arc(f.x + Math.cos(a) * d, f.y + Math.sin(a) * d * 0.7, 9 + t * 12, 0, 7); g.fill(); }
    }
  }
}
const float = (id, text, col = '#ffe08a', size) => { const v = A.views.get(id); if (v) A.fx.push({ kind: 'text', x: v.x, y: v.y, text, col, size, t0: performance.now(), dur: 1500 / Math.sqrt(A.speed) }); };

// =========================================================== input
function bindInput() {
  window.addEventListener('resize', () => {
    if (!A.S || !A.map) return;
    const c = A.cam, mx = c.x + VW / c.z / 2, my = c.y + VH / c.z / 2;
    resize();
    if (!A.camUser) return fitCamera();                  // untouched: frame the armies again
    const [W, H] = worldSize(A.map.cols, A.map.rows); A.minZ = Math.min(VW / W, VH / H) * 0.995;
    c.z = Math.max(c.z, A.minZ); c.x = mx - VW / c.z / 2; c.y = my - VH / c.z / 2; clampCam();
  });
  cv.addEventListener('wheel', e => { e.preventDefault(); if (!A.S) return; const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    const [wx, wy] = toWorld(sx, sy), c = A.cam; A.camUser = true; c.z = Math.max(A.minZ * 0.9, Math.min(2.2, c.z * Math.exp(-e.deltaY * 0.0014))); c.x = wx - sx / c.z; c.y = wy - sy / c.z; clampCam(); }, { passive: false });
  cv.addEventListener('mousedown', e => { A.drag = { x: e.clientX, y: e.clientY, cx: A.cam.x, cy: A.cam.y, moved: false }; hideChoice(); });
  window.addEventListener('mousemove', e => {
    if (!A.S || !A.map) return;
    if (A.drag) { const dx = e.clientX - A.drag.x, dy = e.clientY - A.drag.y; if (Math.abs(dx) + Math.abs(dy) > 5) A.drag.moved = true;
      if (A.drag.moved) { A.camUser = true; A.cam.x = A.drag.cx - dx / A.cam.z; A.cam.y = A.drag.cy - dy / A.cam.z; clampCam(); cv.style.cursor = 'grabbing'; } }
    const r = cv.getBoundingClientRect(); if (e.target !== cv) { A.hover = null; hideTip(); return; }
    const [wx, wy] = toWorld(e.clientX - r.left, e.clientY - r.top); A.hover = pixelToHex(wx, wy);
    const hu = unitAt(A.hover[0], A.hover[1]); if ((hu && hu.id) !== A.hoverUnit) { A.hoverUnit = hu && hu.id; renderCard(); }
    updateTip(e.clientX - r.left, e.clientY - r.top, hu);
    if (!A.drag) cv.style.cursor = cursorFor(hu);
  });
  window.addEventListener('mouseup', e => { const d = A.drag; A.drag = null; cv.style.cursor = 'default'; if (!d || d.moved || e.target !== cv || !A.S) return;
    const r = cv.getBoundingClientRect(); click(e.clientX - r.left, e.clientY - r.top); });
  cv.addEventListener('mouseleave', () => { A.hover = null; hideTip(); });
  window.addEventListener('keydown', e => {
    if (!A.S || $('#game').classList.contains('hidden')) return;
    if (!$('#modal').classList.contains('hidden')) { if (e.key === 'Escape' || e.key === 'Enter') closeModal(); return; }
    const sel = A.sel && A.units.get(A.sel), o = sel && optsOf(sel.id);
    if (e.key === 'Escape') { A.sel = null; A.mode = null; hideChoice(); renderCard(); }
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); endTurn(); }
    else if (e.key === 'Tab') { e.preventDefault(); nextUnit(); }
    else if ((e.key === 'q' || e.key === 'Q') && o && o.canFace) act({ type: 'face', unit: sel.id, facing: mod6(sel.facing + 1) });
    else if ((e.key === 'e' || e.key === 'E') && o && o.canFace) act({ type: 'face', unit: sel.id, facing: mod6(sel.facing - 1) });
    else if ((e.key === 'u' || e.key === 'U' || (e.key === 'z' && (e.metaKey || e.ctrlKey))) && A.S.canUndo) act({ type: 'undo' });
    else if ((e.key === 't' || e.key === 'T') && o && o.canTestudo) act({ type: 'formation', unit: sel.id, on: sel.formation !== 'testudo' });
  });
}
function cursorFor(hu) {
  if (A.busy || !myTurn()) return 'default';
  const sel = A.sel && A.units.get(A.sel), o = sel && optsOf(sel.id);
  if (hu && hu.side === A.S.active) return 'pointer';
  if (o && hu && (o.melee.some(m => m.target === hu.id) || o.fire.some(m => m.target === hu.id))) return 'crosshair';
  if (o && A.hover && o.moves.some(m => m[0] === A.hover[0] && m[1] === A.hover[1] && m[5])) return 'pointer';
  return 'default';
}

function click(sx, sy) {
  if (A.busy || !A.S || A.S.winner) return;
  const [wx, wy] = toWorld(sx, sy), [c, r] = pixelToHex(wx, wy), hu = unitAt(c, r);
  const sel = A.sel && A.units.get(A.sel), o = sel && optsOf(sel.id);
  if (!myTurn()) return;
  if (sel && o && A.mode === 'transfer') { A.mode = null; if (hu && o.transfer.includes(hu.id)) return act({ type: 'transfer', leader: A.leaderAt.get(sel.id).id, to: hu.id }); renderCard(); return; }
  if (sel && o && o.canFace) {                           // a facing handle?
    const [ux, uy] = center(sel.c, sel.r);
    for (let f = 0; f < 6; f++) { const [hx, hy] = vertexPos(ux, uy, f, R * 0.98); if (Math.hypot(wx - hx, wy - hy) < 12) { if (f !== sel.facing) act({ type: 'face', unit: sel.id, facing: f }); return; } }
  }
  const P = A.S.pending;
  if (P && P.hex[0] === c && P.hex[1] === r) return act({ type: 'advance', accept: true });
  if (hu && hu.side === A.S.active) { A.sel = hu.id === A.sel ? null : hu.id; A.mode = null; renderCard(); return; }
  if (sel && o && hu) {
    const m = o.melee.find(x => x.target === hu.id), f = o.fire.find(x => x.target === hu.id);
    if (m && f) return showChoice(sx, sy, [['Shoot', () => act({ type: 'fire', unit: sel.id, target: hu.id })], ['Charge', () => act({ type: 'melee', unit: sel.id, target: hu.id })]]);
    if (m) return act({ type: 'melee', unit: sel.id, target: hu.id });
    if (f) return act({ type: 'fire', unit: sel.id, target: hu.id });
    return toast('Out of reach — attack only into the two front hexes.', true);
  }
  if (sel && o && !hu) { const mv = o.moves.find(m => m[0] === c && m[1] === r && m[5]); if (mv) return act({ type: 'move', unit: sel.id, to: [c, r] }); }
  A.sel = null; renderCard();
}
function nextUnit() {
  if (!myTurn() || A.busy) return;
  const cand = [...A.units.values()].filter(u => { const o = optsOf(u.id); return u.side === A.S.active && o && (o.moves.some(m => m[5]) || o.melee.length || o.fire.length); });
  if (!cand.length) return toast('Every unit has acted — end the turn.', true);
  const i = cand.findIndex(u => u.id === A.sel); const u = cand[(i + 1) % cand.length]; A.sel = u.id; A.mode = null; renderCard(); const v = A.views.get(u.id); lookAt(v.x, v.y);
}
function endTurn() { if (myTurn() && !A.busy) { A.sel = null; act({ type: 'end_turn' }); } }

// =========================================================== talking to the referee
async function act(action) {
  if (A.busy || !A.S) return; A.busy = true; hideTip(); hideChoice(); refreshChrome();
  try { const r = await call('POST', `/api/games/${A.S.id}/act`, { action }); await play(r.events); ingest(r.state); }
  catch (e) { toast(e.message); }
  A.busy = false; afterAct();
}
function afterAct() {
  refreshChrome(); renderCard();
  if (!A.S) return;
  if (A.S.winner) return showEnd();
  if (!isHuman(A.S.active)) return aiLoop();
  if (A.S.pending) toast('The enemy gives way — click the highlighted hex to advance.', true);
}
async function aiLoop() {
  if (A.busy) return; A.busy = true; refreshChrome();
  const gid = A.S.id;
  try {
    while (A.S && A.S.id === gid && !A.S.winner && !isHuman(A.S.active)) {
      const r = await call('POST', `/api/games/${gid}/ai`); if (!A.S || A.S.id !== gid) break;
      await play(r.events); ingest(r.state); if (r.events.length) await sleep(140);
    }
  } catch (e) { toast(e.message); }
  A.busy = false; if (A.S && A.S.id === gid) { refreshChrome(); renderCard(); if (A.S.winner) showEnd(); }
}

// =========================================================== animating events
async function walk(id, path, per, turn) {
  const v = A.views.get(id); if (!v) return;
  for (let i = 1; i < path.length; i++) {
    const [x0, y0] = [v.x, v.y], [x1, y1] = center(path[i][0], path[i][1]);
    if (turn) v.rot = Math.atan2(x1 - x0, -(y1 - y0));
    await tween(per, (t, lin) => { v.x = x0 + (x1 - x0) * lin; v.y = y0 + (y1 - y0) * lin; });
  }
  const u = A.units.get(id); if (u) { u.c = path[path.length - 1][0]; u.r = path[path.length - 1][1]; }
}
async function turnTo(id, facing) {
  const v = A.views.get(id), u = A.units.get(id); if (!v || !u) return; u.facing = facing;
  let a0 = v.rot, a1 = facingRot(facing), d = ((a1 - a0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  await tween(140, t => { v.rot = a0 + d * t; }); v.rot = a1;
}
const nameOf = id => (A.units.get(id) || {}).name || '';

const EV = {
  async turn(e) { A.S.active = e.side; A.S.turn = e.turn; A.S.options = {}; A.sel = null; refreshChrome();
    const b = $('#banner'); b.style.setProperty('--sc', sideCol(e.side)); b.innerHTML = `<b>${esc(A.sc.sides[e.side].name)}</b><span>Turn ${e.turn} of ${A.S.maxTurns}${isHuman(e.side) || !A.sc.order.some(isHuman) ? '' : ' · the enemy moves'}</span>`;
    b.classList.remove('hidden'); b.style.animationDuration = (1.5 / A.speed) + 's'; await sleep(1250); b.classList.add('hidden'); },
  async move(e) { const v = A.views.get(e.unit); if (v) await lookAt(...center(...e.path[e.path.length - 1])); await walk(e.unit, e.path, 105, !((A.units.get(e.unit) || {}).traits || []).includes('open') ? false : true); await turnTo(e.unit, e.facing); },
  async advance(e) { await walk(e.unit, e.path, 150, false); await turnTo(e.unit, e.facing); if (e.pursuit) float(e.unit, 'Pursuit!', '#ffd76a', 14); },
  async retreat(e) { const u = A.units.get(e.unit); if (u) u.state = 'disordered', u.formation = null; float(e.unit, 'Driven back', '#f0c267', 14); await walk(e.unit, e.path, 170, false); },
  async rout(e) { const u = A.units.get(e.unit); if (u) u.state = 'routed', u.formation = null; if (e.text) float(e.unit, 'ROUT!', '#ff8e77', 19); await walk(e.unit, e.path, 90, true); },
  async evade(e) { float(e.unit, 'Evades', '#bfe3ff', 14); await walk(e.unit, e.path, 85, true); },
  async face(e) { await turnTo(e.unit, e.facing); },
  async melee(e) {
    const a = A.views.get(e.attacker), d = A.views.get(e.defender); if (!a || !d) return;
    await lookAt(d.x, d.y); const dx = d.x - a.x, dy = d.y - a.y;
    await tween(130, t => { a.ox = dx * 0.3 * t; a.oy = dy * 0.3 * t; });
    A.fx.push({ kind: 'clash', x: a.x + dx * 0.55, y: a.y + dy * 0.55, t0: performance.now(), dur: 420 });
    showDice(e, true); tween(200, t => { a.ox = dx * 0.3 * (1 - t); a.oy = dy * 0.3 * (1 - t); });
    await sleep(1150); },
  async fire(e) {
    const a = A.views.get(e.attacker), d = A.views.get(e.defender); if (!a || !d) return;
    await lookAt(d.x, d.y); const dist = Math.hypot(d.x - a.x, d.y - a.y);
    A.fx.push({ kind: 'volley', x0: a.x, y0: a.y, x1: d.x, y1: d.y, n: 12, arc: dist * 0.16 + 12, t0: performance.now(), dur: 520 / A.speed });
    await sleep(430); showDice(e, false); await sleep(900); },
  async hit(e) { const u = A.units.get(e.unit), v = A.views.get(e.unit); if (!u || !v) return; u.steps = e.steps; float(e.unit, '−' + e.hits, '#ff9c86', 20); v.flash = 1; tween(420, t => { v.flash = 1 - t; }); await sleep(260); },
  async morale(e) { if (e.result === 'pass') { float(e.unit, 'Holds', '#cfe8b4', 12); await sleep(120); } },
  async state(e) { const u = A.units.get(e.unit); if (u) { u.state = e.state; u.formation = null; } float(e.unit, 'Disordered', '#f0c267', 14); await sleep(260); },
  async blocked(e) { float(e.unit, 'No retreat!', '#ff8e77', 15); await sleep(320); },
  async elim(e) { const v = A.views.get(e.unit); if (!v) return; A.fx.push({ kind: 'dust', x: v.x, y: v.y, t0: performance.now(), dur: 800 });
    float(e.unit, e.cause === 'fled' ? 'Fled' : 'Destroyed', '#ff8e77', 16); await tween(420, t => { v.alpha = 1 - t; }); A.units.delete(e.unit); A.views.delete(e.unit); if (A.sel === e.unit) A.sel = null; },
  async exit(e) { const v = A.views.get(e.unit); if (!v) return; float(e.unit, 'Breaks out!', '#cfe8b4', 16); const x0 = v.x; await tween(520, t => { v.x = x0 - R * 1.6 * t; v.alpha = 1 - t; }); A.units.delete(e.unit); A.views.delete(e.unit); },
  async leader(e) { if (e.fate === 'killed') { A.leaderAt.delete(e.unit); toast(e.text); await sleep(900); } else { for (const [k, l] of A.leaderAt) if (l.id === e.leader) A.leaderAt.delete(k); } },
  async eagle(e) { toast(e.text); await sleep(900); },
  async transfer(e) { const l = A.leaderAt.get(e.from); if (l) { A.leaderAt.delete(e.from); A.leaderAt.set(e.to, l); } await sleep(200); },
  async rally(e) { const u = A.units.get(e.unit); if (u) { u.state = e.state; if (e.facing != null) await turnTo(e.unit, e.facing); } if (e.text) { float(e.unit, 'Rallied', '#cfe8b4', 14); await sleep(240); } },
  async resupply(e) { const u = A.units.get(e.unit); if (u) u.ammo = u.maxAmmo; float(e.unit, 'Resupplied', '#bfe3ff', 13); await sleep(160); },
  async formation(e) { const u = A.units.get(e.unit); if (u) u.formation = e.formation; float(e.unit, e.formation ? 'Testudo' : 'Open ranks', '#e6dcc4', 13); await sleep(200); },
  async arrive(e) { await sleep(60); },
  async victory(e) { await sleep(500); },
  async undo() { },
};
async function play(events) {
  for (const e of events) {
    if (e.text) logLine(e.text, e.type, e.side);
    const h = EV[e.type]; if (h) { try { await h(e); } catch (err) { console.error(err); } }
  }
  $('#dice').classList.add('hidden');
}

const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const die = (n, need, i) => `<div class="die ${n >= need ? 'hit' : 'miss'}" style="animation-delay:${i * 45}ms">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => PIPS[n].includes(k) ? '<i></i>' : '<span></span>').join('')}</div>`;
function showDice(e, melee) {
  const a = A.units.get(e.attacker), d = A.units.get(e.defender); if (!a || !d) return;
  const half = (u, label, dice, need, hits) => `<div class="half" style="--sc:${sideCol(u.side)}"><h6>${esc(u.name)}</h6><div class="what">${label} · hits on ${need}+</div><div class="row">${dice.map((n, i) => die(n, need, i)).join('') || '<span class="what">no reply</span>'}</div><div class="res">${hits} hit${hits === 1 ? '' : 's'}</div></div>`;
  const how = melee ? ({ front: 'attacks', flank: 'flank attack', rear: 'rear attack' }[e.aspect]) : (e.parthian ? 'Parthian shot' : 'looses ' + (e.weapon || 'missiles'));
  $('#dice').innerHTML = half(a, how, e.dice, e.need, e.hits) + (melee ? half(d, 'strikes back', e.ddice, e.dneed, e.dhits) : '');
  $('#dice').classList.remove('hidden');
}

// =========================================================== panels, tips, modals
let toastTimer = 0;
function toast(text, info) { const t = $('#toast'); t.textContent = text; t.className = 'toast' + (info ? ' info' : ''); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 2600); }
function hideTip() { $('#tip').classList.add('hidden'); }
function hideChoice() { $('#choice').classList.add('hidden'); }
function showChoice(x, y, items) { const c = $('#choice'); c.innerHTML = ''; for (const [label, fn] of items) { const b = el('button', 'ghost small', label); b.onclick = () => { hideChoice(); fn(); }; c.append(b); } c.style.left = x + 12 + 'px'; c.style.top = y - 18 + 'px'; c.classList.remove('hidden'); }
const modsHtml = mods => mods.length ? `<div class="mods">${mods.map(m => `<span class="${m[1] > 0 ? 'plus' : 'minus'}">${m[1] > 0 ? '+' : ''}${m[1]} ${esc(m[0])}</span>`).join('')}</div>` : '';
function updateTip(sx, sy, hu) {
  const tip = $('#tip'), sel = A.sel && A.units.get(A.sel), o = sel && optsOf(sel.id);
  if (A.busy || !hu || !o || hu.side === sel.side) return hideTip();
  const m = o.melee.find(x => x.target === hu.id), f = o.fire.find(x => x.target === hu.id); if (!m && !f) return hideTip();
  const exp = (n, need) => (n * (7 - need) / 6).toFixed(1); let h = '';
  if (m) h += `<h5>${{ front: 'Melee attack', flank: 'Flank attack', rear: 'Rear attack' }[m.aspect]}</h5>
    <div class="row"><span>You roll</span><b>${m.dice} dice · ${m.need}+</b></div><div class="row"><span>Expected hits</span><b>${exp(m.dice, m.need)}</b></div>
    <div class="row"><span>They strike back</span><b>${m.ddice ? m.ddice + ' dice · ' + m.dneed + '+' : 'cannot'}</b></div>
    ${m.evade ? `<div class="row"><span>Chance they evade</span><b>${Math.round(m.evade / 6 * 100)}%</b></div>` : ''}${modsHtml(m.mods)}`;
  if (f) h += `<h5 style="margin-top:${m ? 8 : 0}px">Missile fire</h5><div class="row"><span>You roll</span><b>${f.dice} dice · ${f.need}+</b></div><div class="row"><span>Expected hits</span><b>${exp(f.dice, f.need)}</b></div>${modsHtml(f.mods)}`;
  tip.innerHTML = h; tip.classList.remove('hidden');
  tip.style.left = Math.min(VW - 320, sx + 22) + 'px'; tip.style.top = Math.max(8, Math.min(VH - tip.offsetHeight - 8, sy - 30)) + 'px';
}

const TRAITS = { open: 'Open order', evade: 'Evades', pursuit: 'Pursuit', impetuous: 'Impetuous', independent: 'Independent', parthian: 'Parthian shot', supply: 'Arrow supply', noncombat: 'Non-combatant', woodsman: 'Forest-wise', testudo: 'Can form testudo', eagle: 'Carries the eagle' };
const TERRAIN_NAMES = { clear: 'Open ground', rough: 'Scrub', dunes: 'Dunes', forest: 'Forest', marsh: 'Bog', stream: 'Stream', river: 'River', town: 'Town', camp: 'Camp' };
function renderCard() {
  const card = $('#card'); if (!A.S) return;
  const sel = A.sel && A.units.get(A.sel), hov = A.hoverUnit && A.units.get(A.hoverUnit);
  const u = (hov && (!sel || hov.side !== A.S.active || !myTurn())) ? hov : (sel || hov);
  const sig = u ? [u.id, u.steps, u.state, u.formation, u.ammo, u.inCommand, u.c, u.r, A.busy, A.mode, sel && sel.id, (A.leaderAt.get(u.id) || {}).id].join('|') : 'none';
  if (sig === A.shown) return; A.shown = sig;
  if (!u) { card.innerHTML = `<h3>Dispatches</h3><div class="empty">${myTurn() ? 'Select one of your units to give it orders. Gold hexes show where it can march; red rings mark enemies it can strike.' : 'Hover over any unit to inspect it.'}</div>`; return; }
  const o = optsOf(u.id), L = A.leaderAt.get(u.id), T = A.rules.units[u.type] || {}, h = A.hexes.get(key(u.c, u.r)) || {};
  const armour = ['None', 'Shields', 'Heavy', 'Cataphract'][u.armor];
  const chips = [];
  chips.push(u.state === 'routed' ? ['Routed', 'bad'] : u.state === 'disordered' ? ['Disordered', 'warn'] : ['Good order', 'good']);
  if (u.state !== 'routed') chips.push(u.inCommand ? ['In command', ''] : ['Out of command', 'warn']);
  if (u.formation === 'testudo') chips.push(['Testudo', '']);
  if (u.steps * 2 <= u.max) chips.push(['Depleted', 'bad']);
  if (u.impact) chips.push([`Charge +${u.impact}`, '']);
  for (const t of u.traits) if (TRAITS[t] && t !== 'charge') chips.push([TRAITS[t], '']);
  card.innerHTML = `<h3 style="color:${sideCol(u.side)};filter:brightness(1.7)">${esc(A.sc.sides[u.side].name)}</h3>
    <div class="head"><h2>${esc(u.name)}</h2><div class="type">${esc(u.label)}</div></div><canvas width="400" height="260"></canvas>
    <div class="stats"><div class="stat"><b>${u.steps}<small style="font-size:11px;opacity:.6"> / ${u.max}</small></b><span>Strength</span></div><div class="stat"><b>${u.melee || '—'}</b><span>Melee dice</span></div>
    <div class="stat"><b>${u.missile ? u.missile + '<small style="font-size:11px;opacity:.6"> · ' + u.range + ' hex</small>' : '—'}</b><span>Missiles</span></div>
    <div class="stat"><b>${o ? o.ma : u.move}</b><span>Movement</span></div><div class="stat"><b>${u.morale}</b><span>Morale</span></div><div class="stat"><b style="font-size:13px;line-height:20px">${armour}</b><span>Armour</span></div></div>
    <div class="chips">${chips.map(c => `<span class="chip ${c[1]}">${c[0]}</span>`).join('')}${u.maxAmmo ? `<span class="chip ${u.ammo ? '' : 'bad'}">Quivers ${u.ammo}/${u.maxAmmo}</span>` : ''}</div>
    ${L ? `<div class="leaderbox"><b>${esc(L.name)}</b> · command radius ${L.radius}${L.inspiring ? ' · inspiring' : ''}<br><i>${esc(L.title)}</i></div>` : ''}
    <div class="blurb">${esc(T.blurb || '')}</div>
    <div class="terrain">Standing on ${TERRAIN_NAMES[h.t] || 'open ground'}${h.e ? ', height ' + h.e : ''}${h.road ? ', on the track' : ''}${h.feat === 'rampart' ? ', behind the rampart' : ''}</div><div class="acts"></div>`;
  paintPortrait(card.querySelector('canvas'), u);
  const acts = card.querySelector('.acts');
  if (o && sel && u.id === sel.id && !A.busy) {
    const add = (label, fn) => { const b = el('button', 'ghost', label); b.onclick = fn; acts.append(b); };
    if (o.canTestudo) add(u.formation === 'testudo' ? 'Open ranks (T)' : 'Form testudo (T)', () => act({ type: 'formation', unit: u.id, on: u.formation !== 'testudo' }));
    if (o.canExit) add('March off the field', () => act({ type: 'exit', unit: u.id }));
    if (L && o.transfer.length) add(A.mode === 'transfer' ? 'Cancel' : `Move ${esc(L.name)} to another unit`, () => { A.mode = A.mode === 'transfer' ? null : 'transfer'; renderCard(); });
    if (A.S.pending && A.S.pending.unit === u.id) add('Hold position (no advance)', () => act({ type: 'advance', accept: false }));
  }
}

let modalClose = null;
function showModal(html, onClose) { $('#modal-body').innerHTML = html; $('#modal').classList.remove('hidden'); $('#modal .sheet').scrollTop = 0; modalClose = onClose || null; $('#modal-body').querySelectorAll('[data-close]').forEach(b => b.onclick = closeModal); }
function closeModal() { $('#modal').classList.add('hidden'); const f = modalClose; modalClose = null; if (f) f(); }
$('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal' && !A.lockModal) closeModal(); });

function showBriefing(first) {
  const s = A.sc, order = side => `<div class="order" style="--sc:${sideCol(side)}"><b>${esc(s.sides[side].name)} · ${isHuman(side) ? 'you' : 'computer'}</b><p><i>${esc(s.sides[side].blurb)}</i></p><p>${esc(s.victory_text[side])}</p></div>`;
  const res = (A.S.reserve || []).length ? `<p><i>Reinforcements expected: ${A.S.reserve.map(r => `${esc(r.name)} (turn ${r.turn})`).join(', ')}.</i></p>` : '';
  showModal(`<div class="kicker">${esc(s.date)} · ${esc(s.place)}</div><h2>${esc(s.name)}</h2><p class="sub">${esc(s.subtitle)}</p>
    ${s.intro.map(p => `<p>${esc(p)}</p>`).join('')}
    <h4>Your orders</h4><div class="orders2">${s.order.map(order).join('')}</div><p style="margin-top:8px"><i>${esc(s.victory_text.timeout)} ${esc(s.turn_note)} ${esc(s.sides[s.order[0]].name)} moves first.</i></p>${res}
    <h4>Special rules of this battle</h4><dl>${s.special.map(x => `<dt>${esc(x.title)}</dt><dd>${esc(x.text)}</dd>`).join('')}</dl>
    <details><summary>What happened on the day</summary><p style="margin-top:8px">${esc(s.history)}</p></details>
    <div class="sources">Sources: ${s.sources.map(esc).join(' · ')}</div>
    <div class="modal-actions"><button class="ghost" id="m-rules">Rules of war</button><button class="primary" data-close>${first ? 'To battle' : 'Return to the field'}</button></div>`, first ? afterAct : null);
  $('#m-rules').onclick = () => { const cb = modalClose; showCodex(() => { showBriefing(first); modalClose = cb; }); };
}
function showCodex(back) {
  showModal($('#codex-tpl').innerHTML, typeof back === 'function' ? back : null);
  const T = $('#codex-units'); if (!T) return;
  for (const [code, t] of Object.entries(A.rules.units)) {
    const bits = [`strength ${t.steps}`, t.melee ? `melee ${t.melee}${t.impact ? '+' + t.impact : ''}` : null, t.missile ? `missiles ${t.missile} @ ${t.range}` : null, `move ${t.move}`, `morale ${t.morale}`].filter(Boolean).join(' · ');
    const row = el('div', 'trow', `<canvas width="88" height="88"></canvas><div><b>${esc(t.label)}</b> <span>${bits}</span><em>${esc(t.blurb)}</em></div>`);
    T.append(row); paintEmblem(row.querySelector('canvas'), code, 'rome');
  }
}
function showEnd() {
  const V = A.S.victory, s = A.sc, w = V.winner; if (!V || A.endShown === A.S.id + V.turn) return; A.endShown = A.S.id + V.turn;
  const humans = s.order.filter(isHuman), iWon = humans.length === 1 && humans[0] === w, iLost = humans.length === 1 && w !== 'draw' && humans[0] !== w;
  const title = w === 'draw' ? 'Stalemate' : iWon ? 'Victory' : iLost ? 'Defeat' : `${s.sides[w].name} triumphant`;
  const kind = { decisive: 'A decisive victory', marginal: 'A marginal victory', breakout: 'The column breaks out', draw: 'An undecided field' }[V.kind];
  const tally = side => { const dead = A.S.graveyard.filter(g => g.side === side && g.cause !== 'exited'), m = A.S.morale[side], fallen = A.S.leaders.filter(l => l.side === side && l.fate === 'killed').map(l => l.name);
    return `<div class="order" style="--sc:${sideCol(side)}"><b>${esc(s.sides[side].name)}</b><ul><li>Morale lost: ${m.lost} of ${m.break}</li><li>Units destroyed or fled: ${dead.length}</li>${m.exited ? `<li>Marched clear: ${m.exited} points</li>` : ''}${fallen.length ? `<li>Fallen: ${fallen.map(esc).join(', ')}</li>` : ''}</ul></div>`; };
  showModal(`<div class="verdict" style="--sc:${w === 'draw' ? '#7a5a2c' : sideCol(w)}">${kind} · turn ${V.turn}</div><h2>${esc(title)}</h2><p class="sub">${esc(s.name)}, ${esc(s.date)}</p>
    <p class="lede">${esc(V.text)}</p><div class="tally">${s.order.map(tally).join('')}</div><h4>On the day itself</h4><p>${esc(s.history)}</p>
    <div class="modal-actions"><button class="ghost" data-close>Survey the field</button><button class="primary" id="m-again">Fight it again</button><button class="ghost" id="m-menu">Other battles</button></div>`);
  $('#m-again').onclick = () => { closeModal(); startGame(s.id, A.S.controllers); };
  $('#m-menu').onclick = () => { closeModal(); $('#btn-menu').click(); };
}

window.__legions = A;          // handy in the browser console
boot().catch(e => { document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f2a48f;padding:20px">${esc(e.stack || e)}</pre>`); });
