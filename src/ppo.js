// The learner: PPO (proximal policy optimisation), written out by hand.
//
// Two small networks look at the same 11 numbers.
//   The driver (actor)  answers "what should I do?"        -> steering and pedal
//   The critic          answers "how well will this go?"   -> points it expects from here on
//
// One round of learning:
//   1. collect: 24 cars drive, each nudging its choices at random (that is the exploring).
//   2. compare: did each choice turn out better or worse than the critic expected?
//   3. improve: make the better-than-expected choices likelier, the worse ones rarer,
//      but never move far in one go. That limit is the "proximal" in PPO.

import { OBS_SIZE, DECIDE_EVERY, DECIDE_DT, makeRng, newCar, placeCar, stepCar, sense, points } from './core.js';

export const ACT_SIZE = 2;
const HIDDEN = 32;

/** A small fully connected network with tanh inside, plus its gradients. */
export class Net {
  constructor(sizes, rng, lastScale) {
    this.sizes = sizes;
    let count = 0;
    this.at = [];
    for (let l = 0; l + 1 < sizes.length; l++) { this.at.push(count); count += (sizes[l] + 1) * sizes[l + 1]; }
    this.p = new Float32Array(count);   // weights
    this.g = new Float32Array(count);   // their gradients
    this.a = sizes.map(s => new Float32Array(s));
    this.d = sizes.map(s => new Float32Array(s));
    if (rng) for (let l = 0; l + 1 < sizes.length; l++) {
      const ins = sizes[l], outs = sizes[l + 1], last = l + 2 === sizes.length;
      const scale = (last ? lastScale : 1.4) / Math.sqrt(ins);
      for (let o = 0; o < outs; o++) for (let i = 0; i < ins; i++) this.p[this.at[l] + o * (ins + 1) + i] = rng.normal() * scale;
    }
  }

  forward(x) {
    const { sizes, p, a, at } = this;
    a[0].set(x);
    for (let l = 0; l + 1 < sizes.length; l++) {
      const ins = sizes[l], outs = sizes[l + 1], from = a[l], to = a[l + 1], last = l + 2 === sizes.length;
      let w = at[l];
      for (let o = 0; o < outs; o++) {
        let sum = p[w + ins];
        for (let i = 0; i < ins; i++) sum += p[w + i] * from[i];
        to[o] = last ? sum : Math.tanh(sum);
        w += ins + 1;
      }
    }
    return a[sizes.length - 1];
  }

  /** Adds d(loss)/d(weights) to g, given d(loss)/d(output) for the last forward(). */
  backward(dOut) {
    const { sizes, p, g, a, d, at } = this, L = sizes.length - 1;
    for (let o = 0; o < sizes[L]; o++) d[L][o] = dOut[o];
    for (let l = L - 1; l >= 0; l--) {
      const ins = sizes[l], outs = sizes[l + 1], from = a[l], up = d[l + 1], down = d[l];
      down.fill(0);
      let w = at[l];
      for (let o = 0; o < outs; o++) {
        const e = up[o];
        for (let i = 0; i < ins; i++) { g[w + i] += e * from[i]; down[i] += e * p[w + i]; }
        g[w + ins] += e;
        w += ins + 1;
      }
      if (l > 0) for (let i = 0; i < ins; i++) down[i] *= 1 - from[i] * from[i];
    }
  }
}

class Adam {
  constructor(size) { this.m = new Float32Array(size); this.v = new Float32Array(size); this.t = 0; }
  step(p, g, rate) {
    this.t++;
    const a = 1 - Math.pow(0.9, this.t), b = 1 - Math.pow(0.999, this.t);
    for (let i = 0; i < p.length; i++) {
      this.m[i] = 0.9 * this.m[i] + 0.1 * g[i];
      this.v[i] = 0.999 * this.v[i] + 0.001 * g[i] * g[i];
      p[i] -= rate * (this.m[i] / a) / (Math.sqrt(this.v[i] / b) + 1e-5);
    }
  }
}

export const SETTINGS = {
  cars: 24,          // cars practising at once
  steps: 64,         // decisions each car makes per round
  passes: 4,         // times each round's experience is studied
  batch: 128,
  rate: 2e-3,        // learning rate
  clip: 0.2,         // how far one round may move the driver
  gamma: 0.98,       // how much later points count: about three seconds ahead
  lambda: 0.95,
  entropy: 0.002,    // small bonus for staying curious
  maxSeconds: 20,    // a practice run ends here even without a crash
  startSpread: -0.5, // log of how wide the first guesses are
  curious: -0.9,     // spread is raised back to this when the rules or road change
};

