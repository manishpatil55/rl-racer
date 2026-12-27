// Paints the circuit from above. Everything is drawn in world units on a canvas.

import { WORLD_W, WORLD_H, HALF_ROAD, SENSOR_ANGLES, SENSOR_RANGE, CAR, OBS_SIZE, makeRng, roadDepth, castRay, newCar, sense } from './core.js';

export const DAY = { lawnA: '#57a44f', lawnB: '#4c9847', treeA: '#2f7a3d', treeB: '#43924a', shade: 'rgba(12,45,20,.28)', road: '#41454c', line: '#f4f4ef', kerb: '#d9362b', chalk: '#ffffff' };
export const NIGHT = { lawnA: '#1c4a35', lawnB: '#184230', treeA: '#0f3324', treeB: '#1b4a35', shade: 'rgba(0,0,0,.35)', road: '#2b2f36', line: '#cfd4cf', kerb: '#b8332b', chalk: '#ffffff' };
export const YOURS = '#2f7de1', MACHINE = '#ffcf26';

/** Fit the world into a canvas and return the mapping. */
export function fitView(canvas) {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  const s = Math.min(w / WORLD_W, h / WORLD_H);
  return { w, h, dpr, s, ox: (w - WORLD_W * s) / 2, oy: (h - WORLD_H * s) / 2 };
}
export function useView(ctx, v) { ctx.setTransform(v.s * v.dpr, 0, 0, v.s * v.dpr, v.ox * v.dpr, v.oy * v.dpr); }
export function layer(v) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(v.w * v.dpr)); c.height = Math.max(1, Math.round(v.h * v.dpr));
  const ctx = c.getContext('2d');
  useView(ctx, v);
  return ctx;
}

export function loopPath(ctx, x, y) {
  ctx.beginPath();
  for (let i = 0; i < x.length; i++) i ? ctx.lineTo(x[i], y[i]) : ctx.moveTo(x[i], y[i]);
  ctx.closePath();
}

/** Grass, trees, road, kerbs and start line. Redrawn only when the road, size or theme changes. */
export function paintGround(v, track, look) {
  const ctx = layer(v), left = -v.ox / v.s, top = -v.oy / v.s, right = left + v.w / v.s, bottom = top + v.h / v.s;
  ctx.fillStyle = look.lawnA; ctx.fillRect(left, top, right - left, bottom - top);
  // Mown stripes, on the diagonal.
  ctx.save(); ctx.translate(WORLD_W / 2, WORLD_H / 2); ctx.rotate(-0.42); ctx.fillStyle = look.lawnB;
  for (let x = -2400; x < 2400; x += 104) ctx.fillRect(x, -2400, 52, 4800);
  ctx.restore();
  if (!track) return ctx.canvas;

  ctx.lineJoin = ctx.lineCap = 'round';
  loopPath(ctx, track.x, track.y);
  ctx.save(); ctx.translate(5, 7); ctx.strokeStyle = look.shade; ctx.lineWidth = HALF_ROAD * 2 + 12; ctx.stroke(); ctx.restore();
  ctx.strokeStyle = look.line; ctx.lineWidth = HALF_ROAD * 2 + 6; ctx.stroke();
  paintKerbs(ctx, track, look);
  loopPath(ctx, track.x, track.y);
  ctx.strokeStyle = look.road; ctx.lineWidth = HALF_ROAD * 2; ctx.stroke();

  // Start line and a grid arrow.
  ctx.save(); ctx.translate(track.x[0], track.y[0]); ctx.rotate(Math.atan2(track.ty[0], track.tx[0]));
  const q = HALF_ROAD / 5;
  for (let r = 0; r < 2; r++) for (let c = -5; c < 5; c++) { ctx.fillStyle = (r + c) & 1 ? look.line : '#1b1d21'; ctx.fillRect(14 + r * q, c * q, q, q); }
  ctx.restore();

  // Trees keep well clear of the road.
  const rng = makeRng(Math.round(track.length));
  const spots = [];
  for (let i = 0; i < 900 && spots.length < 90; i++) {
    const x = left + rng() * (right - left), y = top + rng() * (bottom - top), r = 12 + rng() * 15;
    const inside = x > 0 && y > 0 && x < WORLD_W && y < WORLD_H;
    if (inside && roadDepth(track, x, y) > -(r + 12)) continue;
    if (spots.some(s => Math.hypot(s.x - x, s.y - y) < (s.r + r) * 0.8)) continue;
    spots.push({ x, y, r });
  }
  for (const { x, y, r } of spots) { ctx.fillStyle = look.shade; ctx.beginPath(); ctx.arc(x + r * 0.45, y + r * 0.6, r, 0, 7); ctx.fill(); }
  for (const { x, y, r } of spots) {
    ctx.fillStyle = look.treeA; ctx.beginPath();
    for (let k = 0; k < 6; k++) { const a = k * 1.047 + r; ctx.moveTo(x, y); ctx.arc(x + Math.cos(a) * r * 0.45, y + Math.sin(a) * r * 0.45, r * 0.62, 0, 7); }
    ctx.fill();
    ctx.fillStyle = look.treeB; ctx.beginPath(); ctx.arc(x - r * 0.25, y - r * 0.3, r * 0.5, 0, 7); ctx.fill();
  }
  return ctx.canvas;
}

