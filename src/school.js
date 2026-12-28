// The racing school. A driver that can already lap learns to share the road: to pass, to defend, to leave room, and to pick its moments.
// It is the same method as live.js with three changes:
//   - cars practise in small races, so what a good choice is depends on the others, who are learning too;
//   - the driver gets extra senses for the cars around it;
//   - every car is given a character for each run, and is paid by that character's prices. The character is a sense as well, so
//     one brain learns to drive all of them, and moving a slider changes how it drives at once.
import { stepF1, senseF1, newF1, along, wake, TOW, DIRTY, F1_OBS, F1_EVERY } from './f1.js';
import { LiveLearner } from './live.js';
import { Net } from './ppo.js';

export const NEAR = 12, TRAITS = ['risk', 'respect', 'hunger', 'care'], R_OBS = F1_OBS + NEAR + TRAITS.length;
export const LONG = 5.3, WIDE = 1.95; // metres: how close two cars can get before they touch
/** Prices, in seconds of driving. Each trait slides a price from its first number (trait 0) to its second (trait 1). */
export const PRICES = { risk: [7, 1.6], respect: [0.15, 2.5], hunger: [0, 1.6], care: [0, 0.5] };
const between = ([a, b], u) => a > 0 && b > 0 ? a * (b / a) ** u : a + (b - a) * u;
/** What a crash, a touch and a place are worth to a character, in seconds, and the share of its progress that hard use of the tyres costs. */
export const pricesOf = t => ({ crash: between(PRICES.risk, t.risk), touch: between(PRICES.respect, t.respect), place: between(PRICES.hunger, t.hunger), tyres: between(PRICES.care, t.care) });
export const PROFILES = {
  careful: { name: 'Careful', short: 'Careful', note: 'Brings the car home. Leaves margin and leaves room.', traits: { risk: 0.05, respect: 1, hunger: 0.2, care: 0.5 }, colour: 0x2f8fe0 },
  aggressive: { name: 'Aggressive', short: 'Aggro', note: 'Brakes late, takes every gap, pays for it sometimes.', traits: { risk: 1, respect: 0.1, hunger: 0.8, care: 0 }, colour: 0xe5352b },
  winner: { name: 'Winner', short: 'Winner', note: 'Wants the place more than the lap time, and never throws the car away.', traits: { risk: 0.5, respect: 0.7, hunger: 1, care: 0.2 }, colour: 0xffb300 },
  whisperer: { name: 'Tyre whisperer', short: 'Tyres', note: 'Gentle on the tyres, strong at the end of a stint.', traits: { risk: 0.3, respect: 0.8, hunger: 0.4, care: 1 }, colour: 0x18a37a },
};
/** The lessons, easiest first. size: cars in each race; slow: how often one of them is a weak car that has to be passed; grid: how often a race begins from a standing grid. */
export const LESSONS = [
  { name: 'Passing a slow car', size: 2, slow: 1, grid: 0 }, { name: 'One equal rival', size: 2, slow: 0.25, grid: 0 }, { name: 'Four in a pack', size: 4, slow: 0.25, grid: 0.1 }, { name: 'Eight from the grid', size: 8, slow: 0.12, grid: 0.35 },
];
/** Where its points came from. Shown one by one, because the sum alone explains nothing. */
export const TERMS = ['progress', 'crashes', 'touches', 'places', 'tyres'];
/** What the school's charts remember about every few rounds. */
export const TRACE = ['offs', 'touches', 'passes', 'bold', 'shy', ...TERMS.map(t => `pay-${t}`)];
export const SCHOOL = { senses: R_OBS, curious: 0.16, settled: 0.03, rate: 8e-4, slowRate: 1.2e-4, calm: 5e6, blend: 0.025, stuck: 1, seconds: 25, eye: 1.1, wander: 0.22, lesson: 0, lessonLeast: 4e5, lessonMost: 1.6e6, enough: 4e6 };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lapGap = (d, L) => { d %= L; return d > L / 2 ? d - L : d < -L / 2 ? d + L : d; };

/**
 * What a driver knows about the cars around it, written into o from place `at`. list: everyone in its race; me: its place in the list.
 * Ahead: how near, how near when close, how far to the side, closing speed. Then the car in front of that one, then the car behind. Last: the tow, and whether the wing flap may open.
 */
