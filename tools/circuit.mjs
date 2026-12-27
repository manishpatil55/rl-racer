// Builds data/<slug>.json from data/raw/<slug>/: one clean, self-consistent circuit, the car fitted to the pole lap, and
// the three best real laps on it.   node tools/circuit.mjs <slug> "<Name>"
//
// The measured centre line has small wobbles. It is smoothed first and everything (road, widths, ghosts, simulator)
// is expressed on that one line, so a corner has the same radius for the agent, for the real driver and for you.
import { exactBend } from '../src/f1.js'; import { readFileSync, writeFileSync } from 'node:fs';
const [slug, name] = process.argv.slice(2), dir = new URL(`../data/raw/${slug}/`, import.meta.url), J = f => JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
const G = 9.81, T = d => Date.parse(d.replace(/(\.\d{3})\d*/, '$1')) / 1000;
const interp = (ts, vs, t) => { let a = 0, b = ts.length - 1; if (t <= ts[0]) b = 1; else if (t >= ts[b]) a = b - 1; else while (b - a > 1) { const m = (a + b) >> 1; ts[m] <= t ? a = m : b = m; } return vs[a] + (vs[b] - vs[a]) * (t - ts[a]) / (ts[b] - ts[a]); };

/** Periodic smooth curve on n points through samples [position in points, value, weight]. Penalises the third difference. */
function smooth(n, samples, lambda) {
  const mod = i => ((i % n) + n) % n, x = new Float64Array(n);
  const D3 = v => { const o = new Float64Array(n); for (let i = 0; i < n; i++) o[i] = v[mod(i + 2)] - 3 * v[mod(i + 1)] + 3 * v[i] - v[mod(i - 1)]; return o; };
  const D3t = o => { const v = new Float64Array(n); for (let i = 0; i < n; i++) { v[mod(i + 2)] += o[i]; v[mod(i + 1)] -= 3 * o[i]; v[i] += 3 * o[i]; v[mod(i - 1)] -= o[i]; } return v; };
  const W = samples.map(([p, v, w = 1]) => { const i = Math.floor(p); return [mod(i), mod(i + 1), p - i, v, w]; }), mean = W.reduce((s, w) => s + w[3], 0) / W.length;
  const A = v => { const r = D3t(D3(v)); for (let i = 0; i < n; i++) r[i] = r[i] * lambda + 1e-9 * v[i]; for (const [i, j, u, , w] of W) { const q = (v[i] * (1 - u) + v[j] * u) * w; r[i] += q * (1 - u); r[j] += q * u; } return r; };
  const b = new Float64Array(n); for (const [i, j, u, v, w] of W) { b[i] += (v - mean) * (1 - u) * w; b[j] += (v - mean) * u * w; }
  let r = b.slice(), p = r.slice(), rr = r.reduce((s, v) => s + v * v, 0); const stop = rr * 1e-16;
  for (let k = 0; k < 9000 && rr > stop; k++) { const q = A(p), a = rr / p.reduce((s, v, i) => s + v * q[i], 0); for (let i = 0; i < n; i++) { x[i] += a * p[i]; r[i] -= a * q[i]; } const m = r.reduce((s, v) => s + v * v, 0), g = m / rr; rr = m; for (let i = 0; i < n; i++) p[i] = r[i] + g * p[i]; }
  return Array.from(x, v => v + mean);
}
const even = (x, y, extra, n) => { // resample a closed curve at equal steps
  const m = x.length, cum = [0]; for (let i = 1; i <= m; i++) cum.push(cum[i - 1] + Math.hypot(x[i % m] - x[i - 1], y[i % m] - y[i - 1])); const L = cum[m], X = [], Y = [], E = extra.map(() => []); let j = 0;
  for (let i = 0; i < n; i++) { const d = i / n * L; while (cum[j + 1] < d) j++; const u = (d - cum[j]) / (cum[j + 1] - cum[j]), k = (j + 1) % m, mix = a => a[j] * (1 - u) + a[k] * u; X.push(mix(x)); Y.push(mix(y)); extra.forEach((a, q) => E[q].push(mix(a))); }
  return { x: X, y: Y, extra: E, L };
};

