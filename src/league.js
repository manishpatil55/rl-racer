// Races between the characters, and the numbers that show whether they really are different.
// Heat is one race. The racing school's screen shows it live, and League runs hundreds of them out of sight to count results.
import { stepF1, newF1, along, TOW, DIRTY, F1_EVERY, F1_DT } from './f1.js';
import { safeSpeeds } from './live.js';
import { makeRng } from './core.js';
import { SCHOOL, R_OBS, feelAir, touch, senseRace } from './school.js';

export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4];
/** House rules. An off costs time, a fast one can end the race. Contact you caused is punished the way stewards would. */
export const HOUSE = { stuck: 5, push: 10, bumps: 3, bump: 5, worn: 0.1 }; // seconds lost in an off; penalty for pushing somebody off; touches before a penalty; that penalty; grip gone after a race of average tyre use
const lapGap = (d, L) => { d %= L; return d > L / 2 ? d - L : d < -L / 2 ? d + L : d; }, clamp = (v, a, b) => v < a ? a : v > b ? b : v, blank = () => ({ tries: 0, made: 0, held: 0, lost: 0, touches: 0, hits: 0, offs: 0, metres: 0, use: 0, penalty: 0, rolling: 0 });

export class Heat {
  /** entries: [{ who, traits, brain? }] in grid order. alone: nobody sees or touches anybody, so you compare driving, not racing. */
  constructor(c, brain, entries, { laps = 2, seed = 1, alone = false, from = null, ends = true } = {}) {
    this.c = c; this.brain = brain; this.laps = laps; this.alone = alone; this.ends = ends; this.rng = makeRng(seed); this.pace = safeSpeeds(c); this.t = 0; this.spare = 0; this.duels = new Map(); this.last = new Map(); this.news = []; this.o = new Float32Array(R_OBS); this.over = false;
    this.cars = entries.map((e, i) => { const s = from === null ? -9 - (alone ? 0 : i * 8.5) : from - i * (alone ? 0 : 11), n = alone ? 0 : i & 1 ? -2.6 : 2.6, k = newF1(s, n, from === null ? 3 : 0.8 * this.at(s)); return Object.assign(k, { ...e, i, k: along(c, c.k, s), was: { s, n, turn: 0, v: k.v, k: 0 }, act: [0, 0], eye: { s: 0, v: 0, n: 0 }, wear: 0, aero: 1, drag: 1, tow: 0, dirty: 0, flap: 0, away: false, wait: 0, out: false, done: false, time: 0, lap: 0, began: 0, times: [], clean: true, pushed: null, stat: blank() }); }); this.rank = [...this.cars];
  }
  at(s) { const { c } = this; return this.pace[((Math.floor(s / c.ds) % c.n) + c.n) % c.n]; }
  say(type, car, data = {}) { this.news.push({ type, car, t: this.t, ...data }); if (this.news.length > 40) this.news.shift(); }
  tick() {
    const { c, cars, rng, t, alone } = this, L = c.length, first = Math.round(t / F1_DT) % F1_EVERY === 0;
    if (first) {
      if (!alone) feelAir(c, cars); for (const p of cars) {
        if (p.out || p.done && this.ends || p.wait > 0) continue; const y = p.eye; y.v += (-y.v * 0.9 - y.s * 0.5) / 15 + rng.normal() * SCHOOL.eye * 0.24; y.s = clamp(y.s + y.v / 15, -3 * SCHOOL.eye, 3 * SCHOOL.eye); y.n += -y.n / 12 + rng.normal() * SCHOOL.wander * 0.4;
        p.grip = 1 - HOUSE.worn * Math.min(2.5, p.wear); p.aero = 1 - DIRTY * p.dirty; p.drag = 1 - TOW * p.tow; const a = (p.brain || this.brain)(senseRace(c, alone ? [p] : cars, alone ? 0 : p.i, p.traits, this.o, y)); p.act = [clamp(a[0], -1, 1), clamp(a[1], -1, 1)];
      }
    }
    this.t += F1_DT;
    for (const p of cars) {
      p.was = { s: p.s, n: p.n, turn: p.turn, v: p.v, k: p.k }; if (p.out || p.done && this.ends) continue;
      if (p.wait > 0) { p.wait -= F1_DT; if (p.wait <= 0) { Object.assign(p, { n: clamp(p.n, 2 - along(c, c.right, p.s), along(c, c.left, p.s) - 2), turn: 0, k: along(c, c.k, p.s), v: Math.min(28, 0.5 * this.at(p.s)), off: false, away: false }); p.eye = { s: 0, v: 0, n: 0 }; p.was = { s: p.s, n: p.n, turn: 0, v: p.v, k: p.k }; } continue; }
      stepF1(c, p, p.act[0], p.act[1]); const gone = p.s - p.was.s, use = Math.hypot(p.v * p.v * p.k, p.a || 0) / 40; p.stat.metres += gone; p.stat.rolling += F1_DT; p.stat.use += use * gone; p.wear += use * gone / (0.38 * this.laps * L);
      if (p.off) this.lose(p); else if (p.was.s < (p.lap + 1) * L - L && p.s >= p.lap * L) { const when = this.t - F1_DT * (p.s - p.lap * L) / Math.max(gone, 1e-6); if (p.lap > 0) { if (p.clean) p.times.push(when - p.began); this.say('lap', p, { time: when - p.began, clean: p.clean }); } p.began = when; p.clean = true; p.lap++; if (p.lap > this.laps && !p.done) { p.done = true; p.time = when + p.stat.penalty; this.say('finish', p); } }
    }
    if (!alone) { this.contact(); if (first) this.battles(); }
    if (first) { this.rank.sort((a, b) => (a.out - b.out) || (b.done - a.done) || (a.done ? a.time - b.time : b.s - a.s)); if (this.ends && cars.every(p => p.done || p.out)) this.over = true; if (this.t > 420 * this.laps) this.over = true; }
  }
  /** Off the road. Quick ones can break the car; otherwise it loses a few seconds. */
  lose(p) {
    const { c, alone } = this; p.stat.offs++; p.clean = false; p.away = true; const by = p.pushed && this.t - p.pushed.t < 1.5 ? p.pushed.by : null; if (by) { by.stat.penalty += HOUSE.push; this.say('pushed', by, { on: p }); }
    if (!alone && this.ends && this.rng() < 0.5 * Math.min(1, (p.v / 85) ** 2)) { p.out = true; this.say('out', p, { v: p.v }); } else { p.wait = HOUSE.stuck; this.say('off', p, { v: p.v }); } p.n = clamp(p.n, -along(c, c.right, p.s) - 1.5, along(c, c.left, p.s) + 1.5); p.v = 0;
  }
  contact() {
    const { c, cars } = this; for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
      const p = cars[i], q = cars[j]; if (p.away || q.away || p.done || q.done) continue; const h = touch(c, p, q); if (!h) continue; h.to.pushed = { by: h.by, t: this.t }; const key = i * 99 + j, fresh = this.t - (this.last.get(key) ?? -9) > 0.8; this.last.set(key, this.t); if (!fresh) continue;
      h.by.stat.touches++; h.to.stat.hits++; if (h.by.stat.touches % HOUSE.bumps === 0) { h.by.stat.penalty += HOUSE.bump; this.say('penalty', h.by); }
    }
  }
  /** A try at passing begins when a car closes to within 12 m. It ends with the pass, or when the car in front has got away or 12 s are up. */
  battles() {
    const { cars, duels, t, c } = this; for (const p of cars) for (const q of cars) {
      if (p === q) continue; const key = p.i * 99 + q.i, d = lapGap(q.s - p.s, c.length), on = duels.get(key); if (p.away || q.away || p.done || q.done) { duels.delete(key); continue; }
      if (on === undefined) { if (d > 0 && d < 12 && p.v > q.v - 1 && t > 4) duels.set(key, t); continue; } if (d < -4) { p.stat.tries++; p.stat.made++; q.stat.lost++; duels.delete(key); this.say('pass', p, { on: q }); } else if (d > 25 || t - on > 12) { p.stat.tries++; q.stat.held++; duels.delete(key); }
    }
  }
  /** Real time for the screen. Returns how far it is between two steps, so cars can be drawn in between. */
  play(dt) { this.spare = Math.min(this.spare + dt, 0.1); while (this.spare >= F1_DT) { this.spare -= F1_DT; if (!this.over) this.tick(); } return this.spare / F1_DT; }
  pose(p, u = 1) { const a = p.was, m = k => a[k] + (p[k] - a[k]) * u, v = m('v'), k = m('k'); return { s: m('s'), n: m('n'), turn: m('turn'), v, ax: p.wait > 0 ? 0 : p.a || 0, ay: v * v * k, steer: clamp(3.6 * k, -0.35, 0.35), wheel: p.act[0], drs: p.flap === 1 && c1(this.c, p.s) ? 1 : 0, gas: p.wait > 0 ? 0 : Math.max(0, p.act[1]), brake: p.wait > 0 ? 0 : Math.max(0, -p.act[1]), hot: 0, slip: 0, lost: p.away }; }
}
const c1 = (c, s) => c.drs[Math.floor((((s / c.ds) % c.n) + c.n) % c.n)];

