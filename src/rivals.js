// Other ways to learn the same thing. Each one gets the same car, senses, points and practice starts as the main driver, so the
// only difference between two curves is the method.
//   on its own runs:   PPO (live.js), A2C (one plain step a round, no safety limit), REINFORCE (no critic at all)
//   from a memory:     DQN and its two improvements (picks from a list of moves), TD3 (any steering angle)
import { stepF1, F1_OBS, F1_EVERY } from './f1.js';
import { makeSums, BatchNet } from './fast.js';
import { LiveLearner, crashCost, nudge } from './live.js';
import { Net } from './ppo.js';
import { blinded, sensesOf } from './senses.js';

/** The list of moves a method that can't choose freely picks from. */
export const MOVES = [-1, -0.45, -0.15, 0, 0.15, 0.45, 1].flatMap(steer => [-1, -0.25, 0.35, 1].map(pedal => [steer, pedal]));
const FREE = 'any angle', LIST = `${MOVES.length} moves`;
/** What can be compared. tweaks: settings worth trying with just this one, as [id, label, settings]. */
export const METHODS = {
  ppo: { name: 'PPO', acts: FREE, note: 'Learns from its newest runs and limits how far each round may move it.', tweaks: [['tight', 'Half the limit per round', { clip: 0.1 }], ['loose', 'Twice the limit per round', { clip: 0.4 }], ['once', 'One pass a round, not four', { passes: 1 }]] },
  a2c: { name: 'A2C', acts: FREE, note: 'The same idea without the limit: one step per round, then the runs are thrown away.', tweaks: [] },
  reinforce: { name: 'REINFORCE', acts: FREE, note: 'The oldest of them. No critic: it only knows how each run turned out.', tweaks: [] },
  dqn: { name: 'DQN', acts: LIST, note: 'Learns what each move is worth from a memory of old choices.', tweaks: [] },
  double: { name: 'Double DQN', acts: LIST, note: 'A second network checks the first, because DQN tends to be too hopeful.', tweaks: [] },
  dueling: { name: 'Dueling DQN', acts: LIST, note: 'Splits “how good is this spot” from “how good is this move”.', tweaks: [] },
  td3: { name: 'TD3', acts: FREE, note: 'Learns from a memory too, but can choose any angle. Two critics, and it trusts the gloomier one.', tweaks: [] },
};
/** What may be changed with any method. Leaving a sense out means it learns without it from the start. */
export const TWEAKS = [['', 'As designed', {}], ['cheap', 'Cheap crashes', { crash: 3 }], ['dear', 'Costly crashes', { crash: 30 }], ['near', 'Looks 2 s ahead', { gamma: 0.97 }], ['far', 'Looks 20 s ahead', { gamma: 0.997 }], ['small', 'Brain a third the size', { hidden: 16 }], ['big', 'Brain twice the size', { hidden: 96 }], ['noahead', 'Can’t see bends ahead', { blind: sensesOf(['ahead']) }], ['noedges', 'Can’t feel the edges', { blind: sensesOf(['edges']) }]];
/** A driver from its weights: senses in, steering and pedal out, nothing random. */
export function playerOf(kind, w, hidden, blind = null) {
  const list = /dqn|double|dueling/.test(kind), N = MOVES.length, net = new Net([F1_OBS, hidden, hidden, list ? N + (kind === 'dueling' ? 1 : 0) : 2]); if (net.p.length !== w.length) throw new Error('not a driver for this method'); net.p.set(w);
  const act = list ? o => { const q = net.forward(o); let b = 0; for (let j = 1; j < N; j++) if (q[j] > q[b]) b = j; return MOVES[b]; } : o => net.forward(o); return blind && blind.length ? blinded(act, blind) : act;
}
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, soften = (to, from, k) => { for (let i = 0; i < to.length; i++) to[i] += (from[i] - to[i]) * k; };

/** A policy gradient with nothing to compare against: every critic guess is zero, so points only count against the average of the round. */
class Reinforce extends LiveLearner {
  constructor(c, seed, s) { super(c, seed, s); const { critic } = this; critic.forward = () => critic.out.fill(0); critic.backward = () => critic.g.fill(0); }
}