export function sensePeers(c, list, me, o, at) {
  const p = list[me], L = c.length; let a = -1, a2 = -1, b = -1, da = 1e9, da2 = 1e9, db = 1e9; for (let i = 0; i < 12; i++) o[at + i] = 0;
  for (let i = 0; i < list.length; i++) { const q = list[i]; if (i === me || q.off || q.away) continue; const d = lapGap(q.s - p.s, L); if (d >= 0) { if (d < da) { a2 = a; da2 = da; a = i; da = d; } else if (d < da2) { a2 = i; da2 = d; } } else if (-d < db) { b = i; db = -d; } }
  if (da < 100) { const q = list[a]; o[at] = 1 - da / 100; o[at + 1] = Math.max(0, 1 - da / 15); o[at + 2] = clamp((q.n - p.n) / 4, -2, 2); o[at + 3] = clamp((p.v - q.v) / 10, -2, 2); }
  if (da2 < 100) { o[at + 4] = 1 - da2 / 100; o[at + 5] = clamp((list[a2].n - p.n) / 4, -2, 2); }
  if (db < 60) { const q = list[b]; o[at + 6] = 1 - db / 60; o[at + 7] = Math.max(0, 1 - db / 15); o[at + 8] = clamp((q.n - p.n) / 4, -2, 2); o[at + 9] = clamp((q.v - p.v) / 10, -2, 2); }
  o[at + 10] = p.tow || 0; o[at + 11] = p.flap === 1 ? 1 : 0; return o;
}
/** Tow, turbulence and the wing flap, from whoever is in front. The flap may open within a second of the car ahead. */
export function feelAir(c, list) { const L = c.length; for (const p of list) { let tow = 0, dirty = 0, flap = 0; for (const q of list) { if (q === p || q.off || q.away) continue; const d = lapGap(q.s - p.s, L); if (d > 0 && d < Math.max(12, p.v)) flap = 1; const w = wake(d, q.n - p.n); if (w[0] > tow) tow = w[0]; if (w[1] > dirty) dirty = w[1]; } p.tow = tow; p.dirty = dirty; p.flap = flap; } }
/** Do two cars touch? Pushes them apart and says whose fault it was: whoever ran into the back of the other, or moved across. */
export function touch(c, p, q) {
  const d = lapGap(q.s - p.s, c.length), dn = q.n - p.n; if (Math.abs(d) > LONG || Math.abs(dn) > WIDE) return null; const ahead = d > 0 ? q : p, back = d > 0 ? p : q;
  if (Math.abs(d) > 4 && Math.abs(dn) < 1.5) { const rush = back.v - ahead.v; if (rush <= 0) return null; const m = (back.v + ahead.v) / 2; back.v = m * 0.98; ahead.v = m; return { by: back, to: ahead, rush }; }
  const deep = WIDE - Math.abs(dn), side = Math.sign(dn) || 1, vp = p.v * Math.sin(p.turn) * side, vq = -q.v * Math.sin(q.turn) * side; p.n -= side * deep * 0.12; q.n += side * deep * 0.12; return vp >= vq ? { by: p, to: q, rush: Math.max(0, vp + vq) } : { by: q, to: p, rush: Math.max(0, vp + vq) }; // vp and vq: how fast each was closing the gap
}