function paintKerbs(ctx, t, look) {
  const off = HALF_ROAD + 3.5;
  ctx.lineCap = 'butt'; ctx.lineWidth = 9;
  for (const side of [-1, 1]) for (let i = 0; i < t.n; i++) {
    let bend = 0;
    for (let o = -2; o <= 2; o++) bend = Math.max(bend, Math.abs(t.k[(i + o + t.n) % t.n]));
    if (bend < 1 / 170) continue;
    const j = (i + 1) % t.n;
    const ax = t.x[i] - t.ty[i] * off * side, ay = t.y[i] + t.tx[i] * off * side;
    const bx = t.x[j] - t.ty[j] * off * side, by = t.y[j] + t.tx[j] * off * side;
    if (roadDepth(t, ax, ay) > 4) continue;    // that spot is another stretch of road
    ctx.strokeStyle = i & 1 ? look.kerb : look.line;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  }
  ctx.lineCap = 'round';
}

/** The marks earlier solo attempts left behind: faint for old brains, bright for the newest. */
export function paintTrails(v, gens) {
  const ctx = layer(v), show = gens.slice(-60);
  ctx.lineJoin = ctx.lineCap = 'round';
  show.forEach((g, i) => {
    const p = g.exam.trail, age = (i + 1) / show.length, newest = i === show.length - 1;
    ctx.beginPath();
    for (let k = 0; k < p.length; k += 2) k ? ctx.lineTo(p[k], p[k + 1]) : ctx.moveTo(p[k], p[k + 1]);
    ctx.strokeStyle = newest ? 'rgba(255,207,38,.85)' : `rgba(255,255,255,${0.07 + 0.2 * age * age})`;
    ctx.lineWidth = newest ? 2.6 : 1.6;
    ctx.stroke();
    if (g.exam.crashed && !g.exam.lapTime) {
      const x = p[p.length - 2], y = p[p.length - 1], r = 4.5;
      ctx.beginPath(); ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
      ctx.strokeStyle = newest ? 'rgba(255,207,38,1)' : `rgba(255,255,255,${0.25 + 0.4 * age})`; ctx.lineWidth = 2; ctx.stroke();
    }
  });
  return ctx.canvas;
}

/**
 * Colour the road by the critic's opinion: how many points does it expect from here on?
 * Red is worry, blue is hope, plain asphalt is in between.
 */