/** What DQN and TD3 share: a long memory of choices, and practice on random handfuls of it. */
class Rememberer extends LiveLearner {
  constructor(c, seed, s) {
    super(c, seed, { cars: 64, steps: 32, batch: 256, rows: 2048, ahead: 3, warm: 40, each: 1, rate: 1e-3, soft: 0.01, ...s }); const { cars, rows } = this.s;
    this.memo = { obs: new Float32Array(rows * cars * F1_OBS), act: new Float32Array(rows * cars * 2), rew: new Float32Array(rows * cars), end: new Uint8Array(rows * cars) }; this.row = 0; this.full = 0; this.miss = 0; this.tried = 0; this.build();
  }
  adam(net) { return { net, a: new Float32Array(net.count), b: new Float32Array(net.count), t: 0 }; }
  down(m, rate) { m.t++; nudge(m.net.p, m.net.g, m.a, m.b, rate, 1 - 0.9 ** m.t, 1 - 0.999 ** m.t); }
  /** How much it still tries at random: from `curious` down to `settled`. */
  get loose() { return Math.max(this.settle[1], this.settle[0] * (1 - this.decisions / this.settle[2])); }
  collect(n = 1e9) {
    const { s, c, cars, memo, tally, now, IN, rng } = this, unit = 0.45 * (1 - s.gamma);
    for (; n > 0 && this.t < s.steps; n--, this.t++) {
      for (let e = 0; e < s.cars; e++) this.look(e, now, e); const row = this.row * s.cars; this.choose(row);
      for (let e = 0; e < s.cars; e++) {
        const at = row + e, car = cars[e], was = car.s; memo.obs.set(now.subarray(e * IN, e * IN + F1_OBS), at * F1_OBS); if (this.age[e] % 15 === 0) { this.past[e].push({ ...car }); if (this.past[e].length > 8) this.past[e].shift(); }
        const [a0, a1] = this.move(at); for (let k = 0; k < F1_EVERY && !car.off; k++) stepF1(c, car, a0, a1); memo.rew[at] = (car.s - was) * unit; tally.metres += car.s - was; const old = ++this.age[e] >= s.seconds * 15; memo.end[at] = car.off ? 1 : old ? 2 : 0;
        if (car.off) { memo.rew[at] -= crashCost(car.v, s.crash) * unit; tally.crashes++; this.wrecks.push(car.s % c.length, car.n); const p = this.past[e], back = p.length - 2 - Math.floor(rng() * 5); if (back >= 0) { if (this.pool.length < 256) this.pool.push(p[back]); else this.pool[Math.floor(rng() * 256)] = p[back]; } } if (car.off || old) this.restart(e);
      }
      this.row = (this.row + 1) % s.rows; this.full = Math.min(s.rows, this.full + 1); this.decisions += s.cars; if (this.full > s.warm) for (let i = 0; i < s.each; i++) this.practise();
    }
    return this.t >= s.steps;
  }
  /** A handful of old choices, each with the next few steps added up. Fills pick with what it saw, later with what it saw afterwards. */
  draw(pick, wide, later, laterWide) {
    const { s, memo, rng } = this, out = this.hand || (this.hand = { at: new Uint32Array(s.batch), sum: new Float32Array(s.batch), more: new Float32Array(s.batch) });
    for (let i = 0; i < s.batch; i++) for (;;) {
      const old = Math.floor(rng() * (this.full - s.ahead)), e = Math.floor(rng() * s.cars), row0 = (this.row - this.full + old + 2 * s.rows) % s.rows; let sum = 0, g = 1, k = 0, gone = false, bad = false;
      for (; k < s.ahead && !gone; k++) { const at = ((row0 + k) % s.rows) * s.cars + e; sum += g * memo.rew[at]; g *= s.gamma; if (memo.end[at] === 1) gone = true; if (memo.end[at] === 2) bad = true; } if (bad) continue; // cut off by the clock: nobody knows what came next
      const from = row0 * s.cars + e, to = ((row0 + k) % s.rows) * s.cars + e; out.at[i] = from; out.sum[i] = sum; out.more[i] = gone ? 0 : g; pick.set(memo.obs.subarray(from * F1_OBS, from * F1_OBS + F1_OBS), i * wide); pick[i * wide + wide - 1] = 1; later.set(memo.obs.subarray(to * F1_OBS, to * F1_OBS + F1_OBS), i * laterWide); later[i * laterWide + laterWide - 1] = 1; break;
    }
    return out;
  }
  improve() { const { s, tally } = this, total = s.cars * s.steps, r = { round: ++this.round, decisions: this.decisions, crashes: tally.crashes, kmh: tally.metres / total * 15 * 3.6, value: this.miss / Math.max(1, this.tried), loose: this.loose }; this.tally = { crashes: 0, metres: 0 }; this.miss = this.tried = 0; this.t = 0; return r; }
}

