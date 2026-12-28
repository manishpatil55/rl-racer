// What gets written down while the driver practises: every run, every crash, every update and every test lap.
// live.js calls the on… hooks. Nothing in here ever changes what the learner does: the same seed gives the same driver with or without it.
import { crashCost, safeSpeeds } from './live.js';

export const CELL = 40, K = 24, CASES = 3;                                  // metres of road in a heatmap cell; decisions kept before a crash; crashes kept from each group
export const CAUSES = ['fast', 'wide', 'cut', 'drift', 'crawl', 'wrong'];
/** How a kind of mistake reads in a sentence. */
export const SAID = { fast: 'going in too fast', wide: 'not turning enough', cut: 'turning in too much', drift: 'drifting off a straight', crawl: 'crawling along', wrong: 'facing the wrong way' };
const FIELDS = ['id', 'run', 'round', 'choice', 'secs', 's', 'n', 'v', 'safe', 'turn', 'steer', 'pedal', 'worth', 'better', 'zone', 'cause', 'cost'], F = FIELDS.length, SLOW = 8, STALL = 4;

/** The last so many numbers, oldest dropped first. */
export class Ring {
  constructor(size) { this.a = new Float64Array(size); this.n = 0; }
  push(v) { this.a[this.n++ % this.a.length] = v; }
  get length() { return Math.min(this.n, this.a.length); }
  pack() { return Float32Array.from(this.a.subarray(0, this.length)); }
  unpack(k) { if (k && k.length <= this.a.length) { this.a.set(k); this.n = k.length; } }
  sorted() { return this.a.slice(0, this.length).sort(); }
  mean() { let t = 0; const n = this.length; for (let i = 0; i < n; i++) t += this.a[i]; return n ? t / n : 0; }
}
/** The value that a share p of a sorted list lies below. */
export const percentile = (sorted, p) => { if (!sorted.length) return 0; const q = p * (sorted.length - 1), i = Math.floor(q); return sorted[i] + ((sorted[i + 1] ?? sorted[i]) - sorted[i]) * (q - i); };
/** A running average. half: how many steps until an old value counts for half. Gaps (NaN) are skipped. */
export function smooth(values, half) { const k = 1 - 0.5 ** (1 / half); let run = NaN; return Array.from(values, v => { if (!Number.isNaN(v) && v !== null) run = Number.isNaN(run) ? v : run + (v - run) * k; return run; }); }

/** An average for drawing: each point leans on its neighbours on both sides, so the bold line runs through the middle of the raw one and doesn't trail behind it. wide: how many steps away a neighbour still counts for 60%. Gaps stay gaps before the first value. */
export function steady(values, wide) {
  const n = values.length, out = new Array(n).fill(NaN), r = Math.ceil(wide * 3), w = Array.from({ length: r + 1 }, (_, d) => Math.exp(-0.5 * (d / wide) ** 2)), real = v => v !== null && !Number.isNaN(v); let from = 0; while (from < n && !real(values[from])) from++;
  for (let i = from; i < n; i++) { let a = 0, b = 0; for (let j = Math.max(from, i - r); j <= Math.min(n - 1, i + r); j++) if (real(values[j])) { const k = w[Math.abs(i - j)]; a += k * values[j]; b += k; } out[i] = b ? a / b : NaN; } return out;
}