// ---- 1. the clean centre line
const raw = readFileSync(new URL('track.csv', dir), 'utf8').trim().split('\n').slice(1).map(l => l.split(',').map(Number));
let N = raw.length, cx = raw.map(r => r[0]), cy = raw.map(r => r[1]), wR = raw.map(r => r[2]), wL = raw.map(r => r[3]);
{ const sx = smooth(N, cx.map((v, i) => [i, v]), 3), sy = smooth(N, cy.map((v, i) => [i, v]), 3), at = i => ((i % N) + N) % N; let most = 0;
  for (let i = 0; i < N; i++) { const a = at(i - 1), b = at(i + 1), l = Math.hypot(sx[b] - sx[a], sy[b] - sy[a]), n = -(cx[i] - sx[i]) * (sy[b] - sy[a]) / l + (cy[i] - sy[i]) * (sx[b] - sx[a]) / l; wL[i] += n; wR[i] -= n; most = Math.max(most, Math.abs(n)); } // the painted edges stay where they were measured
  const e = even(sx, sy, [wL, wR], Math.round(N)); cx = e.x; cy = e.y; [wL, wR] = e.extra; console.log(`${name}: centre line moved by at most ${most.toFixed(2)} m, length ${e.L.toFixed(1)} m`); }
const mod = i => ((i % N) + N) % N; let LEN = 0; for (let i = 0; i < N; i++) LEN += Math.hypot(cx[mod(i + 1)] - cx[i], cy[mod(i + 1)] - cy[i]);
const DS = LEN / N, cat = (a, q) => { const i = Math.floor(q), t = q - i, p0 = a[mod(i - 1)], p1 = a[mod(i)], p2 = a[mod(i + 1)], p3 = a[mod(i + 2)]; return .5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t); };
const spot = s => { const q = s / DS, x = cat(cx, q), y = cat(cy, q), tx = cat(cx, q + .1) - cat(cx, q - .1), ty = cat(cy, q + .1) - cat(cy, q - .1), l = Math.hypot(tx, ty); return { x, y, tx: tx / l, ty: ty / l }; };
function project(x, y, hint = null) { // distance along, metres to the left
  let s = hint; if (s === null) { let b = 1e18; for (let i = 0; i < N; i++) { const d = (cx[i] - x) ** 2 + (cy[i] - y) ** 2; if (d < b) { b = d; s = i * DS; } } }
  let p; for (let k = 0; k < 12; k++) { p = spot(s); s += Math.max(-8, Math.min(8, ((x - p.x) * p.tx + (y - p.y) * p.ty) * 0.8)); } p = spot(s); return { s: ((s % LEN) + LEN) % LEN, n: -(x - p.x) * p.ty + (y - p.y) * p.tx, p };
}

// ---- 2. line the telemetry up with the track
function similarity(P, Q) { const m = A => A.reduce((s, p) => [s[0] + p[0] / A.length, s[1] + p[1] / A.length], [0, 0]), p0 = m(P), q0 = m(Q); let a = 0, b = 0, c = 0; P.forEach((p, i) => { const px = p[0] - p0[0], py = p[1] - p0[1], qx = Q[i][0] - q0[0], qy = Q[i][1] - q0[1]; a += px * qx + py * qy; b += px * qy - py * qx; c += px * px + py * py; }); const co = a / c, si = b / c; return { scale: Math.hypot(co, si), angle: Math.atan2(si, co) * 180 / Math.PI, map: p => [q0[0] + co * (p[0] - p0[0]) - si * (p[1] - p0[1]), q0[1] + si * (p[0] - p0[0]) + co * (p[1] - p0[1])] }; }
const D = J('pick.json').map(p => { const t0 = T(p.lap.date_start); return { ...p, t0, time: p.lap.lap_duration, loc: J(`location_${p.driver}.json`).map(r => ({ t: T(r.date) - t0, x: r.x, y: r.y, z: r.z / 10 })).filter(r => r.x || r.y), car: J(`car_data_${p.driver}.json`).map(r => ({ ...r, t: T(r.date) - t0 })) }; });
const all = D.flatMap(d => d.loc.filter(r => r.t > -1 && r.t < d.time + 1)), P = all.map(r => [r.x, r.y]);
let fit = null;
{ const one = D[0].loc.filter(r => r.t >= 0 && r.t <= D[0].time), len = [0]; for (let i = 1; i < one.length; i++) len.push(len[i - 1] + Math.hypot(one[i].x - one[i - 1].x, one[i].y - one[i - 1].y));
  for (const flip of [1, -1]) for (const way of [1, -1]) for (let shift = 0; shift < N; shift += 12) { const A = [], B = []; for (let k = 0; k < 80; k++) { const i = len.findIndex(q => q >= k / 80 * len.at(-1)), j = mod(Math.round(way * k / 80 * N) + shift); A.push([one[i].x, one[i].y * flip]); B.push([cx[j], cy[j]]); } const f = similarity(A, B), e = Math.sqrt(A.reduce((s, q, i) => { const m = f.map(q); return s + (m[0] - B[i][0]) ** 2 + (m[1] - B[i][1]) ** 2; }, 0) / 80); if (!fit || e < fit.e) fit = { e, f, flip, way }; } }