/** What is each move worth here? Then take the best one. double and dueling switch its two improvements on. */
class Dqn extends Rememberer {
  build() { const { s, IN } = this, N = this.moves = MOVES.length, outs = N + (s.dueling ? 1 : 0), most = s.batch, q = this.q2 = makeSums(2 * BatchNet.room(IN, s.hidden, outs, most) + 2 * most * (IN + 4)); this.net = new BatchNet(q, IN, s.hidden, outs, most); this.aim = new BatchNet(q, IN, s.hidden, outs, most); this.net.init(this.rng, 0.1); this.aim.p.set(this.net.p); this.x = q.take(most * IN); this.y = q.take(most * IN); this.opt1 = this.adam(this.net); this.settle = [1, 0.03, 6e5]; this.held = new Float32Array(N); }
  worth(out, i, o) { const { held, moves: N } = this; let mean = 0; for (let j = 0; j < N; j++) mean += held[j] = out[i * o + j]; if (this.s.dueling) { const v = out[i * o + N] - mean / N; for (let j = 0; j < N; j++) held[j] += v; } return held; }
  best(q) { let b = 0; for (let j = 1; j < q.length; j++) if (q[j] > q[b]) b = j; return b; }
  choose(row) { const { s, memo, net, rng, x, now, IN } = this; x.set(now.subarray(0, s.cars * IN)); const out = net.forward(x, s.cars); for (let e = 0; e < s.cars; e++) memo.act[(row + e) * 2] = rng() < this.loose ? Math.floor(rng() * this.moves) : this.best(this.worth(out, e, net.o)); }
  move(at) { return MOVES[this.memo.act[at * 2]]; }
  practise() {
    const { s, net, aim, x, y, IN, memo, moves: N } = this, n = s.batch, h = this.draw(x, IN, y, IN), o = net.o, goal = this.goal || (this.goal = new Float32Array(n)), pick = this.pickd || (this.pickd = new Uint8Array(n));
    if (s.double) { const q = net.forward(y, n); for (let i = 0; i < n; i++) pick[i] = this.best(this.worth(q, i, o)); } const later = aim.forward(y, n); for (let i = 0; i < n; i++) { const q = this.worth(later, i, o); goal[i] = h.sum[i] + h.more[i] * q[s.double ? pick[i] : this.best(q)]; }
    const out = net.forward(x, n), d = net.dOut; d.fill(0); for (let i = 0; i < n; i++) { const a = memo.act[h.at[i] * 2], gap = this.worth(out, i, o)[a] - goal[i], push = clamp(gap, -1, 1) / n; this.miss += gap * gap; this.tried++; if (s.dueling) { for (let j = 0; j < N; j++) d[i * o + j] = -push / N; d[i * o + N] = push; d[i * o + a] += push; } else d[i * o + a] = push; }
    net.backward(n); this.down(this.opt1, s.rate); soften(aim.p, net.p, s.soft);
  }
  brain() { return this.net.flat(); }
}

