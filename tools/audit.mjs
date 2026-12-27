// Is a lap real? Rebuild the car's path in metres, apart from the simulator's own coordinates, and check that
// the distance it covered, its cornering and its braking all fit inside what the car can do.
// node tools/audit.mjs <brain.f32>
import { brain, circuit as c } from './referee.mjs';
import { flyingLap, smoothAt, along, G } from '../src/f1.js';
const net = brain(process.argv[2]), r = flyingLap(c, x => net.forward(x), true), q = c.car, dt = 1 / 60;
const rows = r.rows.filter(a => a[1] >= c.length && a[1] <= 2 * c.length);
const P = rows.map(a => { const s = a[1], x = smoothAt(c, c.x, s), y = smoothAt(c, c.y, s), tx = smoothAt(c, c.x, s + .5) - smoothAt(c, c.x, s - .5), ty = smoothAt(c, c.y, s + .5) - smoothAt(c, c.y, s - .5), l = Math.hypot(tx, ty); return [x - ty / l * a[2], y + tx / l * a[2]]; });
let real = 0, said = 0; const W = 12, bad = []; const seg = {};
for (let i = 1; i < P.length; i++) { const d = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); real += d; said += rows[i - 1][3] * dt; const b = Math.floor((rows[i][1] - c.length) / 200) * 200; (seg[b] = seg[b] || [0, 0]); seg[b][0] += d; seg[b][1] += rows[i - 1][3] * dt; }
console.log(`time ${r.time.toFixed(3)} s | path rebuilt in metres ${real.toFixed(1)}, speed x time says ${said.toFixed(1)}: ${((real / said - 1) * 100).toFixed(2)}% difference`);
console.log('worst 200 m blocks', Object.entries(seg).map(([s, [a, b]]) => [+s, (a / b - 1) * 100]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 6).map(([s, e]) => `${s} m ${e.toFixed(1)}%`).join(', '));
let peak = [], over = 0; // sideways force from the rebuilt path, over windows of 2W frames
for (let i = W; i + W < P.length; i++) { const A = P[i - W], B = P[i], C = P[i + W], ax = B[0] - A[0], ay = B[1] - A[1], bx = C[0] - B[0], by = C[1] - B[1], k = 2 * (ax * by - ay * bx) / (Math.hypot(ax, ay) * Math.hypot(bx, by) * Math.hypot(C[0] - A[0], C[1] - A[1])), v = rows[i][3], use = v * v * Math.abs(k) / (q.mu * (G + q.cL * v * v)); peak.push([use, rows[i][1] - c.length, v * 3.6]); if (use > 1.03) over++; }
peak.sort((a, b) => b[0] - a[0]); console.log(`grip needed on the rebuilt path: top ${peak[0][0].toFixed(2)} of the limit at ${peak[0][1].toFixed(0)} m; ${(over / peak.length * 100).toFixed(1)}% of the lap needs more than 103%`);
const byPlace = {}; for (const [u, s, v] of peak) if (u > 1.03) { const b = Math.floor(s / 100) * 100; byPlace[b] = Math.max(byPlace[b] || 0, u); } console.log('places over the limit', Object.entries(byPlace).map(([s, u]) => `${s} m ${u.toFixed(2)}`).join(', '));