export class School extends LiveLearner {
  constructor(c, seed = 1, settings = {}, plain = false) { super(c, seed, { ...SCHOOL, ...settings }, plain); }
  /** Start from a driver that can lap. Its new senses begin with no say at all, so on day one it drives exactly as before. */
  enrol(solo) {
    const old = F1_OBS + 1, pad = n => Math.ceil(n / 4) * 4, { actor, critic, IN } = this, h = actor.h; let at = 0;
    for (const net of [actor, critic]) { const rest = net.count - net.sizes[0], was = pad(old) * h; net.p.fill(0); for (let i = 0; i < F1_OBS; i++) net.p.set(solo.subarray(at + i * h, at + (i + 1) * h), i * h); net.p.set(solo.subarray(at + F1_OBS * h, at + old * h), (IN - 1) * h); net.p.set(solo.subarray(at + was, at + was + rest), net.sizes[0]); at += was + rest; } this.spread.fill(Math.log(this.s.curious)); this.soft = null;
    if (at + 2 !== solo.length) throw new Error('not a solo driver'); return this;
  }
  setup() { const n = this.s.cars; this.trait = new Float32Array(n * 4); this.prices = Array.from({ length: n }, () => pricesOf({ risk: 0, respect: 0, hunger: 0, care: 0 })); this.eyes = Array.from({ length: n }, () => ({ s: 0, v: 0, n: 0 })); this.body = Array.from({ length: n }, () => ({ grip: 1, power: 1, aero: 1 })); this.harm = Array.from({ length: n }, () => ({ by: -1, t: -99 })); this.apart = new Map(); this.fresh = new Uint8Array(n); this.ready = new Uint8Array(n); this.lesson = this.s.lesson; this.since = 0; this.beat = 0; this.mean = this.pace.reduce((a, b) => a + b, 0) / this.pace.length; this.marks = this.blank(); this.book = null; }
  blank() { return { terms: new Float64Array(TERMS.length), metres: 0, crashes: 0, touches: 0, passes: 0, tries: 0, bold: [0, 0, 0], shy: [0, 0, 0] }; }
  /** The other cars in this one's race. */
  group(e) { const { size } = LESSONS[this.lesson], from = e - e % size; return [from, Math.min(this.s.cars, from + size)]; }
  character(e) { const { rng } = this, all = Object.values(PROFILES), t = rng() < 0.35 ? all[Math.floor(rng() * all.length)].traits : { risk: rng(), respect: rng(), hunger: rng(), care: rng() }; TRAITS.forEach((k, i) => { this.trait[e * 4 + i] = t[k]; }); this.prices[e] = pricesOf(t); }
  begin(e) {
    if (!this.trait) this.setup(); const { rng, c, cars } = this, L = c.length, les = LESSONS[this.lesson], [from, to] = this.group(e), eye = this.eyes[e]; this.character(e); eye.s = eye.v = eye.n = 0; this.fresh[e] = 1; const weak = les.slow && e === to - 1 && rng() < les.slow;
    const b = this.body[e] = weak ? { grip: 0.72 + 0.13 * rng(), power: 0.55 + 0.25 * rng(), aero: 0.9 } : { grip: 1.01 - 0.14 * rng() ** 2, power: 0.95 + 0.06 * rng(), aero: 0.95 + 0.07 * rng() }; let k = null; const mates = []; for (let i = from; i < to; i++) if (i !== e && this.ready[i] && !cars[i].off) mates.push(cars[i]);
    for (let go = 0; go < 12 && !k; go++) {
      const m = mates.length ? mates[Math.floor(rng() * mates.length)] : null, s = m ? m.s + (rng() < 0.65 ? -1 : 1) * (7 + 28 * rng()) : rng() * L, room = [along(c, c.left, s) - 1.4, -along(c, c.right, s) + 1.4], n = room[1] + (room[0] - room[1]) * rng(), top = this.pace[Math.floor(((s % L) + L) % L / c.ds) % c.n] * Math.sqrt(b.grip);
      if (go < 11 && mates.some(q => Math.abs(lapGap(q.s - s, L)) < 7 && Math.abs(q.n - n) < 2.4)) continue; k = newF1(s, n, Math.max(8, Math.min(m ? m.v * (0.94 + 0.12 * rng()) : 1e9, top * (0.6 + 0.35 * rng())))); k.k = along(c, c.k, s); k.turn = (rng() - 0.5) * 0.04;
    }
    Object.assign(k, b, { drag: b.aero, tow: 0, dirty: 0, flap: 0 }); cars[e] = k; this.ready[e] = 1; return 0;
  }
  /** Straight to one lesson, for a driver that has been here before. */
  goTo(lesson, since = 0) { this.lesson = Math.min(LESSONS.length - 1, lesson); this.since = since; this.book = null; this.ready.fill(0); for (let e = 0; e < this.s.cars; e++) this.restart(e); }
  /** Line a whole race up on the grid. */
  lineUp(from, to) { const { c, cars, rng } = this; for (let e = from; e < to; e++) { this.begin(e); this.age[e] = 0; const i = e - from; Object.assign(cars[e], { s: c.length - 9 - i * 8.5, n: i & 1 ? -2.6 : 2.6, v: 3, turn: 0, k: 0 }); cars[e].power = this.body[e].power = 0.97 + 0.04 * rng(); } }
  look(e, to, at) {
    const { IN, c, cars, trait } = this, o = this.senses, [from, end] = this.group(e), eye = this.eyes[e], p = cars[e], s = p.s, n = p.n; p.s += eye.s; p.n += eye.n; senseF1(c, p, o); p.s = s; p.n = n; // its eyes are not perfect, or being careful would cost nothing
    sensePeers(c, end - from === this.s.cars ? cars : cars.slice(from, end), e - from, o, F1_OBS); for (let i = 0; i < 4; i++) o[F1_OBS + NEAR + i] = trait[e * 4 + i] * 2 - 1; to.set(o, at * IN); to[at * IN + IN - 1] = 1;
  }
  collect(turns = 1e9) {
    const { s, c, IN, rng, now, cars, actor, critic, spread, act, rew, val, end, tally, marks } = this, wide = [Math.exp(spread[0]), Math.exp(spread[1])], unit = 0.45 * (1 - s.gamma), N = s.cars, L = c.length, was = this.was || (this.was = new Float64Array(N)), pay = this.pay || (this.pay = new Float64Array(N * TERMS.length));
    for (; turns > 0 && this.t < s.steps; turns--, this.t++) {
      const { size, grid } = LESSONS[this.lesson], row = this.t * N; this.beat++; for (let e = 0; e < N; e++) this.look(e, now, e); this.obs.set(now, row * IN); const mean = actor.forward(now, N), worth = critic.forward(now, N); pay.fill(0);
      for (let e = 0; e < N; e++) { const at = row + e, z0 = rng.normal(), z1 = rng.normal(); act[at * 2] = mean[e * actor.o] + wide[0] * z0; act[at * 2 + 1] = mean[e * actor.o + 1] + wide[1] * z1; this.logp[at] = -0.5 * (z0 * z0 + z1 * z1) - spread[0] - spread[1] - 2 * 0.9189385; val[at] = worth[e * critic.o]; was[e] = cars[e].s; this.fresh[e] = 0; const y = this.eyes[e]; y.v += (-y.v * 0.9 - y.s * 0.5) / 15 + rng.normal() * s.eye * 0.24; y.s = clamp(y.s + y.v / 15, -3 * s.eye, 3 * s.eye); y.n += -y.n / 12 + rng.normal() * s.wander * 0.4; }
      for (let from = 0; from < N; from += size) {
        const to = Math.min(N, from + size), list = cars.slice(from, to); feelAir(c, list); for (let e = from; e < to; e++) { const k = cars[e], b = this.body[e]; k.aero = b.aero * (1 - DIRTY * k.dirty); k.drag = b.aero * (1 - TOW * k.tow); }
        for (let k = 0; k < F1_EVERY; k++) {
          for (let e = from; e < to; e++) if (!cars[e].off) stepF1(c, cars[e], act[(row + e) * 2], act[(row + e) * 2 + 1]);
          for (let i = from; i < to; i++) for (let j = i + 1; j < to; j++) { if (cars[i].off || cars[j].off) continue; const hit = touch(c, cars[i], cars[j]); if (!hit) continue; const by = hit.by === cars[i] ? i : j, on = by === i ? j : i, key = i * N + j, fresh = this.beat - (this.apart.get(key) || -99) > 12; this.apart.set(key, this.beat); this.harm[on].by = by; this.harm[on].t = this.beat; const m = this.mean, cost = fresh ? (1 + Math.min(2, hit.rush / 5)) : 0.04; pay[by * 5 + 2] -= this.prices[by].touch * m * cost; pay[on * 5 + 2] -= this.prices[on].touch * m * cost * 0.2; if (fresh) marks.touches++; }
        }
        for (let i = from; i < to; i++) for (let j = i + 1; j < to; j++) { if (cars[i].off || cars[j].off) continue; const a = lapGap(was[j] - was[i], L), b = lapGap(cars[j].s - cars[i].s, L); if (a * b >= 0 || Math.abs(b) > 60 || Math.abs(a) > 60) { if (Math.abs(b) < 12) marks.tries++; continue; } const up = b > 0 ? j : i, down = b > 0 ? i : j; pay[up * 5 + 3] += this.prices[up].place * this.mean; pay[down * 5 + 3] -= this.prices[down].place * this.mean; marks.passes++; }
      }
      const late = [], over = []; for (let e = 0; e < N; e++) {
        const at = row + e, k = cars[e], gone = k.s - was[e], pr = this.prices[e], g = Math.hypot(k.v * k.v * k.k, k.a || 0) / 40; pay[e * 5] = gone; pay[e * 5 + 4] = -pr.tyres * g * Math.max(0, gone); tally.metres += gone; marks.metres += gone; const old = ++this.age[e] >= s.seconds * 15, half = this.trait[e * 4] > 0.7 ? marks.bold : this.trait[e * 4] < 0.3 ? marks.shy : null; if (half) half[0] += gone;
        if (k.off) { const fine = pr.crash * this.mean, h = this.harm[e]; pay[e * 5 + 1] -= fine; tally.crashes++; marks.crashes++; if (half) half[1]++; if (this.beat - h.t < 23 && h.by >= 0) pay[h.by * 5 + 1] -= 6 * this.mean; this.wrecks.push(k.s % L, k.n); over.push(e); } // pushing somebody off costs six seconds, whoever you are
        end[at] = k.off || old ? 1 : 0; if (!k.off && old) { this.look(e, now, late.length); late.push(at); over.push(e); }
      }
      for (let e = 0; e < N; e++) { const at = row + e; let sum = 0; for (let t = 0; t < 5; t++) { sum += pay[e * 5 + t]; marks.terms[t] += pay[e * 5 + t]; } rew[at] = sum * unit; if (cars[e].off) rew[at] += s.gamma * val[at]; } // a crash costs time, and then the race goes on
      if (late.length) { const w = critic.forward(now, late.length); late.forEach((at, k) => { rew[at] += s.gamma * w[k * critic.o]; }); } for (const e of over) this.restart(e);
      if (grid && this.beat % 40 === 0 && rng() < grid * 0.8) { const g = Math.floor(rng() * N / size) * size; for (let e = g; e < Math.min(N, g + size); e++) if (!end[row + e]) { end[row + e] = 1; this.look(e, now, 0); rew[row + e] += s.gamma * critic.forward(now, 1)[0]; } this.lineUp(g, Math.min(N, g + size)); }
      this.decisions += N; this.since += N;
    }
    return this.t >= s.steps;
  }
  /** What races: the average of its recent selves. One round's brain can be thrown by its last few lessons; the average can't. */
  brain() { const { actor } = this; if (!this.soft) return actor.flat(); const now = actor.p.slice(); actor.p.set(this.soft); const w = actor.flat(); actor.p.set(now); return w; }
  mellow() { const { p } = this.actor; if (!this.soft) { this.soft = p.slice(); return; } const { soft } = this, k = this.s.blend; for (let i = 0; i < p.length; i++) soft[i] += (p[i] - soft[i]) * k; }
  improve() {
    const r = super.improve(), m = this.marks, km = m.metres / 1000; r.school = { lesson: this.lesson, name: LESSONS[this.lesson].name, terms: Array.from(m.terms, v => v / m.metres * 100), offs: m.crashes / km, touches: m.touches / km, passes: m.passes / km, bold: [m.bold[0] / Math.max(1, r.choices) , m.bold[1] / Math.max(1e-6, m.bold[0] / 1000)], shy: [m.shy[0] / Math.max(1, r.choices), m.shy[1] / Math.max(1e-6, m.shy[0] / 1000)] };
    const b = this.book = this.book ? { offs: this.book.offs * 0.9 + r.school.offs * 0.1, touches: this.book.touches * 0.9 + r.school.touches * 0.1 } : { offs: r.school.offs, touches: r.school.touches }; r.school.up = false;
    if (this.lesson < LESSONS.length - 1 && (this.since > this.s.lessonLeast && b.offs < 0.35 && b.touches < 0.6 || this.since > this.s.lessonMost)) { this.goTo(this.lesson + 1); r.school.up = true; } // on to the next lesson when this one goes well, or when it has had its time
    this.mellow(); this.marks = this.blank(); return r;
  }
}
/** A driver from the school as the rest of the game knows it. The senses already hold its character. */
export function racer(w, hidden) { const net = new Net([R_OBS, hidden, hidden, 2]); if (w.length !== net.p.length) throw new Error('not a racing driver'); net.p.set(w); return o => net.forward(o); }
/** All the senses of a racing driver in one go. eye: how far it misjudges its own place, { s, n }. */
export function senseRace(c, list, me, traits, o, eye = null) { const p = list[me], s = p.s, n = p.n; if (eye) { p.s += eye.s; p.n += eye.n; } senseF1(c, p, o); p.s = s; p.n = n; sensePeers(c, list, me, o, F1_OBS); TRAITS.forEach((k, i) => { o[F1_OBS + NEAR + i] = traits[k] * 2 - 1; }); return o; }