/** Results so far for each character, from as many races as you let it run. Everyone starts from every place on the grid equally often. */
export class League {
  constructor(c, brain, profiles, { laps = 2, seed = 1, cars = 8 } = {}) { this.c = c; this.brain = brain; this.laps = laps; this.seed = seed; this.size = cars; this.set(profiles); }
  set(profiles) { this.ids = Object.keys(profiles); this.profiles = profiles; this.races = 0; this.heat = null; this.sum = Object.fromEntries(this.ids.map(k => [k, { ...blank(), starts: 0, points: 0, wins: 0, outs: 0, places: 0, best: 0, square: 0 }])); this.solo = {}; }
  /** Does some work: about `ms` milliseconds of racing. True when a race has just ended. */
  work(ms, now = () => performance.now()) {
    const end = now() + ms; if (!this.heat) { const n = this.ids.length; this.heat = new Heat(this.c, this.brain, Array.from({ length: this.size }, (_, i) => { const who = this.ids[(i + this.races + Math.floor(i / n) * Math.floor(this.races / n)) % n]; return { who, traits: this.profiles[who].traits }; }), { laps: this.laps, seed: this.seed * 1000 + this.races }); }
    while (!this.heat.over) { for (let i = 0; i < 60 && !this.heat.over; i++) this.heat.tick(); if (now() > end) return false; } this.count(this.heat); this.heat = null; this.races++; return true;
  }
  count(h) { h.rank.forEach((p, i) => { const q = this.sum[p.who]; for (const k in p.stat) q[k] += p.stat[k]; q.starts++; q.places += i + 1; if (p.out) q.outs++; else { q.points += POINTS[i] || 0; q.square += (POINTS[i] || 0) ** 2; if (!i) q.wins++; } for (const t of p.times) if (!q.best || t < q.best) q.best = t; }); }
  table() {
    return this.ids.map(id => { const q = this.sum[id], n = Math.max(1, q.starts), km = Math.max(0.001, q.metres / 1000), mean = q.points / n; return { id, name: this.profiles[id].name, starts: q.starts, points: mean, give: q.starts > 1 ? 1.96 * Math.sqrt(Math.max(0, q.square / n - mean * mean) / n) : 0, wins: q.wins / n, outs: q.outs / n, place: q.places / n, offs: q.offs / km * 100, touches: q.touches / km * 100, penalties: q.penalty / n, passes: q.tries ? q.made / q.tries : 0, tried: q.tries, defends: q.held + q.lost ? q.held / (q.held + q.lost) : 0, use: q.use / km / 1000, ...(this.solo[id] || {}) }; });
  }
}
/** How one character drives with the road to itself: lap time, how much it varies, how often it leaves the road, how hard it is on the tyres. */
export function stint(c, brain, traits, { cars = 6, laps = 2, seed = 7 } = {}) {
  const L = c.length, h = new Heat(c, brain, Array.from({ length: cars }, () => ({ who: '', traits })), { laps: 99, seed, alone: true, from: -400, ends: false }); while (h.cars.some(p => p.s < laps * L) && h.t < 170 * laps + 60) h.tick();
  const t = h.cars.flatMap(p => p.times), m = t.reduce((a, b) => a + b, 0) / (t.length || 1), far = h.cars.reduce((a, p) => a + p.stat.metres, 0), sum = k => h.cars.reduce((a, p) => a + p.stat[k], 0); return { pace: L * sum('rolling') / far, lap: t.length ? m : 0, quick: t.length ? Math.min(...t) : 0, vary: t.length > 1 ? Math.sqrt(t.reduce((a, b) => a + (b - m) ** 2, 0) / (t.length - 1)) : 0, clean: t.length, alone: sum('offs') / far * 1e5, tyres: sum('use') / far };
}