export class Learner {
  constructor(track, rules, seed = 1, settings = SETTINGS) {
    this.s = settings;
    this.rng = makeRng(seed);
    this.track = track;
    this.rules = { ...rules };
    this.reset();
  }

  /** Forget everything. */
  reset() {
    const { rng, s } = this;
    this.actor = new Net([OBS_SIZE, HIDDEN, HIDDEN, ACT_SIZE], rng, 0.01);
    this.critic = new Net([OBS_SIZE, HIDDEN, HIDDEN, 1], rng, 1);
    this.spread = new Float32Array(ACT_SIZE).fill(s.startSpread);
    this.gSpread = new Float32Array(ACT_SIZE);
    this.round = 0;
    this.decisions = 0;
    this.freshStart();
  }

  freshStart() {
    const { s } = this, total = s.cars * s.steps;
    this.optA = new Adam(this.actor.p.length); this.optC = new Adam(this.critic.p.length); this.optS = new Adam(ACT_SIZE);
    this.obs = new Float32Array(total * OBS_SIZE); this.act = new Float32Array(total * ACT_SIZE);
    this.logp = new Float32Array(total); this.rew = new Float32Array(total); this.val = new Float32Array(total);
    this.end = new Uint8Array(total); this.adv = new Float32Array(total); this.ret = new Float32Array(total);
    this.wrecks = [];                   // where cars crashed, for drawing
    this.scale = { mean: 0, var: 1, count: 1e-3, run: new Float32Array(s.cars) };
    this.cars = Array.from({ length: s.cars }, () => newCar(this.track));
    this.age = new Int32Array(s.cars);
    this.cars.forEach((_, i) => this.restart(i));
    this.startRound();
  }

  startRound() {
    this.t = 0;
    this.tally = { points: 0, crashes: 0, metres: 0, straight: 0, straightN: 0, bend: 0, bendN: 0 };
  }

  setRules(rules) { this.rules = { ...rules }; this.wake(); this.freshStart(); }
  setTrack(track) { this.track = track; this.wake(); this.freshStart(); }
  /** Swap the road between rounds without treating it as a new start: used by driving school. */
  changeRoad(track) {
    this.track = track;
    this.cars.forEach((_, i) => this.restart(i));
  }
  wake() { for (let k = 0; k < ACT_SIZE; k++) this.spread[k] = Math.max(this.spread[k], this.s.curious); }

  // Practice runs begin anywhere on the road, so every corner gets practised from the start.
  restart(i) {
    const { rng, track } = this;
    placeCar(track, this.cars[i], Math.floor(rng() * track.n), (rng() - 0.5) * 20, (rng() - 0.5) * 0.4, rng() * 120);
    this.age[i] = 0;
    this.scale.run[i] = 0;
  }

  logProb(mean, act) {
    let sum = 0;
    for (let k = 0; k < ACT_SIZE; k++) {
      const z = (act[k] - mean[k]) / Math.exp(this.spread[k]);
      sum += -0.5 * z * z - this.spread[k] - 0.9189385;
    }
    return sum;
  }