/** Steering and pedal as numbers, learned by climbing the critic's own slope. */
class Td3 extends Rememberer {
  build() {
    const { s, IN } = this, C = IN + 2, most = s.batch, q = this.q2 = makeSums(2 * BatchNet.room(IN, s.hidden, 2, most) + 4 * BatchNet.room(C, s.hidden, 1, most) + 3 * most * (C + 8)); const net = (i, o, last) => { const k = new BatchNet(q, i, s.hidden, o, most); k.init(this.rng, last); return k; };
    this.pi = net(IN, 2, 0.01); this.piT = net(IN, 2, 0.01); this.piT.p.set(this.pi.p); this.qs = [net(C, 1, 0.1), net(C, 1, 0.1)]; this.qT = this.qs.map(k => { const t = net(C, 1, 0.1); t.p.set(k.p); return t; }); this.x = q.take(most * IN); this.y = q.take(most * IN); this.z = q.take(most * this.qs[0].ins); this.slope = q.take(most * this.qs[0].ins); this.optP = this.adam(this.pi); this.optQ = this.qs.map(k => this.adam(k)); this.settle = [0.5, 0.06, 1.5e6]; this.C = this.qs[0].ins; // rows are stored in fours
    this.beat = 0; this.lean = new Float32Array(s.cars * 2);
  }
  choose(row) { const { s, memo, pi, rng, x, now, IN, lean, loose } = this; x.set(now.subarray(0, s.cars * IN)); const m = pi.forward(x, s.cars); for (let e = 0; e < s.cars; e++) for (let j = 0; j < 2; j++) { lean[e * 2 + j] += -0.15 * lean[e * 2 + j] + 0.53 * rng.normal(); memo.act[(row + e) * 2 + j] = clamp(m[e * pi.o + j] + loose * lean[e * 2 + j], -1, 1); } } // the nudges drift, so a try lasts long enough to matter
  move(at) { const { act } = this.memo; return [act[at * 2], act[at * 2 + 1]]; }
  join(x, act, stride) { const { z, C, IN, s } = this; for (let i = 0; i < s.batch; i++) { z.set(x.subarray(i * IN, i * IN + F1_OBS), i * C); z[i * C + F1_OBS] = act(i, 0, stride); z[i * C + F1_OBS + 1] = act(i, 1, stride); z[i * C + F1_OBS + 2] = 1; } return z; }
  practise() {
    const { s, x, y, IN, memo, rng, pi, piT, qs, qT } = this, n = s.batch, h = this.draw(x, IN, y, IN), goal = this.goal || (this.goal = new Float32Array(n)), a2 = piT.forward(y, n), po = pi.o;
    let z = this.join(y, (i, j) => clamp(a2[i * po + j] + clamp(0.15 * rng.normal(), -0.3, 0.3), -1, 1)); const u = qT[0].forward(z, n), v = qT[1].forward(z, n), qo = qT[0].o; for (let i = 0; i < n; i++) goal[i] = h.sum[i] + h.more[i] * Math.min(u[i * qo], v[i * qo]);
    z = this.join(x, (i, j) => memo.act[h.at[i] * 2 + j]); qs.forEach((net, k) => { const w = net.forward(z, n), d = net.dOut; d.fill(0); for (let i = 0; i < n; i++) { const gap = w[i * qo] - goal[i]; d[i * qo] = gap / n; if (!k) { this.miss += gap * gap; this.tried++; } } net.backward(n); this.down(this.optQ[k], s.rate); });
    if (++this.beat % 2) return; const m = pi.forward(x, n), critic = qs[0]; z = this.join(x, (i, j) => clamp(m[i * po + j], -1, 1)); critic.forward(z, n); critic.dOut.fill(0); for (let i = 0; i < n; i++) critic.dOut[i * qo] = -1 / n; critic.backward(n); critic.run('back', this.slope.byteOffset, 0, critic.d1.byteOffset, n, critic.p); // the critic's slope, handed all the way back to the two choices
    const d = pi.dOut; d.fill(0); let size = 0; for (let i = 0; i < n; i++) size += Math.abs(critic.out[i * qo]) / n; const k = 2.5 / Math.max(0.05, size), wild = q => q > 1 ? q - 1 : q < -1 ? q + 1 : 0; for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) d[i * po + j] = this.slope[i * critic.ins + F1_OBS + j] * k * 0.1 + wild(m[i * po + j]) / n; pi.backward(n); this.down(this.optP, s.rate * 0.5); soften(piT.p, pi.p, s.soft); qs.forEach((q, i) => soften(qT[i].p, q.p, s.soft));
  }
  brain() { return this.pi.flat(); }
}

/** A blank driver that will learn by this method. plain() gives its weights, for playerOf(). */
export function makeLearner(kind, c, seed = 1, s = {}) {
  const of = { ppo: () => new LiveLearner(c, seed, s), a2c: () => new LiveLearner(c, seed, { steps: 16, batch: 2048, passes: 1, clip: 1e9, rate: 2e-3, ...s }), reinforce: () => new Reinforce(c, seed, { batch: 8192, passes: 1, clip: 1e9, lambda: 1, rate: 3e-3, ...s }), dqn: () => new Dqn(c, seed, s), double: () => new Dqn(c, seed, { double: true, ...s }), dueling: () => new Dqn(c, seed, { double: true, dueling: true, ...s }), td3: () => new Td3(c, seed, s) }[kind];
  if (!of) throw new Error(`no method called ${kind}`); const l = of(); l.kind = kind; l.plain = () => Float32Array.from(l.brain()); l.play = () => playerOf(kind, l.plain(), l.s.hidden, l.s.blind); return l;
}
