// The driver you watch. It always has the newest brain, and it drives at real speed while the practice itself runs
// out of sight in learn.js. When it crashes you see what a learner does with a mistake:
//   blame:  the crash is charged to the seconds that led up to it, not just to the last moment;
//   rewind: back to a few seconds before;
//   tries:  eight copies drive the same bit, each nudging its choices at random;
//   again:  the newest brain has another go.
// Pack is the same thing for a whole crowd, Duel races two versions, Parade sends every version through one corner, Replay shows a real crash again.
// These cars are for show: extra copies run by the newest brain. The ones it learns from do the same things out of sight, far quicker than you could watch.
import { stepF1, senseF1, newF1, F1_OBS, F1_EVERY, F1_DT } from './f1.js';
import { LIVE, crashCost, safeSpeeds } from './live.js';
import { Net } from './ppo.js';
import { makeRng } from './core.js';

const { gamma, lambda } = LIVE, UNIT = 0.45 * (1 - gamma), KEEP = 600, LOOK = 90; // points as the networks count them; choices remembered; choices a crash can be blamed on
export const COPIES = 8, BACK = 60, TRIES = 3; // copies in a group try; how far back it goes (4 s); goes at one spot before moving on
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

/** The two networks as they are right now: the driver, and the critic that guesses how many points will follow. */
export class Mind {
  constructor(hidden = LIVE.hidden) { this.actor = new Net([F1_OBS, hidden, hidden, 2]); this.critic = new Net([F1_OBS, hidden, hidden, 1]); this.wide = [LIVE.curious, LIVE.curious]; this.round = -1; this.sees = new Float32Array(F1_OBS); }
  learn(m) { this.actor.p.set(m.w); if (m.q) this.critic.p.set(m.q); if (m.wide) this.wide = m.wide; this.round = m.round || 0; }
  act(c, car) { const a = this.actor.forward(senseF1(c, car, this.sees)); return [a[0], a[1], 0]; }
  /** Steering, pedal, and the points it expects from here, in metres' worth. */
  think(c, car) { const o = senseF1(c, car, this.sees), a = this.actor.forward(o), q = this.critic.forward(o)[0]; return [a[0], a[1], q / UNIT]; }
}

/** One car being driven: where it is, every choice it made, what each earned, and how much better or worse that was than expected. */
export class Run {
  constructor(c, mind, car, { nudge = null, crash = LIVE.crash, plain = false } = {}) { this.plain = plain; this.c = c; this.mind = mind; this.car = { ...car }; this.was = { ...car }; this.nudge = nudge; this.crash = crash; this.t = 0; this.steps = []; this.points = 0; this.from = car.s; this.off = false; this.cost = 0; this.act = [0, 0]; }
  step() {
    if (this.off) return; const { c, car, mind, steps } = this;
    if (this.t % F1_EVERY === 0) {
      const last = steps[steps.length - 1]; if (last) last.earned = car.s - last.car.s; const [a, b, worth] = this.plain ? mind.act(c, car) : mind.think(c, car); this.act = [a, b]; if (this.nudge) { this.act[0] += mind.wide[0] * this.nudge(); this.act[1] += mind.wide[1] * this.nudge(); } this.act = this.act.map(v => clamp(v, -1, 1));
      steps.push({ car: { ...car }, act: this.act, worth, earned: 0, better: 0 }); if (steps.length > (this.plain ? 45 : KEEP)) steps.shift(); if (!this.plain) this.weigh();
    }
    this.was = { ...car }; stepF1(c, car, this.act[0], this.act[1]); this.t++; this.points += car.s - this.was.s;
    if (car.off) { this.off = true; this.cost = crashCost(car.v, this.crash); this.points -= this.cost; const last = steps[steps.length - 1]; last.earned = car.s - last.car.s - this.cost; if (!this.plain) this.weigh(); }
  }
  /** Better or worse than the critic expected? The same sum the learner uses, so a crash reaches back over the choices before it. */
  weigh() { const { steps, off } = this, n = steps.length - (off ? 0 : 1); let run = 0; for (let i = n - 1; i >= Math.max(0, n - LOOK); i--) { const next = i + 1 < steps.length ? steps[i + 1].worth : 0, d = steps[i].earned + gamma * next - steps[i].worth; run = d + gamma * lambda * run; steps[i].better = run; } }
  /** Points this whole run brought, against what the critic expected when it began. */
  get surprise() { const { steps, off } = this; if (!steps.length) return 0; let sum = 0, k = 1; const n = steps.length - (off ? 0 : 1); for (let i = 0; i < n; i++) { sum += k * steps[i].earned; k *= gamma; } return sum + (off ? 0 : k * steps[n].worth) - steps[0].worth; }
  pose(u = 1) { const a = this.was, b = this.car, m = k => a[k] + (b[k] - a[k]) * u; return look(m('s'), m('n'), m('turn'), m('v'), m('k'), b.a || 0, this.act, this.off); }
}
const look = (s, n, turn, v, k, a, act, lost) => ({ s, n, turn, v, ax: a, ay: v * v * k, steer: clamp(3.6 * k, -0.35, 0.35), wheel: act[0], drs: 0, gas: Math.max(0, act[1]), brake: Math.max(0, -act[1]), hot: 0, slip: 0, lost });