if (fit.flip < 0) throw new Error('telemetry is mirrored against the track file'); 
if (fit.way < 0) throw new Error('track file runs the wrong way round: reverse it');
let f = fit.f; for (let k = 0; k < 25; k++) f = similarity(P, P.map(q => { const m = f.map(q), r = project(...m); return [r.p.x, r.p.y]; }));
{ const off = P.map(q => project(...f.map(q)).n); console.log(`telemetry fits with scale ${f.scale.toFixed(5)}, turn ${f.angle.toFixed(2)} deg; offsets rms ${Math.sqrt(off.reduce((s, v) => s + v * v, 0) / off.length).toFixed(2)} m, max ${Math.max(...off.map(Math.abs)).toFixed(1)} m`); }
for (const d of D) {
  let last = null, turns = 0; for (const r of d.loc) { [r.X, r.Y] = f.map([r.x, r.y]); const q = project(r.X, r.Y); r.s = q.s; r.n = q.n; if (last !== null) { if (r.s < last - LEN / 2) turns++; if (r.s > last + LEN / 2) turns--; } last = r.s; r.S = r.s + turns * LEN; }
  const ts = d.loc.map(r => r.t), Ss = d.loc.map(r => r.S); let bl = null;
  for (let lag = -1.2; lag <= 1.2; lag += 0.02) { const ct = d.car.map(r => r.t + lag), cv = d.car.map(r => r.speed / 3.6); let e = 0, k = 0; for (let i = 1; i + 1 < d.loc.length; i++) { const a = d.loc[i - 1], b = d.loc[i + 1], t = (a.t + b.t) / 2; if (t < 0 || t > d.time) continue; e += ((b.S - a.S) / (b.t - a.t) - interp(ct, cv, t)) ** 2; k++; } e = Math.sqrt(e / k); if (!bl || e < bl.e) bl = { e, lag }; }
  for (const r of d.car) r.t += bl.lag; d.S0 = interp(ts, Ss, 0); d.S1 = interp(ts, Ss, d.time);
  console.log(`#${d.driver} ${d.time} s, clocks ${bl.lag.toFixed(2)} s apart, speeds agree to ${(bl.e * 3.6).toFixed(1)} km/h, lap covers ${(d.S1 - d.S0).toFixed(1)} m of ${LEN.toFixed(1)}`);
}
// Put distance 0 on the timing line.
const S0 = ((D[0].S0 % LEN) + LEN) % LEN; { const X = [], Y = [], A = [], B = []; for (let i = 0; i < N; i++) { const p = spot(S0 + i * DS), q = (S0 + i * DS) / DS, j = Math.floor(q), u = q - j; X.push(p.x); Y.push(p.y); A.push(wL[mod(j)] * (1 - u) + wL[mod(j + 1)] * u); B.push(wR[mod(j)] * (1 - u) + wR[mod(j + 1)] * u); } cx = X; cy = Y; wL = A; wR = B; }
for (const d of D) for (const r of d.loc) r.S -= d.S0;
const z = smooth(N, D.flatMap(d => d.loc.filter(r => r.t > -1 && r.t < d.time + 1).map(r => [r.S / DS, r.z])), 30000);