export function paintHopes(v, track, critic, speed) {
  const ctx = layer(v), lanes = [-0.58, 0, 0.58], obs = new Float32Array(OBS_SIZE), car = newCar(track), step = 2;
  const cells = [];
  for (let i = 0; i < track.n; i += step) for (const lane of lanes) {
    car.x = track.x[i] - track.ty[i] * lane * HALF_ROAD; car.y = track.y[i] + track.tx[i] * lane * HALF_ROAD;
    car.h = Math.atan2(track.ty[i], track.tx[i]); car.v = speed; car.steer = 0;
    cells.push({ i, lane, value: critic.forward(sense(track, car, obs))[0] });
  }
  const sorted = cells.map(c => c.value).sort((a, b) => a - b), at = q => sorted[Math.floor(q * (sorted.length - 1))];
  const mid = at(0.5), up = Math.max(at(0.95) - mid, 0.15), down = Math.max(mid - at(0.05), 0.15);
  ctx.lineCap = 'butt'; ctx.lineWidth = HALF_ROAD * 0.62;
  for (const { i, lane, value } of cells) {
    const z = value > mid ? Math.min(1, (value - mid) / up) : -Math.min(1, (mid - value) / down);
    if (Math.abs(z) < 0.04) continue;
    ctx.strokeStyle = z > 0 ? `rgba(70,170,240,${z * 0.75})` : `rgba(240,75,55,${-z * 0.85})`;
    ctx.beginPath();
    for (let o = 0; o <= step; o++) {
      const j = (i + o) % track.n, x = track.x[j] - track.ty[j] * lane * HALF_ROAD, y = track.y[j] + track.tx[j] * lane * HALF_ROAD;
      o ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
  return ctx.canvas;
}

/** A little open-wheel racer, nose to the right. */
export function drawCar(ctx, x, y, h, colour, steer = 0, size = 1) {
  ctx.save(); ctx.translate(x, y);
  const k = size * CAR.length / 24 * 1.25;
  ctx.save(); ctx.translate(2.5 * size, 3.5 * size); ctx.rotate(h); ctx.scale(k, k); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(-12, -6.5, 24, 13); ctx.restore();
  ctx.rotate(h); ctx.scale(k, k);
  ctx.fillStyle = '#17181b';
  ctx.fillRect(-10.5, -7.5, 6.5, 3.6); ctx.fillRect(-10.5, 3.9, 6.5, 3.6);
  for (const s of [-1, 1]) { ctx.save(); ctx.translate(6, s * 5.7); ctx.rotate(steer * 0.45); ctx.fillRect(-2.7, -1.6, 5.4, 3.2); ctx.restore(); }
  ctx.fillStyle = colour;
  ctx.beginPath(); ctx.moveTo(13, -1.3); ctx.lineTo(13, 1.3); ctx.lineTo(3, 2.6); ctx.lineTo(0, 4.4); ctx.lineTo(-9, 3.6); ctx.lineTo(-9, -3.6); ctx.lineTo(0, -4.4); ctx.lineTo(3, -2.6); ctx.closePath(); ctx.fill();
  ctx.fillRect(10.5, -5.6, 2.6, 11.2); ctx.fillRect(-13, -5.4, 3, 10.8);
  ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.fillRect(-8, -3, 18, 1.1);
  ctx.fillStyle = '#17181b'; ctx.beginPath(); ctx.ellipse(-1, 0, 3.6, 2.4, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-1.6, 0, 1.7, 0, 7); ctx.fill();
  ctx.restore();
}

/** A practice car: the same shape, simple enough to draw two dozen of. */
export function drawPractice(ctx, x, y, h) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(h);
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(-9, -4, 22, 12);
  ctx.fillStyle = '#17181b'; ctx.fillRect(-9, -7, 6, 14); ctx.fillRect(4, -6.5, 5, 13);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(2, -4.6); ctx.lineTo(-11, -4.4); ctx.lineTo(-11, 4.4); ctx.lineTo(2, 4.6); ctx.closePath(); ctx.fill();
  ctx.restore();
}

/** The nine distances the car can feel. Red means something is close. */
export function drawSensors(ctx, track, car) {
  for (const a of SENSOR_ANGLES) {
    const d = castRay(track, car.x, car.y, car.h + a), near = 1 - Math.min(1, d / (SENSOR_RANGE * 0.55));
    const x = car.x + Math.cos(car.h + a) * d, y = car.y + Math.sin(car.h + a) * d;
    const g = Math.round(255 - near * 190), b = Math.round(255 - near * 205);
    ctx.strokeStyle = `rgba(255,${g},${b},.65)`; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(car.x, car.y); ctx.lineTo(x, y); ctx.stroke();
    ctx.fillStyle = `rgb(255,${g},${b})`; ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 7); ctx.fill();
  }
}

/** Two humps: where the car wants to steer and how hard it wants to go, and how sure it is. */
export function drawIntent(canvas, mean, spread, ink, soft, fill) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr);
  if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  const m = Math.max(-1, Math.min(1, mean)), base = h - 5, X = v => 6 + (v + 1.3) / 2.6 * (w - 12);
  ctx.strokeStyle = soft; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(X(-1.3), base); ctx.lineTo(X(1.3), base); ctx.moveTo(X(0), base); ctx.lineTo(X(0), base - 6); ctx.stroke();
  const tall = Math.min(1, 0.32 / spread + 0.12) * (h - 14);
  ctx.beginPath(); ctx.moveTo(X(-1.3), base);
  for (let v = -1.3; v <= 1.3; v += 0.02) ctx.lineTo(X(v), base - tall * Math.exp(-0.5 * ((v - m) / spread) ** 2));
  ctx.lineTo(X(1.3), base); ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X(m), base); ctx.lineTo(X(m), base - tall - 3); ctx.stroke();
}