  /** Drive up to n decisions with every car. True once the round's notebook is full. */
  collect(n) {
    const { s, track, rules, rng, tally, scale } = this, o = new Float32Array(OBS_SIZE), a = [0, 0];
    for (; n > 0 && this.t < s.steps; n--, this.t++) {
      for (let i = 0; i < s.cars; i++) {
        const car = this.cars[i], at = i * s.steps + this.t;
        sense(track, car, o);
        this.obs.set(o, at * OBS_SIZE);
        const mean = this.actor.forward(o);
        for (let k = 0; k < ACT_SIZE; k++) this.act[at * ACT_SIZE + k] = a[k] = mean[k] + Math.exp(this.spread[k]) * rng.normal();
        this.logp[at] = this.logProb(mean, a);
        this.val[at] = this.critic.forward(o)[0];

        const dist = car.dist, steer = car.steer;
        for (let q = 0; q < DECIDE_EVERY; q++) stepCar(track, car, a[0], a[1]);
        const got = points(rules, car, car.dist - dist, car.steer - steer, DECIDE_DT);
        tally.points += got; tally.metres += (car.dist - dist) / 5;
        if (Math.abs(track.k[(car.at + 3) % track.n]) > 1 / 160) { tally.bend += car.v; tally.bendN++; }
        else { tally.straight += car.v; tally.straightN++; }

        // Keep rewards at a steady size whatever the sliders say.
        scale.run[i] = scale.run[i] * s.gamma + got;
        const d = scale.run[i] - scale.mean; scale.count++;
        scale.mean += d / scale.count;
        scale.var += (d * (scale.run[i] - scale.mean) - scale.var) / scale.count;
        this.rew[at] = Math.max(-10, Math.min(10, got / Math.sqrt(scale.var + 1e-4)));

        this.age[i]++;
        const late = this.age[i] * DECIDE_DT >= s.maxSeconds;
        this.end[at] = car.crashed || late ? 1 : 0;
        if (late && !car.crashed) this.rew[at] += s.gamma * this.critic.forward(sense(track, car, o))[0];
        if (car.crashed) { tally.crashes++; this.wrecks.push(car.x, car.y); }
        if (this.end[at]) this.restart(i);
      }
      this.decisions += s.cars;
    }
    return this.t >= s.steps;
  }

  /** Gradient of the clipped policy objective for one remembered choice. */
  policyGrad(obs, act, oldLogp, adv, share, entropy = this.s.entropy) {
    const mean = this.actor.forward(obs), lp = this.logProb(mean, act);
    const ratio = Math.exp(Math.min(20, lp - oldLogp)), clip = this.s.clip;
    const stop = (adv > 0 && ratio > 1 + clip) || (adv < 0 && ratio < 1 - clip);
    const push = stop ? 0 : -ratio * adv * share, d = [0, 0];
    for (let k = 0; k < ACT_SIZE; k++) {
      const sd = Math.exp(this.spread[k]), z = (act[k] - mean[k]) / sd;
      d[k] = push * z / sd;
      this.gSpread[k] += push * (z * z - 1) - entropy * share;
    }
    if (!stop) this.actor.backward(d);
    return oldLogp - lp;
  }

  /** Study the notebook, then start a new one. */
  improve() {
    const { s, rng, tally } = this, total = s.cars * s.steps, o = new Float32Array(OBS_SIZE);

    // How much better or worse than expected was each choice?
    for (let i = 0; i < s.cars; i++) {
      let next = this.critic.forward(sense(this.track, this.cars[i], o))[0], gae = 0;
      for (let t = s.steps - 1; t >= 0; t--) {
        const at = i * s.steps + t, go = this.end[at] ? 0 : 1;
        const surprise = this.rew[at] + s.gamma * next * go - this.val[at];
        gae = surprise + s.gamma * s.lambda * go * gae;
        this.adv[at] = gae; this.ret[at] = gae + this.val[at];
        next = this.val[at];
      }
    }
    let mean = 0, sq = 0;
    for (const v of this.adv) mean += v / total;
    for (const v of this.adv) sq += (v - mean) ** 2 / total;
    const sd = Math.sqrt(sq) + 1e-6;

    const order = Uint32Array.from({ length: total }, (_, i) => i);
    const { actor, critic, gSpread } = this;
    let far = false;
    for (let pass = 0; pass < s.passes && !far; pass++) {
      for (let i = total - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)), q = order[i]; order[i] = order[j]; order[j] = q; }
      let drift = 0;
      for (let b = 0; b < total; b += s.batch) {
        const n = Math.min(s.batch, total - b);
        actor.g.fill(0); critic.g.fill(0); gSpread.fill(0);
        for (let q = b; q < b + n; q++) {
          const at = order[q], x = this.obs.subarray(at * OBS_SIZE, (at + 1) * OBS_SIZE);
          drift += this.policyGrad(x, this.act.subarray(at * ACT_SIZE, (at + 1) * ACT_SIZE), this.logp[at], (this.adv[at] - mean) / sd, 1 / n) / total;
          critic.backward([(critic.forward(x)[0] - this.ret[at]) / n]);
        }
        shrink(actor.g, 0.5); shrink(critic.g, 0.5); shrink(gSpread, 0.5);
        this.optA.step(actor.p, actor.g, s.rate);
        this.optC.step(critic.p, critic.g, s.rate);
        this.optS.step(this.spread, gSpread, s.rate * 3);
        for (let k = 0; k < ACT_SIZE; k++) this.spread[k] = Math.max(-2.5, Math.min(0.3, this.spread[k]));
      }
      far = drift > 0.03;   // moved far enough for one round
    }

    this.round++;
    const seconds = total * DECIDE_DT;
    const report = {
      round: this.round, decisions: this.decisions, choices: total,
      pointsPerSec: tally.points / seconds, crashes: tally.crashes, metresPerSec: tally.metres / seconds,
      straight: tally.straightN ? tally.straight / tally.straightN : 0, bend: tally.bendN ? tally.bend / tally.bendN : 0,
      spread: Array.from(this.spread, Math.exp),
    };
    this.startRound();
    return report;
  }

  save() {
    return { kind: 'rl-racer-car', version: 1, round: this.round, decisions: this.decisions, rules: { ...this.rules },
      actor: Array.from(this.actor.p), critic: Array.from(this.critic.p), spread: Array.from(this.spread) };
  }

  load(car) {
    this.actor.p.set(car.actor); this.critic.p.set(car.critic); this.spread.set(car.spread);
    this.round = car.round; this.decisions = car.decisions;
    this.freshStart();
  }
}