/** A chart's data: raw values with their spread. When it is full, neighbours are joined two by two, so it never grows and never hides how noisy things were. */
export class Series {
  constructor(names, limit = 240) { this.names = names; this.limit = limit; this.each = 1; this.rows = []; this.open = null; }
  push(x, values) {
    const row = { x, n: 1, mean: Float64Array.from(this.names, k => values[k] ?? NaN) }; row.lo = row.mean.slice(); row.hi = row.mean.slice(); this.open = this.open ? join(this.open, row) : row; if (this.open.n < this.each) return; this.rows.push(this.open); this.open = null;
    if (this.rows.length >= this.limit) { const r = this.rows, half = []; for (let i = 0; i + 1 < r.length; i += 2) half.push(join(r[i], r[i + 1])); this.rows = half; this.each *= 2; }
  }
  /** One row of numbers to save it as, and back again. */
  pack() { const k = this.names.length, r = this.open ? [...this.rows, this.open] : this.rows, out = new Float32Array(1 + r.length * (2 + 3 * k)); out[0] = this.each; r.forEach((q, i) => out.set([q.x, q.n, ...q.mean, ...q.lo, ...q.hi], 1 + i * (2 + 3 * k))); return out; }
  unpack(a) { const k = this.names.length, w = 2 + 3 * k; if (!a || (a.length - 1) % w) return this; this.each = a[0]; this.rows = []; for (let i = 1; i < a.length; i += w) { const q = Float64Array.from(a.slice(i, i + w)); this.rows.push({ x: q[0], n: q[1], mean: q.slice(2, 2 + k), lo: q.slice(2 + k, 2 + 2 * k), hi: q.slice(2 + 2 * k) }); } return this; }
  /** Columns ready to draw: { x, name: { mean, lo, hi } }. */
  view() { const r = this.open ? [...this.rows, this.open] : this.rows, out = { x: Float32Array.from(r, k => k.x) }; this.names.forEach((name, i) => { out[name] = { mean: Float32Array.from(r, k => k.mean[i]), lo: Float32Array.from(r, k => k.lo[i]), hi: Float32Array.from(r, k => k.hi[i]) }; }); return out; }
}
function join(a, b) { const n = a.n + b.n, pick = f => a.mean.map((_, i) => f(i)), none = Number.isNaN; return { x: b.x, n, mean: pick(i => none(a.mean[i]) ? b.mean[i] : none(b.mean[i]) ? a.mean[i] : (a.mean[i] * a.n + b.mean[i] * b.n) / n), lo: pick(i => none(a.lo[i]) ? b.lo[i] : none(b.lo[i]) ? a.lo[i] : Math.min(a.lo[i], b.lo[i])), hi: pick(i => none(a.hi[i]) ? b.hi[i] : none(b.hi[i]) ? a.hi[i] : Math.max(a.hi[i], b.hi[i])) }; }

/** The stretch of road each corner answers for: the way in, the corner, and the way out. */
export function zonesOf(corners, L) { return corners.map((k, i, all) => { const n = all.length, before = all[(i + n - 1) % n].s - (i ? 0 : L), after = all[(i + 1) % n].s + (i === n - 1 ? L : 0); return { name: k.name, s: k.s, from: Math.max(k.s - 210, (before + k.s) / 2), to: Math.min(k.s + 150, (after + k.s) / 2) }; }); }
/** Which zone a place is in, or -1 on a straight. */
export function zoneAt(zones, L, s) { s = ((s % L) + L) % L; for (let i = 0; i < zones.length; i++) { const z = zones[i]; for (const q of [s - L, s, s + L]) if (q >= z.from && q < z.to) return i; } return -1; }
/** Why a car left the road, from rules anyone can check. bend: which way the road turns there, positive to the left; safe: a speed the tyres can hold there. */
export function causeOf({ n, v, safe, bend }) { if (Math.abs(bend) < 1 / 700) return v > safe * 1.03 ? 'fast' : 'drift'; if (n * bend > 0) return 'cut'; return v > safe * 1.03 ? 'fast' : 'wide'; }

export class Recorder {
  /** log(event) hears about everything as it happens; the headless trainer writes it to a file. */
  constructor(c, corners, { crash = 10, gamma = 0.99, log = null } = {}) {
    const L = this.L = c.length, n = this.n = Math.round(L / CELL); this.c = c; this.wide = L / n; this.zones = zonesOf(corners, L); this.crash = crash; this.unit = 0.45 * (1 - gamma); this.gamma = gamma; this.log = log; this.safe = safeSpeeds(c);
    this.bends = Float32Array.from({ length: c.n }, (_, i) => { let m = 0; for (let d = -3; d <= 5; d++) { const k = c.k[(i + d + c.n) % c.n]; if (Math.abs(k) > Math.abs(m)) m = k; } return m; }); this.zone = Int16Array.from({ length: n }, (_, j) => zoneAt(this.zones, L, (j + 0.5) * this.wide));
    this.total = new Float64Array(n); this.mark = new Float64Array(n); this.failed = new Float64Array(n); this.passed = new Float64Array(n); this.odd = new Float64Array(n); this.oddN = new Float64Array(n); this.starts = new Float64Array(n); // crashes since the start, since the last wipe, and lately; passes lately; how wrong the critic was; where runs begin
    const keys = (this.zones.length + 1) * CAUSES.length; this.groups = Array.from({ length: keys }, () => ({ now: 0, before: 0, peak: 0, total: 0, round: 0, line: [], cases: [] })); this.through = Array.from({ length: this.zones.length + 1 }, () => ({ now: 0, before: 0, round: 0, bad: 0, worse: 0 }));
    this.fails = new Float64Array(4096 * F); this.failN = 0; this.runs = 0; this.kinds = { off: 0, crawl: 0, wrong: 0 }; this.from = [0, 0, 0, 0]; this.points = new Ring(512); this.ended = new Ring(256); this.cars = []; this.fresh = [];
    this.pay = { metres: 0, flat: 0, fast: 0, secs: 0 }; this.fined = new Float64Array(4); this.fines = new Series(['hands', 'edge', 'grip', 'clock']); this.chart = new Series(['practice', 'test', 'time', 'crash', 'exam', 'metres', 'flat', 'fast', 'p10', 'p50', 'p90']); this.hood = new Series(['policy', 'value', 'kl', 'entropy', 'explained', 'rate', 'steer', 'pedal', 'held', 'slope']); this.last = null; this.shape = null;
  }
  cell(s) { const j = Math.floor(s / this.wide) % this.n; return j < 0 ? j + this.n : j; }