// ---- 3. how fast is a line? The simulator's own forces, on the real path in metres
const NAMES = ['mu', 'muX', 'cL', 'cD', 'P', 'drs'], up = z.map((_, i) => (z[mod(i + 2)] - z[mod(i - 2)]) / (4 * DS));
export function geometry(x, y) { const k = [], d = []; for (let i = 0; i < N; i++) { const a = mod(i - 1), b = mod(i + 1), ax = x[i] - x[a], ay = y[i] - y[a], bx = x[b] - x[i], by = y[b] - y[i], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by); k.push(2 * (ax * by - ay * bx) / (la * lb * Math.hypot(x[b] - x[a], y[b] - y[a]))); d.push(lb); } return { k: exactBend(k), d }; }
export function perfect(q, g, on) {
  const [mu, muX, cL, cD, Pm, drs] = q, { k, d } = g, v = new Float64Array(N);
  for (let i = 0; i < N; i++) { const left = Math.abs(k[i]) - mu * cL; v[i] = left > 1e-6 ? Math.min(105, Math.sqrt(mu * G / left)) : 105; }
  const share = (i, s) => Math.sqrt(Math.max(0, 1 - (s * s * Math.abs(k[i]) / (mu * (G + cL * s * s))) ** 2));
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < 2 * N; j++) { const i = j % N, s = v[i], a = Math.min(muX * .62 * (G + cL * s * s) * share(i, s), Pm / Math.max(s, 5)) - cD * (on[i] ? drs : 1) * s * s - G * up[i] - .15; v[mod(i + 1)] = Math.min(v[mod(i + 1)], Math.sqrt(Math.max(25, s * s + 2 * a * d[i]))); }
    for (let j = 2 * N - 1; j >= 0; j--) { const i = j % N, p = mod(i - 1), s = v[i], a = muX * (G + cL * s * s) * share(i, s) + cD * s * s + G * up[p] + .15; v[p] = Math.min(v[p], Math.sqrt(s * s + 2 * a * d[p])); }
  }
  let t = 0; for (let i = 0; i < N; i++) t += 2 * d[i] / (v[i] + v[mod(i + 1)]); return { v, t };
}
/** Path of samples [distance, offset], smoothed in real space the same way for everyone. */
// 100 reads laps of known time about half a second too fast (see --check), which costs the shared car a little grip:
// any error left over is in the real driver's favour.
export const LAMBDA = 100;
export function lineFrom(samples, lam = LAMBDA) { const p = samples.map(([s, n]) => { const q = spot(s); return [s / DS, q.x - q.ty * n, q.y + q.tx * n]; }); return geometry(smooth(N, p.map(a => [a[0], a[1]]), lam), smooth(N, p.map(a => [a[0], a[2]]), lam)); }
const own = d => d.loc.filter(r => r.t > -1 && r.t < d.time + 1).map(r => [r.S, r.n]);

// ---- 4. the fastest line the road allows, starting from a trained driver's line and improving on it, never from a real driver's lap
/** Nudges the line with smooth bumps of several sizes and keeps whatever lowers the lap time of a perfect driver in car q. */
export function bestLine(q, n0, sweeps = 5) {
  const nx = [], ny = [], up_ = i => mod(i); for (let i = 0; i < N; i++) { const a = up_(i - 1), b = up_(i + 1), l = Math.hypot(cx[b] - cx[a], cy[b] - cy[a]); nx.push(-(cy[b] - cy[a]) / l); ny.push((cx[b] - cx[a]) / l); }
  let n = n0.slice(), best = 1e9; const shape = m => geometry(cx.map((v, i) => v + nx[i] * m[i]), cy.map((v, i) => v + ny[i] * m[i])), fit = m => m.map((v, i) => Math.max(-wR[i], Math.min(wL[i], v)));
  // A driver's path has tiny steps in it; the smoothing that gives the best lap is the right amount.
  for (const lam of [0, 1, 10, 60, 300, 1500]) { const m = fit(lam ? smooth(N, n0.map((v, i) => [i, v]), lam) : n0), t = perfect(q, shape(m), on).t; if (t < best) { best = t; n = m; } }
  const X = cx.map((v, i) => v + nx[i] * n[i]), Y = cy.map((v, i) => v + ny[i] * n[i]), put = (i, v) => { n[i] = v; X[i] = cx[i] + nx[i] * v; Y[i] = cy[i] + ny[i] * v; };
  for (let k = 0; k < sweeps; k++) { const was = best; for (const w of [24, 12, 7]) for (let c0 = k % 3; c0 < N; c0 += w >> 1) for (const amp of [0.3, -0.3, 0.08, -0.08]) { const keep = []; for (let j = -w; j <= w; j++) { const i = mod(c0 + j); keep.push([i, n[i]]); put(i, Math.max(-wR[i], Math.min(wL[i], n[i] + amp * Math.cos(j / w * Math.PI / 2) ** 2))); } const t = perfect(q, geometry(X, Y), on).t; if (t < best - 1e-5) best = t; else for (const [i, v] of keep) put(i, v); } if (was - best < 0.01) break; }
  return { n, g: geometry(X, Y), t: best };
}