function shrink(g, most) {
  let sum = 0;
  for (const v of g) sum += v * v;
  const size = Math.sqrt(sum);
  if (size > most) for (let i = 0; i < g.length; i++) g[i] *= most / size;
}

const BLANK = { actor: new Net([OBS_SIZE, HIDDEN, HIDDEN, ACT_SIZE]), critic: new Net([OBS_SIZE, HIDDEN, HIDDEN, 1]) };
export function netFrom(kind, weights) {
  const net = new Net(BLANK[kind].sizes);
  net.p.set(weights);
  return net;
}

/** Check a saved car before trusting it. Returns a clean copy, or null. */
export function readCar(c) {
  const list = (v, size) => Array.isArray(v) && v.length === size && v.every(n => typeof n === 'number' && Number.isFinite(n));
  if (!c || c.kind !== 'rl-racer-car' || !list(c.actor, BLANK.actor.p.length) || !list(c.critic, BLANK.critic.p.length) || !list(c.spread, ACT_SIZE)) return null;
  const whole = v => Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  return { kind: c.kind, version: 1, round: whole(c.round), decisions: whole(c.decisions), rules: c.rules || null,
    actor: c.actor.slice(), critic: c.critic.slice(), spread: c.spread.map(v => Math.max(-2.5, Math.min(0.3, v))) };
}

/**
 * One honest attempt from the start line, with no random nudging: 20 seconds, or longer if it is
 * still on its way round its first lap. dist is what it covered in the first 20 seconds.
 */
export const EXAM_SECONDS = 20;
export function exam(track, actor, rules) {
  const car = newCar(track), o = new Float32Array(OBS_SIZE), trail = [car.x, car.y];
  let score = 0, dist = 0, lapTime = 0, still = 0, t = 0, top = 0, inner = 0, bends = 0;
  for (let n = 1; n <= 60 / DECIDE_DT; n++) {
    const out = actor.forward(sense(track, car, o)), was = car.dist, steer = car.steer;
    for (let q = 0; q < DECIDE_EVERY; q++) stepCar(track, car, out[0], out[1]);
    t = n * DECIDE_DT;
    top = Math.max(top, car.v);
    const k = track.k[car.at];
    if (Math.abs(k) > 1 / 160) { inner += car.lat * Math.sign(k); bends++; }   // how far it hugs the inside of bends
    if (t <= EXAM_SECONDS) { score += points(rules, car, car.dist - was, car.steer - steer, DECIDE_DT); dist = car.dist; }
    if (!lapTime) trail.push(car.x, car.y);
    if (!lapTime && car.dist >= track.length) lapTime = t - (car.dist - track.length) / Math.max(car.v, 1);
    still = car.v < 8 ? still + DECIDE_DT : 0;
    if (car.crashed || (t >= EXAM_SECONDS && (lapTime || still > 3))) break;
  }
  return { dist, laps: car.dist / track.length, lapTime, crashed: car.crashed, seconds: t, score, top, inside: bends ? inner / bends : 0, trail: Float32Array.from(trail) };
}
