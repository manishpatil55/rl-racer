// The pit wall's brain. At any moment it may use only laps that have already finished. It learns each driver's pace and
// tyre wear from those (a Kalman filter), then plays the rest of the race out a few thousand times.
export const DRY = { S: 'Soft', M: 'Medium', H: 'Hard' };
const FUEL = 0.055, COLD = 1.0, DIRTY = 0.35, LIFE = { S: 18, M: 30, H: 42 }, OFF = { S: -1, M: 0, H: 1 };
/** Starting beliefs for the Suzuka races, each measured from the other two, never from the one being predicted. Other circuits: tools/races.mjs. */
export const PRIORS = { 2023: { wear: 0.055, loss: 22.9 }, 2024: { wear: 0.072, loss: 22.9 }, 2025: { wear: 0.100, loss: 22.4 } };
export function makeRandom(seed) { let a = seed >>> 0, spare = null; const u = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; return { u, n() { if (spare !== null) { const s = spare; spare = null; return s; } const r = Math.sqrt(-2 * Math.log(1 - u())), q = 6.283185307 * u(); spare = r * Math.sin(q); return r * Math.cos(q); } }; }
const mid = a => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };

/** Everything knowable when the leader finishes lap `lap`: nothing after that instant is read. */
export function snapshot(race, lap) {
  const now = Math.min(...race.drivers.flatMap(d => d.L.filter(l => l[0] === lap).map(l => l[2]))) + 0.01, cars = [];
  for (const d of race.drivers) { const done = d.L.filter(l => l[2] <= now), on = d.L.find(l => l[1] <= now && l[2] > now), last = done[done.length - 1]; if (!last) continue;
    const idle = now - last[2] - race.slow.reduce((t, z) => t + Math.max(0, Math.min(now, z[1]) - Math.max(last[2], z[0])), 0), gone = idle > 170; cars.push({ d, done, lap: last[0], end: last[2], tyre: (on || last)[3], age: on ? on[4] : last[4] + 1, gone, used: new Set(done.concat(on ? [on] : []).map(l => l[3])), stops: done.filter((l, i) => l[5]).length }); }
  cars.sort((a, b) => a.gone - b.gone || b.lap - a.lap || a.end - b.end); const lead = cars[0]; for (const [i, k] of cars.entries()) { k.pos = i + 1; k.down = lead.lap - k.lap; const same = k.d.L.find(l => l[0] === k.lap), him = lead.done.find(l => l[0] === k.lap); k.gap = him ? same[2] - him[2] : 0; }
  return { race, lap, now, cars, left: race.laps - lap };
}
/** Pace, wear and hard-tyre offset per driver, with an honest uncertainty for each. */
export function learn(snap) {
  const { race, cars } = snap, prior = race.prior || PRIORS[race.year], ends = {}; for (const k of cars) for (const l of k.done) (ends[l[0]] = ends[l[0]] || []).push(l[2]); for (const e of Object.values(ends)) e.sort((a, b) => a - b);
  for (const k of cars) { const use = k.done.filter(l => l[0] > 3 && !l[5] && !l[6] && !race.slow.some(z => l[1] < z[1] && l[2] > z[0])), m = mid(use.map(l => l[2] - l[1])); k.use = use.filter(l => l[2] - l[1] < m * 1.05).map(l => { const near = ends[l[0]].some(e => l[2] - e > 0.05 && l[2] - e < 1.4); return [l[2] - l[1] - FUEL * (race.laps - l[0]) - (near ? DIRTY : 0), l[4], OFF[l[3]] ?? 0]; }); }
  const all = cars.flatMap(k => k.use.map(u => u[0] - prior.wear * u[1])), field = all.length ? mid(all) : 92; let wear = prior.wear, off = 0.35;
  for (let pass = 0; pass < 2; pass++) { for (const k of cars) { const x = [field + 0.055 * (k.d.grid - 8), wear, off], P = [[0.8 ** 2, 0, 0], [0, 0.028 ** 2, 0], [0, 0, 0.25 ** 2]];
      for (const [y, age, o] of k.use) { const h = [1, age, o]; P[0][0] += 0.0016; const Ph = P.map(r => r[0] * h[0] + r[1] * h[1] + r[2] * h[2]), e = y - (x[0] + x[1] * age + x[2] * o); let S = h[0] * Ph[0] + h[1] * Ph[1] + h[2] * Ph[2] + 0.36 ** 2; const z = Math.abs(e) / Math.sqrt(S); if (z > 2.5) S *= z / 2.5; const K = Ph.map(p => p / S); for (let i = 0; i < 3; i++) x[i] += K[i] * e; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) P[i][j] -= K[i] * Ph[j]; }
      k.x = x; k.P = P; const a = Math.sqrt(Math.max(P[0][0], 1e-9)), b = P[1][0] / a, c = P[2][0] / a, d = Math.sqrt(Math.max(P[1][1] - b * b, 1e-9)), e = (P[2][1] - b * c) / d; k.C = [a, b, d, c, e, Math.sqrt(Math.max(P[2][2] - c * c - e * e, 1e-9))]; }
    const live = cars.filter(k => k.use.length > 6); if (live.length > 5) { const w = live.length / (live.length + 6); wear = w * mid(live.map(k => k.x[1])) + (1 - w) * prior.wear; off = w * mid(live.map(k => k.x[2])) + (1 - w) * 0.35; } }
  snap.wear = wear; snap.off = off; snap.loss = prior.loss; return snap;
}
const over = (c, a) => { const e = a - LIFE[c]; return e > 0 ? e * 0.12 : 0; };
/** Seconds to run n laps on tyre c starting at age a, beyond the driver's base pace. */
const stint = (k, c, a, n) => { let t = OFF[c] * k.x[2] * n; for (let i = 0; i < n; i++) t += k.x[1] * (a + i) + over(c, a + i); return t; };
/** Every sensible way to run the rest of the race, quickest first. */
export function plans(snap, k) {
  const R = snap.race.laps - k.lap, wet = !(k.tyre in LIFE), out = [], tyre = wet ? 'M' : k.tyre, ok = extra => new Set([...k.used, ...extra]).size > 1; if (R <= 0) return [{ stops: [], cost: 0 }];
  if (ok([])) out.push({ stops: [], cost: stint(k, tyre, k.age, R) }); const step = R > 30 ? 2 : 1;
  for (let i = 1; i < R; i += 1) for (const c of ['S', 'M', 'H']) if (ok([c])) out.push({ stops: [[k.lap + i, c]], cost: stint(k, tyre, k.age, i) + snap.loss + COLD + stint(k, c, 0, R - i) });
  for (let i = 1; i < R - 10; i += step) for (let j = i + 8; j < R - 3; j += step) for (const [c, e] of [['H', 'H'], ['M', 'H'], ['H', 'M'], ['M', 'M'], ['M', 'S'], ['H', 'S']]) if (ok([c, e])) out.push({ stops: [[k.lap + i, c], [k.lap + j, e]], cost: stint(k, tyre, k.age, i) + 2 * (snap.loss + COLD) + stint(k, c, 0, j - i) + stint(k, e, 0, R - j) });
  return out.sort((a, b) => a.cost - b.cost);
}
/** Teams choose a tyre sequence first and the lap second, and want a clear gain before giving up track position for an extra stop. */
function menuFor(list) { const need = Math.min(...list.map(p => p.stops.length)), groups = {}; for (const q of list) { const id = q.stops.map(s => s[1]).join('') || 'stay'; (groups[id] = groups[id] || []).push(q); } const G = Object.values(groups).map(g => ({ g, c: g[0].cost + 5 * (g[0].stops.length - need) })), best = Math.min(...G.map(x => x.c)); let sum = 0; for (const x of G) sum += x.w = Math.exp(-(x.c - best) / 3.2); let acc = 0; const out = []; for (const x of G) { const near = x.g.filter(q => q.cost < x.g[0].cost + 8), t = near.reduce((a, q) => a + Math.exp(-(q.cost - x.g[0].cost) / 2.5), 0); for (const q of near) out.push({ q, w: (acc += x.w / sum * Math.exp(-(q.cost - x.g[0].cost) / 2.5) / t) }); } return out; }
/** Plays the rest of the race `N` times. Returns each driver's chances of finishing in each place. */
export function playOut(snap, N = 1200, seed = 1, fixed = null) {
  const r = makeRandom(seed), live = snap.cars.filter(k => !k.gone), n = live.length, total = snap.race.laps, places = live.map(() => new Float64Array(n + 1)), soon = new Float64Array(n), want = {};
  for (const k of live) if (!k.menu) k.menu = menuFor(plans(snap, k)); // which plan each team is likely to follow
  const T = new Float64Array(n), pace = new Float64Array(n), wear = new Float64Array(n), off = new Float64Array(n), age = new Int16Array(n), out = new Uint8Array(n), tyre = new Array(n), plan = new Array(n), at = new Uint8Array(n), tn = new Float64Array(n), true_ = new Float64Array(n); let order = live.map((_, i) => i);
  for (let sim = 0; sim < N; sim++) {
    live.forEach((k, i) => { const a = r.n(), b = r.n(), c = r.n(); pace[i] = k.x[0] + k.C[0] * a + 0.10 * r.n(); wear[i] = Math.max(0, k.x[1] + k.C[1] * a + k.C[2] * b); off[i] = k.x[2] + k.C[3] * a + k.C[4] * b + k.C[5] * c; age[i] = k.age; tyre[i] = k.tyre in LIFE ? k.tyre : 'M'; T[i] = k.end; out[i] = 0; at[i] = 0; if (fixed && fixed.k === k) plan[i] = fixed.stops; else { const u = r.u(); let lo = 0, hi = k.menu.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; k.menu[m].w < u ? lo = m + 1 : hi = m; } plan[i] = k.menu[lo].q.stops; } if (plan[i].length && plan[i][0][0] - snap.lap <= 3) soon[i]++; });
    order = live.map((_, i) => i); let sc = 0;
    const first = Math.min(...live.map(k => k.lap)) + 1; // cars still finishing this lap have to finish it here too
    for (let lap = first; lap <= total; lap++) {
      if (sc) sc--; else if (lap > snap.lap && r.u() < 0.014) sc = 3 + Math.floor(r.u() * 4); const bunch = sc > 0;
      for (const i of order) { if (out[i] || lap <= live[i].lap) continue; if (r.u() < 0.0018) { out[i] = 1; continue; } let t = pace[i] + FUEL * (total - lap) + wear[i] * age[i] + OFF[tyre[i]] * off[i] + over(tyre[i], age[i]); true_[i] = t; t += 0.36 * r.n(); if (bunch) t *= 1.35; age[i]++; const nx = plan[i][at[i]]; if (nx && (lap >= nx[0] || (bunch && nx[0] - lap < 12 && !(fixed && fixed.k === live[i])))) { const u = r.u(); t += (bunch ? 14 : snap.loss) + COLD + (u > 0.93 ? 4 + 8 * r.u() : 0.5 * (r.u() - 0.5)); tyre[i] = nx[1]; age[i] = 0; at[i]++; } tn[i] = t; T[i] += t; }
      if (lap <= snap.lap) continue; const key = i => (out[i] ? 1e9 : 0) + T[i]; // hold cars that caught someone but cannot pass
      for (let a = 1; a < n; a++) { const me = order[a]; let b = a - 1; while (b >= 0) { const him = order[b]; if (out[me] && !out[him]) break; if (out[him] && !out[me]) { order[b + 1] = him; order[b] = me; b--; continue; } if (key(me) >= key(him)) break; const gain = true_[him] - true_[me], stopped = tn[him] - tn[me] > 9; if (stopped || r.u() < (bunch ? 0 : 1 / (1 + Math.exp(4.5 * (0.9 - gain))))) { order[b + 1] = him; order[b] = me; if (!stopped) T[him] += 0.3; b--; } else { T[me] = T[him] + 0.4 + 0.3 * r.u(); break; } } }
      if (sc === 1) { let prev = null; for (const i of order) { if (out[i]) continue; if (prev !== null && T[i] > T[prev] + 1.0) T[i] = T[prev] + 0.9; prev = i; } }
    }
    let p = 1; for (const i of order) if (!out[i]) places[i][p++]++; for (const i of order) if (out[i]) places[i][p++]++;
  }
  return live.map((k, i) => { const q = places[i], pr = Array.from(q, v => v / N); let mean = 0, acc = 0, lo = 0, hi = 0, med = 0; for (let p = 1; p <= n; p++) { mean += p * pr[p]; acc += pr[p]; if (!lo && acc >= 0.1) lo = p; if (!med && acc >= 0.5) med = p; if (!hi && acc >= 0.9) hi = p; } return { k, code: k.d.code, win: pr[1], podium: pr[1] + (pr[2] || 0) + (pr[3] || 0), pr, mean, med, lo, hi, soon: soon[i] / N }; }).sort((a, b) => a.mean - b.mean);
}
/** One lap of the pit wall: chances for everyone. */
export function predict(race, lap, N = 1200) { const snap = learn(snapshot(race, lap)); return { snap, table: playOut(snap, N, race.key * 100 + lap) }; }
/** The best plans for one driver, each played out against everyone else's likely plans. */
export function advise(snap, code, N = 260) {
  const k = snap.cars.find(q => q.d.code === code); if (!k || k.gone) return []; const all = plans(snap, k), pick = [], seen = {}; for (const p of all) { const id = p.stops.map(s => s[1]).join('') || 'stay', n = seen[id] || 0; if (n) continue; seen[id] = 1; pick.push(p); if (pick.length === 5) break; }
  return pick.map((p, i) => { const r = playOut(snap, N, snap.lap * 31 + 7, { k, stops: p.stops }).find(q => q.code === code); return { ...p, slower: p.cost - all[0].cost, mean: r.mean, podium: r.podium, win: r.win }; });
}
/** How wrong was each guess about the finishing order? Average places out, over cars that were still running. */
export function places(race, table, snap) { const real = table.filter(q => q.k.d.place).map(q => q.k.d).sort((a, b) => a.place - b.place).map(d => d.code), rank = list => { const f = list.filter(c => real.includes(c)); return f.reduce((s, c, i) => s + Math.abs(i - real.indexOf(c)), 0) / f.length; }; return { model: rank(table.map(q => q.code)), now: rank(snap.cars.filter(k => !k.gone).map(k => k.d.code)), grid: rank([...snap.cars].filter(k => !k.gone).sort((a, b) => a.d.grid - b.d.grid).map(k => k.d.code)) }; }