  // ---------------------------------------------------------------- hooks: the learner calls these
  /** why: 0 anywhere on the road, 1 just before an earlier crash, 2 just before a mistake in the last test lap, 3 a corner you chose. */
  onEpisodeStart(e, car, why) { const j = this.cell(car.s); this.cars[e] = { run: ++this.runs, points: 0, secs: 0, slow: 0, cell: j, tag: false }; this.from[why]++; this.starts[j]++; }
  /** Just before a choice is acted on. at: its row in this round's notes. */
  onDecide(at, e, car, total) { const m = this.memo && this.memo.length === total * 11 ? this.memo : (this.memo = new Float64Array(total * 11)); at *= 11; m[at] = car.s; m[at + 1] = car.n; m[at + 2] = car.turn; m[at + 3] = car.v; m[at + 4] = car.k; m[at + 5] = car.steer; m[at + 6] = car.pedal; m[at + 7] = car.load; m[at + 8] = car.grip; m[at + 9] = car.power; m[at + 10] = car.aero; }
  /** After a choice. moved: metres along the road. */
  onStep(at, e, car, moved, dt) {
    const k = this.cars[e]; k.points += moved; k.secs += dt; this.pay.metres += moved; this.pay.secs += dt; const j = this.cell(car.s); if (j !== k.cell) { this.passed[k.cell]++; const z = this.zone[k.cell]; if (z !== this.zone[j]) this.through[z + 1].round++; k.cell = j; }
    if (car.off) return; k.slow = car.v < SLOW ? k.slow + dt : 0; if (!k.tag && k.slow > STALL) { k.tag = true; this.onFailure(at, e, car, 'crawl', 0); } else if (!k.tag && Math.cos(car.turn) < 0) { k.tag = true; this.onFailure(at, e, car, 'wrong', 0); }
  }
  /** kind: 'off' the road, 'crawl' (under 30 km/h for four seconds) or 'wrong' way round. There is nothing to hit: practice cars drive through each other. */
  onFailure(at, e, car, kind, cost) {
    const j = this.cell(car.s), i = ((Math.floor(car.s / this.c.ds) % this.c.n) + this.c.n) % this.c.n, safe = this.safe[i], cause = kind === 'off' ? causeOf({ n: car.n, v: car.v, safe, bend: this.bends[i] }) : kind, z = this.zone[j], g = this.groups[(z + 1) * CAUSES.length + CAUSES.indexOf(cause)], k = this.cars[e], id = ++this.failN; this.kinds[kind]++; g.round++; g.total++; g.at = id;
    if (kind === 'off') { this.total[j]++; this.mark[j]++; this.failed[j]++; k.points -= cost; const flat = Math.min(cost, crashCost(0, this.crash)); this.pay.flat += flat; this.pay.fast += cost - flat; }
    this.fails.set([id, k.run, (this.round || 0) + 1, at, k.secs, car.s % this.L, car.n, car.v, safe, car.turn, car.steer, car.pedal, NaN, NaN, z, CAUSES.indexOf(cause), cost], ((id - 1) % 4096) * F); if (kind === 'off') this.fresh.push([at, e, id, (z + 1) * CAUSES.length + CAUSES.indexOf(cause)]);
  }
  /** The fines a player switched on, for one choice. */
  onFine(e, parts) { for (let i = 0; i < 4; i++) { this.fined[i] += parts[i]; this.cars[e].points -= parts[i]; } }
  onEpisodeEnd(e, crashed) { this.points.push(this.cars[e].points); this.ended.push(crashed ? 1 : 0); }
  /** After the networks have changed. r: what improve() reports; l: the learner, whose notes still hold the whole round. */
  onUpdate(r, l) {
    this.round = r.round; const { unit } = this, cars = l.s.cars, back = v => v / unit; for (const [at, , id, key] of this.fresh) { const f = ((id - 1) % 4096) * F; if (this.fails[f] === id) { this.fails[f + 12] = back(l.val[at]); this.fails[f + 13] = back(l.adv[at]); } if (this.groups[key].at === id) this.keep(at, cars, id, key, l); }
    if (this.log) for (const [, , id] of this.fresh) this.log({ type: 'failure', ...this.failure(id) }); this.fresh.length = 0;
    const m = this.memo, fade = 0.92; for (let j = 0; j < this.n; j++) { this.odd[j] *= fade; this.oddN[j] *= fade; this.starts[j] *= fade; } if (m && l.td) for (let at = 0; at < l.td.length; at++) { const j = this.cell(m[at * 11]); this.odd[j] += Math.abs(back(l.td[at])); this.oddN[j]++; }
    for (const q of this.through) { q.now += (q.round - q.now) * 0.1; q.before += (q.round - q.before) * 0.02; q.round = q.bad = q.worse = 0; } this.rates = Float32Array.from(this.failed, (v, j) => v / (v + this.passed[j] + 2)); for (let j = 0; j < this.n; j++) { this.failed[j] *= fade; this.passed[j] *= fade; }
    this.groups.forEach((g, i) => { g.now += (g.round - g.now) * 0.1; g.before += (g.round - g.before) * 0.02; g.round = 0; if (CAUSES[i % CAUSES.length] !== 'crawl') { const q = this.through[Math.floor(i / CAUSES.length)]; q.bad += g.now; q.worse += g.before; } });
    this.groups.forEach((g, i) => { const q = this.through[Math.floor(i / CAUSES.length)]; g.rate = g.now / (q.now + q.bad + 0.2); g.was = g.before / (q.before + q.worse + 0.04); if (r.round > 6 && q.now + q.bad > 1 && g.rate > g.peak) g.peak = g.rate; if (r.round % 4 === 0 && g.total) { g.line.push(g.rate); if (g.line.length > 48) g.line = g.line.filter((_, k) => k % 2); } });
    const p = this.pay, s = Math.max(1e-6, p.secs), q = this.points.sorted(); this.last = { practice: (p.metres - p.flat - p.fast) / s, crash: this.ended.mean(), metres: p.metres / s, flat: -p.flat / s, fast: -p.fast / s, p10: percentile(q, 0.1), p50: percentile(q, 0.5), p90: percentile(q, 0.9), kmh: p.metres / s * 3.6 }; this.lastFines = Array.from(this.fined, v => -v / s); this.fined.fill(0); this.last.practice += this.lastFines.reduce((a, b) => a + b, 0); this.pay = { metres: 0, flat: 0, fast: 0, secs: 0 };
    this.hood.push(r.decisions, { policy: r.policy, value: r.value, kl: r.moved, entropy: r.entropy, explained: r.explained, rate: r.rate, steer: r.spread[0], pedal: r.spread[1], held: r.held, slope: r.slope }); this.shape = r.shape || null; if (this.log) this.log({ type: 'round', ...r, shape: undefined, ...this.last });
  }
  /** A test lap: the driver as it is, nothing random. exam: the last exam's result, if one was sat. */
  onEval(test, decisions, exam) { this.chart.push(decisions, { ...(this.last || {}), test: test.points, time: test.time || NaN, exam: exam ? exam.clean / exam.of : NaN }); { const k = this.lastFines; if (k) this.fines.push(decisions, { hands: k[0], edge: k[1], grip: k[2], clock: k[3] }); } if (this.log) this.log({ type: 'test', decisions, time: test.time, mistakes: test.offs.map(Math.round), points: test.points, exam: exam || undefined }); }

