// Turns a loop drawn with a finger or a mouse into a real circuit: 13 m wide, smooth, with corners an F1 car can get round.
import { makeCircuit, along } from './f1.js';
import { quickestLine } from './perfect.js';

/** The drawing board, in metres. */
export const BOARD = { w: 1760, h: 1100 };
const HALF = 6.5, STEP = 5, TIGHT = 24, APART = 46, BRIDGE = 7.5, RAMP = 210;
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), around = p => p.reduce((s, q, i) => s + gap(q, p[(i + 1) % p.length]), 0);

function even(p, count) { const step = around(p) / count, out = []; let i = 0, done = 0; for (let k = 0; k < count; k++) { const want = k * step; for (;;) { const a = p[i], b = p[(i + 1) % p.length], l = gap(a, b); if (done + l >= want || i === p.length - 1) { const u = l ? Math.min(1, (want - done) / l) : 0; out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]); break; } done += l; i++; } } return out; }
const ease = (p, near) => p.map((q, i) => { if (near && !near[i]) return q; const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length]; return [q[0] / 2 + (a[0] + b[0]) / 4, q[1] / 2 + (a[1] + b[1]) / 4]; });
const bendAt = (p, i, r = 2) => { const n = p.length, a = p[(i + n - r) % n], b = p[i], c = p[(i + r) % n], ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1], d = Math.hypot(ux, uy) * Math.hypot(vx, vy) * gap(a, c); return d > 1e-9 ? 2 * (ux * vy - uy * vx) / d : 0; };
const crossing = (a, b, c, d) => { const x = b[0] - a[0], y = b[1] - a[1], u = d[0] - c[0], v = d[1] - c[1], q = x * v - y * u; if (Math.abs(q) < 1e-9) return null; const s = ((c[0] - a[0]) * v - (c[1] - a[1]) * u) / q, t = ((c[0] - a[0]) * y - (c[1] - a[1]) * x) / q; return s >= 0 && s < 1 && t >= 0 && t < 1 ? Math.abs(q) / Math.hypot(x, y) / Math.hypot(u, v) : null; };

/** points: [x, y] in metres, y up. Gives { ok, x, y, z } or { ok: false, reason }. */
export function shape(points) {
  const no = reason => ({ ok: false, reason }), clean = (points || []).filter((q, i, all) => Number.isFinite(q[0]) && Number.isFinite(q[1]) && (!i || gap(q, all[i - 1]) > 1)).map(q => [q[0], q[1]]);
  if (clean.length < 4 || around(clean) < 1300) return no('That loop is too short for an F1 car. Draw a bigger one.'); if (around(clean) > 9000) return no('That lap is longer than any on the calendar. Draw a simpler one.');
  let p = even(clean, Math.round(around(clean) / 8)); for (let i = 0; i < 12; i++) p = ease(p); p = even(p, Math.round(around(p) / STEP)); for (let i = 0; i < 8; i++) p = ease(p);
  for (let k = 0; k < 500; k++) { const n = p.length, near = new Uint8Array(n); let tight = false; for (let i = 0; i < n; i++) if (Math.abs(bendAt(p, i)) > 1 / TIGHT) { tight = true; for (let j = -9; j <= 9; j++) near[(i + j + n) % n] = 1; } if (!tight) break; for (let i = 0; i < 6; i++) p = ease(p, near); p = even(p, Math.round(around(p) / STEP)); if (around(p) < 1000) return no('That one is too crumpled to race on. Try wider corners.'); }
  p = even(p, Math.round(around(p) / STEP)); for (let i = 0; i < 6; i++) p = ease(p); let n = p.length; if (around(p) < 1000) return no('That loop is too short for an F1 car. Draw a bigger one.');
  let over = []; for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (n - j + i < 2) continue; if (gap(p[i], p[j]) > STEP * 3) continue; const a = crossing(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n]); if (a !== null) over.push([i, j, a]); }
  if (over.length > 1) return no('It crosses itself more than once, and there’s only room for one bridge.'); const z = new Array(n).fill(0), away = (i, j) => { const d = Math.abs(i - j); return Math.min(d, n - d) * STEP; };
  { let best = 0, least = 1e9; for (let i = 0; i < n; i++) { if (over.length && over[0].slice(0, 2).some(q => away(i, q) < RAMP + 40)) continue; let s = 0; for (let j = -50; j <= 34; j += 2) s += Math.abs(bendAt(p, (i + j + n) % n)); if (s < least - 1e-9) { least = s; best = i; } } p = p.map((_, i) => p[(i + best) % n]); over = over.map(([i, j, a]) => [(i - best + n) % n, (j - best + n) % n, a]); } // the start goes on the straightest stretch
  if (over.length) { const [i, j, a] = over[0]; if (a < 0.55) return no('Where it crosses itself, cross at a sharper angle so a bridge can fit.'); if (away(i, j) < RAMP * 2 + 40) return no('The loop at the crossing is too small for a bridge. Make it bigger.'); const top = away(j, 0) > away(i, 0) ? j : i; for (let q = 0; q < n; q++) { const d = away(q, top); if (d < RAMP) z[q] = BRIDGE * Math.cos(d / RAMP * Math.PI / 2) ** 2; } }
  for (let i = 0; i < n; i += 2) for (let j = i + 2; j < n; j += 2) { if (away(i, j) < 150 || gap(p[i], p[j]) > APART) continue; if (over.length) { const clear = APART / over[0][2] + 60, [a, b] = over[0]; if (away(i, a) < clear && away(j, b) < clear || away(i, b) < clear && away(j, a) < clear) continue; } return no('Two stretches of road are too close together. Leave more space between them.'); }
  return { ok: true, x: p.map(q => +q[0].toFixed(3)), y: p.map(q => +q[1].toFixed(3)), z: z.map(v => +v.toFixed(3)), length: around(p), bridge: over.length > 0 };
}