export class Student {
  /** tell(event) hears about crashes, group tries, fixes and laps as they happen. */
  constructor(c, { crash = LIVE.crash, seed = 1, tell = () => {} } = {}) {
    const random = makeRng(seed);
    this.c = c; this.mind = new Mind(); this.pace = safeSpeeds(c); this.crash = crash; this.random = random; this.tell = tell; this.nudge = () => random.normal();
    this.mode = 'drive'; this.wait = 0; this.copies = []; this.slip = null; this.drill = null; this.spare = 0; this.slow = 0; this.lapStart = null; this.clock = 0; this.lap = 0; this.place(-160, 0.8);
  }
  learn(m) { this.mind.learn(m); }
  at(s) { const { c } = this; return this.pace[((Math.floor(s / c.ds) % c.n) + c.n) % c.n]; }
  place(s, share) { this.star = new Run(this.c, this.mind, newF1(s, 0, Math.max(10, share * this.at(s))), { crash: this.crash }); this.slow = 0; this.lapStart = null; this.mode = 'drive'; this.copies = []; this.wait = 0; }
  /** Keep driving one corner over and over: { from, to, name }, or null for the whole lap. */
  focus(drill) { this.drill = drill; this.slip = null; if (drill) this.place(drill.from, 0.85); else this.place(this.star.car.s, 0.8); }
  /** Where it goes back to after a mistake. */
  moment() { const { steps } = this.star; return steps[Math.max(0, steps.length - 1 - BACK)].car; }
  crashed() {
    const { star, slip, c } = this, s = star.car.s; this.lapStart = null; const again = slip && Math.abs(s - slip.s) < 140; this.slip = { s: again ? Math.max(s, slip.s) : s, n: star.car.n, v: star.car.v, cost: star.cost, go: again ? slip.go + 1 : 1, back: this.moment() };
    this.mode = 'blame'; this.wait = 1.1; this.tell({ type: 'crash', s: ((s % c.length) + c.length) % c.length, v: star.car.v, cost: star.cost, go: this.slip.go, seconds: (star.steps.length - 1 - star.steps.findIndex(k => k.car === this.slip.back || k.car.s === this.slip.back.s)) / 15 });
  }
  gather() {
    const { slip, random } = this; this.mode = 'tries'; this.wait = 0; this.copies = Array.from({ length: COPIES }, (_, i) => { const car = { ...slip.back, off: false }; car.n += (random() - 0.5) * 0.6; if (i % 2 && this.slip.go > 0) car.v = Math.max(8, car.v * (1 - 0.45 * random())); return new Run(this.c, this.mind, car, { nudge: this.nudge, crash: this.crash }); }); // half of them come in slower, as in practice
    this.tell({ type: 'tries', copies: COPIES });
  }
  drive() {
    const { star, slip, c, drill } = this, was = star.car.s; star.step(); const s = star.car.s; if (star.off) return this.crashed();
    if (slip && s > slip.s + 70) { this.tell({ type: 'fixed', s: slip.s, go: slip.go, v: star.car.v }); this.slip = null; }
    const a = Math.floor(was / c.length), b = Math.floor(s / c.length); if (b > a) { const when = this.clock + F1_DT * (b * c.length - was) / (s - was); if (this.lapStart !== null) this.tell({ type: 'lap', time: when - this.lapStart }); this.lapStart = when; }
    if (drill && s > drill.to) { this.tell({ type: 'through', name: drill.name, time: star.t * F1_DT }); return this.place(drill.from, 0.85); }
    this.slow = star.car.v < 9 ? this.slow + F1_DT : 0; if (this.slow > 7) { this.tell({ type: 'crawl' }); this.slip = null; if (drill) this.place(drill.from, 0.85); else this.place(s + 320, 0.7); }
  }
  step() {
    this.clock += F1_DT; if (this.wait > 0 && (this.wait -= F1_DT) > 0) return;
    if (this.mode === 'drive') return this.drive();
    if (this.mode === 'blame') { if (this.slip.go > TRIES) { this.tell({ type: 'skip', s: this.slip.s }); const on = this.slip.s + 30; this.slip = null; return this.drill ? this.place(this.drill.from, 0.7) : this.place(on, 0.7); } this.mode = 'rewind'; this.wait = 0.9; return; }
    if (this.mode === 'rewind') return this.gather();
    if (this.mode === 'tries') {
      let busy = false; for (const k of this.copies) if (!k.off && !k.done) { k.step(); if (k.car.s > this.slip.s + 90 || k.t > 60 * 8) k.done = true; else busy = busy || !k.off; }
      if (!busy) { const through = this.copies.filter(k => k.car.s > this.slip.s + 60 && !k.off).length, better = this.copies.filter(k => k.surprise > 0).length; this.tell({ type: 'tried', through, better, copies: COPIES }); this.mode = 'judge'; this.wait = 1.3; } return;
    }
    if (this.mode === 'judge') { const { slip } = this; this.star = new Run(this.c, this.mind, { ...slip.back, off: false }, { crash: this.crash }); this.slow = 0; this.mode = 'drive'; this.copies = []; this.tell({ type: 'again', go: slip.go + 1 }); }
  }
  /** On by exactly one choice, a fifteenth of a second. */
  one() { this.spare = 0; if (this.mode !== 'drive') { for (let i = 0; i < F1_EVERY; i++) this.step(); return; } do this.step(); while (this.mode === 'drive' && this.star.t % F1_EVERY !== 1); }
  /** Moves everything on by dt seconds. Returns how far between two physics steps the picture is. */
  tick(dt) { this.spare = Math.min(this.spare + dt, 0.1); while (this.spare >= F1_DT) { this.step(); this.spare -= F1_DT; } return this.spare / F1_DT; }
  /** Where to draw the car: on the move, standing where it crashed, or sliding back along its own path. */
  pose(u) {
    if (this.mode !== 'rewind') return this.star.pose(this.mode === 'drive' ? u : 1); const { steps } = this.star, done = clamp(1 - (this.wait - u * F1_DT) / 0.9, 0, 1), e = done * done * (3 - 2 * done), from = steps.length - 1, i = from - e * Math.min(BACK, from), a = steps[Math.floor(i)], b = steps[Math.min(from, Math.floor(i) + 1)], f = i - Math.floor(i), m = k => a.car[k] + (b.car[k] - a.car[k]) * f; return look(m('s'), m('n'), m('turn'), m('v'), m('k'), 0, [0, 0], false);
  }
}