  // ---------------------------------------------------------------- reading it back
  failure(id) { const f = ((id - 1) % 4096) * F; if (this.fails[f] !== id) return null; const o = {}; FIELDS.forEach((k, i) => { o[k] = this.fails[f + i]; }); o.cause = CAUSES[o.cause]; o.corner = o.zone < 0 ? 'a straight' : this.zones[o.zone].name; return o; }
  /** Keeps the choices that led to one crash, with what the critic expected and how each turned out. */
  keep(at, cars, id, key, l) {
    const steps = [], m = this.memo, s = l.s; for (let q = at; q >= 0 && steps.length < K; q -= cars) { if (q !== at && l.end[q]) break; const i = q * 11; steps.unshift({ car: { s: m[i], n: m[i + 1], turn: m[i + 2], v: m[i + 3], k: m[i + 4], steer: m[i + 5], pedal: m[i + 6], load: m[i + 7], grip: m[i + 8], power: m[i + 9], aero: m[i + 10], off: false }, act: [l.act[q * 2] * l.side[q], l.act[q * 2 + 1]], worth: l.val[q] / this.unit, better: l.adv[q] / this.unit, earned: l.rew[q] / this.unit }); }
    if (steps.length < 8) return; const g = this.groups[key]; g.cases.push({ ...this.failure(id), key, choices: l.decisions, spread: [Math.exp(l.spread[0]), Math.exp(l.spread[1])], cars: s.cars, steps }); if (g.cases.length > CASES) g.cases.shift(); g.fresh = true;
  }
  /** The groups worth telling someone about, worst first. */
  worst(most = 6) {
    let all = 0; for (const g of this.groups) all += g.now; return this.groups.map((g, key) => ({ key, zone: Math.floor(key / CAUSES.length) - 1, cause: CAUSES[key % CAUSES.length], share: all > 0 ? g.now / all : 0, rate: g.rate || 0, was: g.was || 0, peak: g.peak, total: g.total, line: g.line, trend: trendOf(g, this.round || 0) })).filter(g => g.total > 2 && (g.share > 0.02 || g.trend === 'fixed' && g.peak > 0.12)).sort((a, b) => (a.trend === 'fixed') - (b.trend === 'fixed') || b.share - a.share).slice(0, most);
  }
  /** For each corner: the share of tries that crash there lately, crashes so far, and the share of runs that start there. */
  corners() {
    const sum = this.starts.reduce((a, b) => a + b, 0) || 1; return this.zones.map((z, i) => { let bad = 0, total = 0, share = 0; for (let k = 0; k < CAUSES.length; k++) { const g = this.groups[(i + 1) * CAUSES.length + k]; bad += CAUSES[k] === 'crawl' ? 0 : g.rate || 0; total += g.total; } for (let j = 0; j < this.n; j++) if (this.zone[j] === i) share += this.starts[j]; return { rate: Math.min(1, bad), seen: this.through[i + 1].now + this.through[i + 1].bad, total, share: share / sum }; });
  }
  /** Everything the screen needs, small enough to send a few times a second. */
  view() {
    const cases = []; this.groups.forEach(g => { if (g.fresh) { g.fresh = false; cases.push(g.cases[g.cases.length - 1]); } }); const begun = this.from.reduce((a, b) => a + b, 0) || 1;
    return { runs: this.runs, fails: this.failN, kinds: { ...this.kinds }, rates: this.rates || new Float32Array(this.n), total: Float32Array.from(this.total), mark: Float32Array.from(this.mark), odd: Float32Array.from(this.odd, (v, j) => this.oddN[j] > 3 ? v / this.oddN[j] : 0), corners: this.corners(), groups: this.worst(), cases, from: this.from.map(v => v / begun), chart: this.chart.view(), hood: this.hood.view(), fines: this.fines.view(), shape: this.shape, last: this.last };
  }
  wipe() { this.mark.fill(0); }
  pack() { return { chart: this.chart.pack(), hood: this.hood.pack(), fines: this.fines.pack(), total: Float32Array.from(this.total), runs: this.runs, fails: this.failN, points: this.points.pack(), ended: this.ended.pack() }; }
  /** Carry on from a saved driver: its charts, its map of crashes and its counts. The latest runs come too: straight after a restart only crashes have ended, so without them the first round would read as 100% crashes. */
  unpack(k) { if (!k) return this; this.chart.unpack(k.chart); this.hood.unpack(k.hood); this.fines.unpack(k.fines); if (k.total && k.total.length === this.n) this.total.set(k.total); this.runs = k.runs || 0; this.failN = k.fails || 0; this.points.unpack(k.points); this.ended.unpack(k.ended); return this; }
}
/** Is this kind of mistake going away? Compares the last ten or so rounds with the last fifty. A rule of thumb, not a test. */
export function trendOf(g, round) { if (round < 12) return 'new'; const now = g.rate || 0, was = g.was || 0; if (g.peak > 0.08 && now < 0.015) return 'fixed'; if (now < was * 0.75) return 'shrinking'; if (now > was * 1.3 && now > 0.02) return 'growing'; return 'stuck'; }