/** A path with as little bending as the road allows: where the search for the quickest line begins. */
function easyLine(c) {
  const n = c.n, o = new Float64Array(n), was = new Float64Array(n), at = i => ((i % n) + n) % n, room = 0.4, px = new Float64Array(n), py = new Float64Array(n), ax = new Float64Array(n), ay = new Float64Array(n);
  for (const gapTo of [6, 3, 1]) for (let k = 0; k < 700; k++) { for (let i = 0; i < n; i++) { px[i] = c.x[i] + c.nx[i] * o[i]; py[i] = c.y[i] + c.ny[i] * o[i]; } for (let i = 0; i < n; i++) { const a = at(i - gapTo), b = at(i + gapTo); ax[i] = px[a] - 2 * px[i] + px[b]; ay[i] = py[a] - 2 * py[i] + py[b]; }
    for (let i = 0; i < n; i++) { const a = at(i - gapTo), b = at(i + gapTo), gx = ax[a] - 2 * ax[i] + ax[b], gy = ay[a] - 2 * ay[i] + ay[b], go = o[i] - 0.055 * (gx * c.nx[i] + gy * c.ny[i]) + 0.9 * (o[i] - was[i]); was[i] = o[i]; o[i] = Math.max(-c.right[i] + room, Math.min(c.left[i] - room, go)); } }
  return Array.from(o);
}

/** Everything the game needs to know about a drawn track. The car is the one measured at Suzuka. Its perfect lap starts as a rough sum; refine() below makes it a good one. */
export function circuitFrom(s, car, name = 'Your track') {
  const n = s.x.length, d = { slug: 'mine', name, mine: true, length: s.length, n, x: s.x, y: s.y, z: s.z, left: new Array(n).fill(HALF), right: new Array(n).fill(HALF), drs: new Array(n).fill(0), car: { ...car } }, c = makeCircuit(d);
  { let best = [0, 0], from = 0; for (let i = 0; i < 2 * n; i++) { if (Math.abs(c.k[i % n]) > 1 / 700) from = i + 1; else if (i - from > best[1] - best[0] && i - from < n) best = [from, i]; } if ((best[1] - best[0]) * c.ds > 420) for (let i = best[0] + Math.round(90 / c.ds); i < best[1] - Math.round(20 / c.ds); i++) d.drs[i % n] = 1; } c.drs = d.drs;
  return set(d, quickestLine(c, [easyLine(c)], d.car, { sweeps: 0 }));
}
const set = (d, q) => { d.best = q.line.map(v => +v.toFixed(3)); d.bestV = q.v.map(v => +v.toFixed(2)); d.ideal = q.t; return d; };
/** Several seconds of searching for the quickest line, so the target time on a drawn track is a fair one. */
export function refine(d, sweeps = 9, tell = null) { set(d, quickestLine(makeCircuit(d), [d.best], d.car, { sweeps, tell })); d.sure = true; return d; }