/** The same corner, driven by every age of one driver at once: same car, same speed on the way in, a different brain in each. */
export class Parade {
  constructor(c, ages, { from, to, v }) { this.c = c; this.ages = ages; this.from = from; this.to = to; this.v = v; this.spare = 0; this.minds = ages.map(a => { const m = new Mind(); m.actor.p.set(a.w); return m; }); this.begin(); }
  begin() { this.runs = this.minds.map(m => new Run(this.c, m, newF1(this.from, 0, this.v))); this.t = 0; this.wait = 0; }
  step() { if (this.wait > 0) { if ((this.wait -= F1_DT) <= 0) this.begin(); return; } this.t++; let busy = false; for (const k of this.runs) if (!k.off && !k.done) { k.step(); if (k.car.s > this.to) { k.done = true; k.took = k.t * F1_DT; } else busy = busy || !k.off; } if (!busy || this.t > 60 * 14) this.wait = 2; }
  tick(dt) { this.spare = Math.min(this.spare + dt, 0.1); while (this.spare >= F1_DT) { this.step(); this.spare -= F1_DT; } return this.spare / F1_DT; }
}

/** A crowd set off together from one place, each nudging its choices at random. When the last one is out, or time is up, the next wave goes. */
export class Pack {
  constructor(c, mind, { size = 24, seed = 1, crash = LIVE.crash, tell = () => {} } = {}) { this.c = c; this.mind = mind; this.size = size; this.crash = crash; this.random = makeRng(seed); this.tell = tell; this.pace = safeSpeeds(c); this.wave = 0; this.best = null; this.spare = 0; this.from = -60; this.name = ''; this.begin(); }
  /** Where waves start: a place on the lap, and what to call it. The record starts again, because it is measured from there. */
  startAt(s, name = '') { this.from = s; this.name = name; this.best = null; this.wave = 0; this.begin(); }
  begin() {
    const { c, random, from } = this, v = 0.75 * this.pace[((Math.floor(from / c.ds) % c.n) + c.n) % c.n], nudge = () => random.normal(); this.wave++; this.t = 0; this.wait = 0;
    this.runs = Array.from({ length: this.size }, (_, i) => new Run(c, this.mind, { ...newF1(from - Math.floor(i / 4) * 7, (i % 4 - 1.5) * 2.4 + (random() - 0.5), v), turn: (random() - 0.5) * 0.03 }, { nudge, crash: this.crash, plain: true }));
  }
  step() {
    if (this.wait > 0) { if ((this.wait -= F1_DT) <= 0) this.begin(); return; } this.t++; let left = 0, lead = null; for (const k of this.runs) if (!k.off) { k.step(); if (!k.off) { left++; if (!lead || k.car.s > lead.car.s) lead = k; } else k.gone = this.t; }
    for (const k of this.runs) { const far = k.car.s - this.from; if (!this.best || far > this.best.far) this.best = { far, s: k.car.s, points: k.points, wave: this.wave }; } this.left = left; if (lead) this.lead = lead;
    if (!left || this.t > 60 * 150 || lead.car.s > this.from + this.c.length) { this.wait = 1.6; this.tell({ type: 'wave', wave: this.wave, far: Math.max(...this.runs.map(k => k.car.s - this.from)), left, size: this.size, best: this.best }); }
  }
  /** The one to follow: the leader still going, or the last to go out. */
  get star() { return this.lead || this.runs[0]; }
  tick(dt) { this.spare = Math.min(this.spare + dt, 0.1); while (this.spare >= F1_DT) { this.step(); this.spare -= F1_DT; } return this.spare / F1_DT; }
  one() { this.spare = 0; for (let i = 0; i < F1_EVERY; i++) this.step(); }
}