// ---- 5. the car. Position samples come four times a second and are metres out, so a driver's own recorded line looks
// tighter than it was and would give the car grip it never had. Speeds are measured well. So: fit the car's speeds on the
// fastest line the road allows, then trim grip until a perfect lap on that line equals the best three sectors anyone set.
const pole = D[0], tr = pole.car.filter(r => r.t > 0 && r.t < pole.time).map(r => ({ s: interp(pole.loc.map(q => q.t), pole.loc.map(q => q.S), r.t), v: r.speed / 3.6, drs: r.drs >= 10 }));
const on = Array.from({ length: N }, (_, i) => tr.reduce((b, r) => { const g = Math.abs(((r.s - i * DS + LEN * 1.5) % LEN) - LEN / 2); return g < b.g ? { g, r } : b; }, { g: 1e9 }).r.drs ? 1 : 0);
const everyLap = J('laps.json'), sector = i => Math.min(...everyLap.map(l => l['duration_sector_' + i]).filter(t => t > 5)), ideal = sector(1) + sector(2) + sector(3); if (!(ideal <= pole.time && ideal > pole.time * 0.985)) throw new Error('best sectors look wrong: ' + ideal);
const first = [1.8, 1.6, .0033, .0012, 700, .8], loose = [.25, .25, .0007, .0003, 90, .06]; let car0 = first, line = null, lo = 1;
for (let round = 0; round < 3; round++) {
  line = bestLine(car0, line ? line.n : J('line.json')); const g0 = line.g, miss = q => { if (q.some(v => v <= 0)) return 1e9; const { v } = perfect(q, g0, on); let e = 0; for (const r of tr) { const p = ((r.s / DS) % N + N) % N, i = Math.floor(p), u = p - i; e += (v[mod(i)] * (1 - u) + v[mod(i + 1)] * u - r.v) ** 2; } return Math.sqrt(e / tr.length); };
  const miss2 = q => Math.sqrt(miss(q) ** 2 + .5 * q.reduce((t, v, i) => t + ((v - first[i]) / loose[i]) ** 2, 0)); let S = [car0, ...car0.map((_, i) => car0.map((v, j) => j === i ? v * 1.12 : v))].map(q => ({ q, e: miss2(q) }));
  for (let k = 0; k < 420; k++) { S.sort((a, b) => a.e - b.e); const c = first.map((_, i) => S.slice(0, 6).reduce((s, w) => s + w.q[i] / 6, 0)), w = S[6], mk = a => { const q = c.map((v, i) => v + a * (w.q[i] - v)); return { q, e: miss2(q) }; }; let r = mk(-1); if (r.e < S[0].e) { const e2 = mk(-2); S[6] = e2.e < r.e ? e2 : r; } else if (r.e < S[5].e) S[6] = r; else { r = mk(.5); if (r.e < w.e) S[6] = r; else S = S.map((s, i) => i ? (q => ({ q, e: miss2(q) }))(s.q.map((v, j) => (v + S[0].q[j]) / 2)) : s); } }
  S.sort((a, b) => a.e - b.e); const q = S[0].q, cut = g => [q[0] * g, q[1] * g, ...q.slice(2)]; let a = .6, b = 1.5; for (let i = 0; i < 40; i++) { const g = (a + b) / 2; perfect(cut(g), g0, on).t > ideal ? a = g : b = g; } lo = a; car0 = cut(a);
  console.log(`round ${round + 1}: best line ${line.t.toFixed(2)} s, speeds match to ${(miss(q) * 3.6).toFixed(1)} km/h, grip trim ${a.toFixed(3)}`);
}
line = bestLine(car0, line.n, 8); { let a = .8, b = 1.2; const q = car0; for (let i = 0; i < 40; i++) { const g = (a + b) / 2; perfect([q[0] * g, q[1] * g, ...q.slice(2)], line.g, on).t > ideal ? a = g : b = g; } car0 = [q[0] * a, q[1] * a, ...q.slice(2)]; }
const cut = g => [car0[0] * g, car0[1] * g, ...car0.slice(2)]; lo = 1; const g0 = line.g;
const car = cut(1), now = perfect(car, g0, on), gs = v => (car[0] * (1 + car[2] * (v / 3.6) ** 2 / G)).toFixed(1);
console.log(`car ${NAMES.map((n, i) => n + ' ' + car[i].toPrecision(3)).join('  ')} | perfect lap ${now.t.toFixed(3)}, best sectors by anyone ${ideal.toFixed(3)}, pole ${pole.time} | cornering ${gs(80)} g at 80, ${gs(180)} g at 180, ${gs(280)} g at 280 km/h | top speed ${(Math.max(...now.v) * 3.6).toFixed(0)} (real ${Math.max(...tr.map(r => r.v * 3.6)).toFixed(0)})`);