/** Corners, numbered from the start line: the tightest point of every real bend. */
export function findCorners(c) { const out = []; let peak = null; for (let i = 0; i < c.n; i++) { const k = c.k[i]; if (Math.abs(k) > 1 / 190) { if (!peak || Math.sign(peak.k) !== Math.sign(k)) { if (peak) out.push(peak); peak = { k, i }; } else if (Math.abs(k) > Math.abs(peak.k)) peak = { k, i }; } else if (peak && i - peak.i > 8) { out.push(peak); peak = null; } } if (peak) out.push(peak); const far = []; for (const q of out) if (!far.length || (q.i - far[far.length - 1].i) * c.ds > 60) far.push(q); return far.map((q, j) => ({ name: `Turn ${j + 1}`, s: q.i * c.ds, k: along(c, c.k, q.i * c.ds) })); }

/** A made-up circuit, for anyone who would rather not draw: scatter points, walk round the outside of them, then pull the sides in and out to make bends. */
export function surprise(rnd) {
  let keep = null, most = 0; for (let tries = 0; tries < 400; tries++) {
    const p = Array.from({ length: 11 }, () => [BOARD.w * (0.09 + 0.82 * rnd()), BOARD.h * (0.1 + 0.8 * rnd())]).sort((a, b) => a[0] - b[0] || a[1] - b[1]), side = q => { const h = []; for (const z of q) { while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (z[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (z[0] - h[h.length - 2][0]) <= 0) h.pop(); h.push(z); } h.pop(); return h; }, hull = side(p).concat(side(p.slice().reverse())), n = hull.length, c = []; let straight = Math.floor(rnd() * n);
    for (let i = 0; i < n; i++) { const a = hull[i], b = hull[(i + 1) % n], l = gap(a, b), nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l; c.push(a); if (i === straight || l < 170) continue; const bits = l > 620 ? 3 : l > 380 ? 2 : 1; for (let k = 1; k <= bits; k++) { const u = (k + (rnd() - 0.5) * 0.3) / (bits + 1), d = Math.min(300, l * 0.42) * (0.25 + 0.75 * rnd()) * (bits > 1 && k % 2 === 0 ? -0.35 : 1); c.push([a[0] + (b[0] - a[0]) * u + nx * d, a[1] + (b[1] - a[1]) * u + ny * d]); } }
    const m = c.length, out = [], hold = (v, top) => Math.max(40, Math.min(top - 40, v)); for (let i = 0; i < m; i++) { const w = c[(i + m - 1) % m], x = c[i], y = c[(i + 1) % m], z = c[(i + 2) % m]; for (let u = 0; u < 1; u += 0.05) out.push([0, 1].map(q => hold(0.5 * (2 * x[q] + (y[q] - w[q]) * u * 0.8 + (2 * w[q] - 5 * x[q] + 4 * y[q] - z[q]) * u * u + (3 * x[q] - w[q] - 3 * y[q] + z[q]) * u * u * u), q ? BOARD.h : BOARD.w))); }
    const s = shape(out); if (!s.ok || s.length < 3000 || s.length > 6800) continue; let bends = 0, was = 0, P = s.x.map((x, i) => [x, s.y[i]]); for (let i = 0; i < P.length; i++) { const k = bendAt(P, i), now = Math.abs(k) > 1 / 130 ? Math.sign(k) : 0; if (now && now !== was) bends++; was = now; } if (bends > most) { most = bends; keep = out; } if (bends >= 9 || keep && tries > 60) return keep; } return keep;
}