const AGAIN = 25, STOP = 2; // a car that goes off is put back this many metres on, after this many seconds: a test lap's rule, with a real pause
/** Two versions of the driver, one whole lap each, side by side. */
export class Duel {
  constructor(c, a, b, from = -160) { this.c = c; this.pace = safeSpeeds(c); this.from = from; this.spare = 0; this.pair = [a, b]; this.begin(); }
  at(s) { return this.pace[((Math.floor(s / this.c.ds) % this.c.n) + this.c.n) % this.c.n]; }
  begin() { this.t = 0; this.wait = 0; this.runs = this.pair.map(v => { const m = new Mind(); if (v.play) m.actor = { forward: v.play }; else m.actor.p.set(v.w); const r = new Run(this.c, m, newF1(this.from, 0, 0.85 * this.at(this.from)), { plain: true }); return Object.assign(r, { mistakes: 0, hold: 0, clock: 0, times: [], v: v }); }); }
  step() {
    if (this.wait > 0) { if ((this.wait -= F1_DT) <= 0) this.begin(); return; } this.t++; const L = this.c.length; let busy = false;
    for (const k of this.runs) { if (k.done) continue; busy = true; if (k.car.s >= 0) k.clock += F1_DT; if (k.off) { if ((k.hold -= F1_DT) <= 0) { const s = k.car.s + AGAIN; k.car = newF1(s, 0, 0.7 * this.at(s)); k.was = { ...k.car }; k.off = false; k.steps = []; k.t = 0; } continue; } k.step(); const mark = Math.floor(k.car.s / 10); if (mark >= 0 && k.times[mark] === undefined) k.times[mark] = k.clock; if (k.off) { k.mistakes++; k.hold = STOP; } else if (k.car.s >= L) { k.done = true; k.took = k.clock; } }
    const home = this.runs.find(k => k.done); this.late = home ? (this.late || 0) + F1_DT : 0; if (!busy || this.late > 25 || this.t > 60 * 400) this.wait = 5; // nobody wants to wait minutes for a driver that crawls
  }
  /** Seconds the first is ahead of the second, measured at the last place both have been. */
  get gap() { const [a, b] = this.runs, m = Math.min(a.times.length, b.times.length) - 1; return m < 1 || a.times[m] === undefined || b.times[m] === undefined ? 0 : b.times[m] - a.times[m]; }
  tick(dt) { this.spare = Math.min(this.spare + dt, 0.1); while (this.spare >= F1_DT) { this.step(); this.spare -= F1_DT; } return this.spare / F1_DT; }
  one() { this.spare = 0; for (let i = 0; i < F1_EVERY; i++) this.step(); }
}