const r3 = v => +v.toFixed(3), laps = D.map(d => { const ts = d.loc.map(r => r.t), Ss = d.loc.map(r => r.S), pts = own(d), nn = smooth(N, pts.map(([s, n]) => [s / DS, n]), 30), n = s => { const q = s / DS, i = Math.floor(q), u = q - i; return nn[mod(i)] * (1 - u) + nn[mod(i + 1)] * u; };
  return { driver: d.driver, time: d.time, sectors: [d.lap.duration_sector_1, d.lap.duration_sector_2, d.lap.duration_sector_3], rows: d.car.filter(r => r.t > -.5 && r.t < d.time + .5).map(r => { const s = interp(ts, Ss, r.t); return [r3(r.t), +s.toFixed(1), +n(s).toFixed(2), r.speed, r.throttle, r.brake ? 1 : 0, r.n_gear, r.drs >= 10 ? 1 : 0]; }) }; });
writeFileSync(new URL(`../data/${slug}.json`, import.meta.url), JSON.stringify({ sources: { track: 'TUMFTM racetrack-database, LGPL-3.0', laps: 'OpenF1, CC BY-NC-SA 4.0, non-commercial use' }, slug, name, length: r3(LEN), n: N, x: cx.map(r3), y: cy.map(r3), left: wL.map(r3), right: wR.map(r3), z: z.map(r3), drs: on, ideal: +ideal.toFixed(3), best: line.n.map(r3), bestV: Array.from(now.v, r3), car: Object.fromEntries(NAMES.map((n, i) => [n, +car[i].toPrecision(6)])), lapColumns: ['t', 's', 'offset', 'kmh', 'throttle', 'brake', 'gear', 'drs'], laps }));

// ---- 6. which smoothing is fair? Laps with a known time (agents', in the simulator), seen through 4-a-second telemetry
if (process.argv[4] === '--check') {
  const { brain } = await import('./referee.mjs'), F = await import('../src/f1.js'), c = F.makeCircuit(JSON.parse(readFileSync(new URL(`../data/${slug}.json`, import.meta.url)))), q = NAMES.map(n => c.car[n]), LAMS = [10, 30, 100, 300, 1000];
  let seed = 3; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, noise = m => m * Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(6.283 * rnd());
  spot(0); console.log('smoothing'.padEnd(34) + LAMS.map(l => String(l).padStart(8)).join(''));
  for (const file of process.argv.slice(5)) { const net = brain(file), r = F.flyingLap(c, x => net.forward(x), true); if (!r.time) { console.log(file.split('/').pop(), 'no lap, off at', r.dist.toFixed(0)); continue; }
    const full = r.rows.filter(a => a[1] > LEN - 60 && a[1] < 2 * LEN + 60).map(a => [a[1] - LEN, a[2]]), few = full.filter((_, i) => i % 15 === 0);
    console.log(`${file.split('/').slice(-2).join('/')} true ${r.time.toFixed(2)}, full line ${perfect(q, lineFrom(full, 1), on).t.toFixed(2)}`.padEnd(34).slice(0, 46));
    for (const m of [0, 0.15, 0.3]) console.log(`   4 a second, ${m} m noise`.padEnd(34) + LAMS.map(l => perfect(q, lineFrom(few.map(([s, n]) => [s, n + noise(m)]), l), on).t.toFixed(2).padStart(8)).join('')); }
  console.log('   Verstappen'.padEnd(34) + LAMS.map(l => perfect(q, lineFrom(own(pole), l), on).t.toFixed(2).padStart(8)).join(''));
  const res = own(pole), fitN = lineFrom(res, 30); const sm = smooth(N, res.map(([s, n]) => [s / DS, n]), 30); let e = 0; for (const [s, n] of res) { const p = s / DS, i = Math.floor(p), u = p - i; e += (sm[mod(i)] * (1 - u) + sm[mod(i + 1)] * u - n) ** 2; } console.log('his position samples sit', Math.sqrt(e / res.length).toFixed(2), 'm from a smooth line');
}
