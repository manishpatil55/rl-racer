// Teaches a blank driver the F1 car while you watch. The method is PPO (proximal policy optimisation):
//   1. drive:  many copies of the driver practise at once, each nudging its choices at random.
//   2. score:  a second network, the critic, guesses how many points should follow. Did each choice do better or worse than that?
//   3. adjust: make the better choices likelier and the worse ones rarer, but only a little at a time.
// Then the driver takes a test lap with nothing random in it, and practises whatever it got wrong.
import { makeRng } from './core.js';
import { stepF1, senseF1, newF1, F1_OBS, F1_EVERY, G } from './f1.js';
import { makeSums, BatchNet } from './fast.js';
import { Net } from './ppo.js';

export const LIVE = { cars: 128, steps: 64, passes: 4, batch: 512, hidden: 48, rate: 2.5e-3, slowRate: 2e-4, gamma: 0.99, lambda: 0.95, clip: 0.2, curious: 0.5, settled: 0.025, calm: 1.2e7, stuck: 0.4, crash: 10, drill: 0.3, odd: 0.3, seconds: 25, drift: 0.015 };
/** What a crash costs, in metres of progress: a flat part and a part that grows with the square of its speed. A metre driven earns one point. */
export const crashCost = (v, crash) => crash * (0.5 + (v / 25) ** 2);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, IN = F1_OBS + 1, DT = 1 / 15, HALF = 0.9189385;

/** A safe speed at each point, used only to pick how fast a practice run begins. */
export function safeSpeeds(c) {
  const q = c.car, n = c.n, v = c.k.map(k => { const left = Math.abs(k) - q.mu * q.cL; return left > 1e-6 ? Math.min(85, Math.sqrt(q.mu * G / left)) : 85; });
  for (let j = 2 * n; j > 0; j--) { const i = j % n, p = (i + n - 1) % n; v[p] = Math.min(v[p], Math.sqrt(v[i] ** 2 + 50 * c.ds)); }
  for (let j = 0; j < 2 * n; j++) { const i = j % n, p = (i + 1) % n; v[p] = Math.min(v[p], Math.sqrt(v[i] ** 2 + 16 * c.ds)); } return v;
}