/** A real practice crash, shown again from what was written down: every choice, what the critic expected, and how it turned out. */
export class Replay {
  constructor(data) { this.data = data; this.steps = data.steps; this.t = 0; this.hold = false; this.off = true; this.car = this.steps[this.steps.length - 1].car; this.at = 0; }
  /** at: which choice is on screen, with a fraction. */
  tick(dt) { if (this.hold) return; this.t += dt * 15 * 0.6; const n = this.steps.length - 1; if (this.t > n + 18) this.t = 0; this.at = Math.min(n, this.t); }
  go(i) { this.hold = true; this.at = this.t = clamp(i, 0, this.steps.length - 1); }
  pose() { const { steps } = this, i = Math.floor(this.at), a = steps[i], b = steps[Math.min(steps.length - 1, i + 1)], f = this.at - i, m = k => a.car[k] + (b.car[k] - a.car[k]) * f; return look(m('s'), m('n'), m('turn'), m('v'), m('k'), 0, a.act, i >= steps.length - 1); }
}

/** A lap that was written down, as a ghost that can start from anywhere. rows: six columns a choice: clock, metres, metres left, metres a second, pedal, steering. */
export class Ghost {
  constructor(c, rows, time) { this.c = c; this.rows = rows; this.time = time; this.n = rows.length / 6; this.t = 0; this.shown = false; }
  find(col, v) { let a = 0, b = this.n - 1; while (b - a > 1) { const m = (a + b) >> 1; this.rows[m * 6 + col] <= v ? a = m : b = m; } return a; }
  start(s) { const { rows } = this, L = this.c.length, p = ((s % L) + L) % L, i = this.find(1, p), u = (p - rows[i * 6 + 1]) / Math.max(1e-6, rows[i * 6 + 7] - rows[i * 6 + 1]); this.t = rows[i * 6] + clamp(u, 0, 1) * (rows[i * 6 + 6] - rows[i * 6]); this.lap = Math.floor(s / L); this.shown = true; }
  tick(dt) { this.t += dt; if (this.t > this.time) { this.t -= this.time; this.lap++; } }
  pose() { const { rows } = this, i = this.find(0, this.t), u = clamp((this.t - rows[i * 6]) / Math.max(1e-6, rows[i * 6 + 6] - rows[i * 6]), 0, 1), m = k => rows[i * 6 + k] + (rows[i * 6 + 6 + k] - rows[i * 6 + k]) * u, ds = rows[i * 6 + 7] - rows[i * 6 + 1], p = look(m(1), m(2), Math.atan2(rows[i * 6 + 8] - rows[i * 6 + 2], ds || 1), m(3), 0, 0, [m(5), m(4)], false); p.lap = this.lap; return p; }
}

const STEPS = 45, HOLD = 3;
export const CHOICES = [['Brake hard', a => [a[0], -1]], ['Lift off', a => [a[0], 0]], ['Full throttle', a => [a[0], 1]], ['Steer more left', a => [a[0] + 0.4, a[1]]], ['Steer more right', a => [a[0] - 0.4, a[1]]]];
/** What if it had done something else? Each choice is held for a fifth of a second in a copy of the game, then the driver carries on as usual, and the points of the next three seconds are compared with its own choice. */
export function whatIf(c, mind, car, crash = LIVE.crash) {
  const run = change => { const k = { ...car, off: false }; let sum = 0, g = 1, own = null; for (let i = 0; i < STEPS && !k.off; i++) { let [a, b] = mind.act(c, k); if (!i) own = [clamp(a, -1, 1), clamp(b, -1, 1)]; if (i < HOLD && change) [a, b] = change([a, b]); const s = k.s; for (let j = 0; j < F1_EVERY && !k.off; j++) stepF1(c, k, a, b); sum += g * (k.s - s - (k.off ? crashCost(k.v, crash) : 0)); g *= gamma; } if (!k.off) sum += g * mind.think(c, k)[2]; return { sum, off: k.off, own }; };
  const mine = run(null); return { own: mine.own, off: mine.off, worth: mind.think(c, car)[2], options: CHOICES.map(([name, f]) => { const q = run(f); return { name, better: q.sum - mine.sum, off: q.off }; }) };
}
/** The chance a nudged choice lands above zero. */
export const chance = (mean, wide) => { const z = mean / Math.max(1e-6, wide), t = 1 / (1 + 0.2316419 * Math.abs(z)), p = 0.3989423 * Math.exp(-z * z / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return z > 0 ? 1 - p : p; };