export class LiveLearner {
  constructor(c, seed = 1, settings = {}, plain = false) {
    const s = this.s = { ...LIVE, ...settings }, total = this.total = s.cars * s.steps, most = Math.max(s.cars, s.batch); this.c = c; this.rng = makeRng(seed); this.pace = safeSpeeds(c);
    const q = this.q = makeSums(2 * BatchNet.room(IN, s.hidden, 2, most) + (total + most + 2 * s.cars) * (IN + 4), plain);
    this.actor = new BatchNet(q, IN, s.hidden, 2, most); this.critic = new BatchNet(q, IN, s.hidden, 1, most); this.obs = q.take(total * IN); this.pick = q.take(s.batch * IN); this.now = q.take(s.cars * IN);
    this.actor.init(this.rng, 0.01); this.critic.init(this.rng, 1); this.spread = new Float32Array(2).fill(Math.log(s.curious)); this.gS = new Float32Array(2);
    this.act = new Float32Array(total * 2); this.logp = new Float32Array(total); this.rew = new Float32Array(total); this.val = new Float32Array(total); this.end = new Uint8Array(total); this.adv = new Float32Array(total); this.ret = new Float32Array(total); this.order = new Uint32Array(total);
    this.m = [this.actor, this.critic].map(n => ({ net: n, a: new Float32Array(n.count), b: new Float32Array(n.count) })); this.mS = { a: new Float32Array(2), b: new Float32Array(2) }; this.t = 0; this.opt = 0; this.grown = 0; this.clean = false; this.round = 0; this.decisions = 0;
    this.runs = 0; this.pool = []; this.drills = []; this.past = Array.from({ length: s.cars }, () => []); this.cars = Array.from({ length: s.cars }, () => newF1()); this.age = new Int32Array(s.cars); this.senses = new Float32Array(F1_OBS); this.wrecks = []; this.tally = { crashes: 0, metres: 0 };
    for (let e = 0; e < s.cars; e++) this.restart(e);
  }
  /** A practice run starts anywhere on the road, or a few seconds before an earlier crash or a mistake in the test lap, to try that bit again. */
  restart(e) {
    const { rng, c, pool } = this; this.runs++; this.age[e] = 0; this.past[e].length = 0;
    if (this.drills.length && rng() < this.s.drill) { this.cars[e] = { ...this.drills[Math.floor(rng() * this.drills.length)] }; this.cars[e].n += (rng() - 0.5) * 0.6; return; }
    if (pool.length > 32 && rng() < 0.35) { const p = this.cars[e] = { ...pool[Math.floor(rng() * pool.length)] }; if (rng() < 0.6) p.v = Math.max(8, p.v * (0.25 + 0.7 * rng())); return; }
    const s = rng() * c.length; this.cars[e] = newF1(s, (rng() - 0.5) * 6, this.pace[Math.floor(s / c.ds) % c.n] * (0.45 + 0.5 * rng())); this.cars[e].turn = (rng() - 0.5) * 0.06;
    if (this.clean && rng() < this.s.odd) { const k = this.cars[e]; k.grip = 1.03 - 0.5 * rng() ** 2; k.power = 0.88 + 0.14 * rng(); k.aero = 0.8 + 0.28 * rng(); k.v *= Math.sqrt(k.grip); } // once it can lap: worn tyres, rain, a tired engine, wind
  }
  look(e, to, at) { const o = this.senses; senseF1(this.c, this.cars[e], o); to.set(o, at * IN); to[at * IN + IN - 1] = 1; }
  /** Step 1, drive: every car makes up to n choices, each nudged at random. True once the round is full. */
  collect(n = 1e9) {
    const { s, c, rng, now, cars, actor, critic, spread, act, rew, val, tally } = this, wide = [Math.exp(spread[0]), Math.exp(spread[1])], unit = 0.45 * (1 - s.gamma);
    for (; n > 0 && this.t < s.steps; n--, this.t++) {
      const row = this.t * s.cars; for (let e = 0; e < s.cars; e++) this.look(e, now, e); this.obs.set(now, row * IN); const mean = actor.forward(now, s.cars), worth = critic.forward(now, s.cars), late = [];
      for (let e = 0; e < s.cars; e++) {
        const at = row + e, z0 = rng.normal(), z1 = rng.normal(), a0 = act[at * 2] = mean[e * actor.o] + wide[0] * z0, a1 = act[at * 2 + 1] = mean[e * actor.o + 1] + wide[1] * z1, car = cars[e], was = car.s;
        this.logp[at] = -0.5 * (z0 * z0 + z1 * z1) - spread[0] - spread[1] - 2 * HALF; val[at] = worth[e * critic.o]; if (this.age[e] % 15 === 0) { this.past[e].push({ ...car }); if (this.past[e].length > 8) this.past[e].shift(); }
        for (let k = 0; k < F1_EVERY && !car.off; k++) stepF1(c, car, a0, a1);
        rew[at] = (car.s - was) * unit; tally.metres += car.s - was; const old = ++this.age[e] >= s.seconds * 15; this.end[at] = car.off || old ? 1 : 0;
        if (car.off) { rew[at] -= crashCost(car.v, s.crash) * unit; tally.crashes++; this.wrecks.push(car.s % c.length, car.n); const p = this.past[e], back = p.length - 2 - Math.floor(rng() * 5); if (back >= 0) { if (this.pool.length < 256) this.pool.push(p[back]); else this.pool[Math.floor(rng() * 256)] = p[back]; } this.restart(e); }
        else if (old) { this.look(e, now, late.length); late.push(at); this.restart(e); } // time was up, not a mistake: the critic says what would have followed
      }
      if (late.length) { const w = critic.forward(now, late.length); late.forEach((at, k) => { rew[at] += s.gamma * w[k * critic.o]; }); }
      this.decisions += s.cars;
    }
    return this.t >= s.steps;
  }
  /** Steps 2 and 3. Score: was each choice better or worse than the critic expected? Adjust: do more of the better ones, but not too much at once. */
  improve() {
    const { s, total, rng, now, adv, ret, val, rew, end, order, actor, critic, spread, gS, act, pick, obs } = this; for (let e = 0; e < s.cars; e++) this.look(e, now, e); const tail = critic.forward(now, s.cars);
    for (let e = 0; e < s.cars; e++) { let next = tail[e * critic.o], gae = 0; for (let t = s.steps - 1; t >= 0; t--) { const at = t * s.cars + e, go = end[at] ? 0 : 1; gae = rew[at] + s.gamma * next * go - val[at] + s.gamma * s.lambda * go * gae; adv[at] = gae; ret[at] = gae + val[at]; next = val[at]; } }
    let mean = 0, sq = 0, good = 0; for (const a of adv) mean += a / total; for (const a of adv) { sq += (a - mean) ** 2 / total; if (a > 0) good++; } const sd = Math.sqrt(sq) + 1e-6, far0 = Math.min(1, (this.grown += total * (this.clean ? 1 : s.stuck)) / s.calm), rate = s.rate * (s.slowRate / s.rate) ** far0, floor = Math.log(s.curious * (s.settled / s.curious) ** far0);
    let moved = 0, held = 0, seen = 0, passes = 0; for (let i = 0; i < total; i++) order[i] = i;
    for (; passes < s.passes && moved < s.drift; passes++) {
      for (let i = total - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)), k = order[i]; order[i] = order[j]; order[j] = k; } let drift = 0;
      for (let b = 0; b < total; b += s.batch) {
        const n = Math.min(s.batch, total - b); for (let i = 0; i < n; i++) { const a = order[b + i] * IN; pick.set(obs.subarray(a, a + IN), i * IN); }
        const m = actor.forward(pick, n), w = critic.forward(pick, n), da = actor.dOut, dc = critic.dOut; da.fill(0); dc.fill(0); gS[0] = gS[1] = 0; const tight = [Math.exp(-spread[0]), Math.exp(-spread[1])];
        for (let i = 0; i < n; i++) { const at = order[b + i], z0 = (act[at * 2] - m[i * actor.o]) * tight[0], z1 = (act[at * 2 + 1] - m[i * actor.o + 1]) * tight[1], lp = -0.5 * (z0 * z0 + z1 * z1) - spread[0] - spread[1] - 2 * HALF, d = lp - this.logp[at], ratio = Math.exp(Math.min(20, d)), A = (adv[at] - mean) / sd; drift += ratio - 1 - d;
          const stop = (A > 0 && ratio > 1 + s.clip) || (A < 0 && ratio < 1 - s.clip), push = stop ? 0 : -ratio * A / n; seen++; if (stop) held++; const wild = v => v > 1.05 ? v - 1.05 : v < -1.05 ? v + 1.05 : 0;
          da[i * actor.o] = push * z0 * tight[0] + wild(m[i * actor.o]) / n; da[i * actor.o + 1] = push * z1 * tight[1] + wild(m[i * actor.o + 1]) / n; gS[0] += push * (z0 * z0 - 1); gS[1] += push * (z1 * z1 - 1); dc[i * critic.o] = (w[i * critic.o] - ret[at]) / n; }
        actor.backward(n); critic.backward(n); this.opt++; const c1 = 1 - 0.9 ** this.opt, c2 = 1 - 0.999 ** this.opt;
        for (const { net, a, b: v } of this.m) nudge(net.p, net.g, a, v, net === critic ? Math.max(rate, 5e-4) : rate, c1, c2); nudge(spread, gS, this.mS.a, this.mS.b, rate, c1, c2); for (let k = 0; k < 2; k++) spread[k] = Math.max(floor, Math.min(0.3, spread[k]));
      }
      moved = drift / total;
    }
    const r = { round: ++this.round, decisions: this.decisions, choices: total, better: good / total, crashes: this.tally.crashes, kmh: this.tally.metres / (total * DT) * 3.6, moved, held: held / seen, passes, spread: [Math.exp(spread[0]), Math.exp(spread[1])] }; this.tally = { crashes: 0, metres: 0 }; this.t = 0; return r;
  }
  /** After a test lap: what went wrong in it gets extra practice in the next round. */
  study(test) { this.drills = test.before; this.clean = !test.offs.length; }
  /** Everything it has learned, in one row of numbers, to save it or to share it between learners working side by side. */
  pack() { const a = this.actor.count, b = this.critic.count, w = new Float32Array(a + b + 2); w.set(this.actor.p); w.set(this.critic.p, a); w.set(this.spread, a + b); return w; }
  adopt(w) { const a = this.actor.count, b = this.critic.count; if (w.length !== a + b + 2) throw new Error('not a learner'); this.actor.p.set(w.subarray(0, a)); this.critic.p.set(w.subarray(a, a + b)); this.spread.set(w.subarray(a + b)); }
  brain() { return this.actor.flat(); }
}
/** One careful step downhill (Adam), never longer than half a unit of slope. */
function nudge(p, g, a, v, rate, c1, c2) { let sum = 0; for (let i = 0; i < g.length; i++) sum += g[i] * g[i]; const most = sum > 0.25 ? 0.5 / Math.sqrt(sum) : 1; rate /= c1; for (let i = 0; i < p.length; i++) { const x = g[i] * most; a[i] = 0.9 * a[i] + 0.1 * x; v[i] = 0.999 * v[i] + 0.001 * x * x; p[i] -= rate * a[i] / (Math.sqrt(v[i] / c2) + 1e-6); } }

/**
 * The test lap: a run-up, then one lap against the clock with nothing random in it. Where it leaves the road it is put back a
 * little further on, so one hard corner doesn't hide the rest. A lap only counts if it never left the road.
 * rows: [clock, metres, metres left of centre, m/s, pedal, steering], fifteen a second, or sixty when recording for a replay.
 */
export const RUN_UP = 600, RESCUE = 5; // metres of run-up; seconds added for each time the car has to be put back
export function testLap(c, forward, pace, { crash = LIVE.crash, record = false } = {}) {
  const L = c.length, stop = L + (record ? 250 : 3), o = new Float32Array(F1_OBS), rows = [], offs = [], before = [], cell = s => ((Math.floor(s / c.ds) % c.n) + c.n) % c.n; let car = newF1(-RUN_UP, 0, 0.8 * pace[cell(-RUN_UP)]), past = [], act = [0, 0], clock = 0, start = 0, finish = 0, lost = 0, tries = 0;
  for (let t = 0; clock < 330 && car.s < stop && tries < 70; t++) {
    if (t % F1_EVERY === 0) { const a = forward(senseF1(c, car, o)); act = [Math.max(-1, Math.min(1, a[0])), Math.max(-1, Math.min(1, a[1]))]; past.push({ ...car }); if (past.length > 105) past.shift(); }
    if (record || t % F1_EVERY === 0) rows.push([clock, car.s, car.n, car.v, act[1], act[0]]);
    const was = car.s; stepF1(c, car, act[0], act[1]); clock += 1 / 60; const cross = m => clock - (car.s - m) / (car.s - was) / 60; if (was < 0 && car.s >= 0) start = cross(0); if (was < L && car.s >= L) finish = cross(L);
    if (car.off) { tries++; if (car.s >= 0 && car.s < L) { offs.push(car.s); lost += crashCost(car.v, crash); } if (car.s >= L) break; for (const back of [15, 30, 45, 60, 80, 100]) if (past.length > back) before.push(past[past.length - 1 - back]); if (past.length <= 15) before.push(past[0]); const s = car.s + 25; if (was < 0 && s >= 0) start = clock; if (was < L && s >= L) finish = clock; car = newF1(s, 0, 0.7 * pace[cell(s)]); past = []; }
  }
  const took = (finish || clock) - start + RESCUE * offs.length, clean = !!finish && !offs.length; for (const r of rows) r[0] -= start; for (const b of before) b.s = ((b.s % L) + L) % L;
  return { time: clean ? took : 0, took, offs, rows, before, done: !!finish, metres: finish ? L : clamp(car.s, 0, L), lost, points: (clamp(car.s, 0, L) - lost) / Math.max(took, 1) };
}
/** The driver as the rest of the game knows it: senses in, steering and pedal out. */
export function driver(w, hidden) { const net = new Net([F1_OBS, hidden, hidden, 2]); if (w.length !== net.p.length) throw new Error('not a driver'); net.p.set(w); return o => net.forward(o); }
