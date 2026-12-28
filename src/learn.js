// The training loop. It runs in its own thread so the page stays smooth: drive, score, adjust, take a test lap, report, repeat.
import { makeCircuit, newF1, senseF1, F1_OBS, G } from './f1.js';
import { LIVE, LiveLearner, testLap, sitExam, driver } from './live.js';
import { refine, findCorners } from './sketch.js';
import { Recorder } from './record.js';
import { Judge } from './judge.js';
import { makeSchool, makeLeague } from './academy.js';
import { makeTrial } from './trial.js';

/** Choices a second for each car. Real time is 15, because that is how often a driver decides. */
export const PACES = { real: 15, fast: 120, flat: Infinity };
const HOLD = 1500, clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export const EXAM_EVERY = 12, VERSIONS = 16;
/** What the critic thinks of the road: for each stretch, the points it expects from a steady start, and how many fewer if the car arrives a quarter too fast. The same questions every time, so a change means the critic has changed. */
export function probe(l, n) {
  const { c } = l, L = c.length, IN = F1_OBS + 1, at = (j, k) => { const s = (j + 0.5) * L / n, i = Math.floor(s / c.ds) % c.n, v = Math.min(92, l.pace[i] * k), car = newF1(s, 0, v); car.k = c.k[i]; car.load = Math.min(1, v * v * Math.abs(car.k) / (c.car.mu * (G + c.car.cL * v * v))); return car; }, o = new Float32Array(F1_OBS), worth = new Float32Array(2 * n), most = l.s.batch, x = l.pick;
  for (let from = 0; from < 2 * n; from += most) { const m = Math.min(most, 2 * n - from); for (let i = 0; i < m; i++) { const q = from + i; senseF1(c, at(q % n, q < n ? 0.85 : 1.25), o); x.set(o, i * IN); x[i * IN + IN - 1] = 1; } const w = l.critic.forward(x, m); for (let i = 0; i < m; i++) worth[from + i] = w[i * l.critic.o] / (0.45 * (1 - l.s.gamma)); }
  return { expect: worth.slice(0, n), danger: Float32Array.from({ length: n }, (_, j) => worth[j] - worth[j + n]) };
}
/** The line and speed of a test lap, every 15 metres, in two bytes each: tenths of a metre left of centre, and metres a second. */
export function pathOf(rows, L) { const n = Math.round(L / 15), N = new Int8Array(n), V = new Uint8Array(n); let j = 1; for (let i = 0; i < n; i++) { const s = i * L / n; while (j < rows.length - 1 && rows[j][1] < s) j++; const a = rows[j - 1], b = rows[j], u = clamp((s - a[1]) / (b[1] - a[1] || 1), 0, 1); N[i] = Math.round(clamp(a[2] + (b[2] - a[2]) * u, -12.7, 12.7) * 10); V[i] = Math.round(a[3] + (b[3] - a[3]) * u); } return { n: N, v: V }; }

/** send(message, buffers): everything the screen hears. log(event): every run, crash, round and test as it happens, for the headless trainer. */
export function makeTrainer(send, now = () => performance.now(), log = null) {
  let l = null, c = null, rec = null, judge = null, on = false, once = false, pace = 'flat', stage = 'drive', hold = 0, last = 0, owed = 0, shown = 0, saved = 0, seenAt = 0, brainAt = 0, roundAt = 0, next = 0, r = null, st = null, exam = null, quick = null;
  const brain = () => driver(l.brain(), l.s.hidden), at = () => ({ round: l.round, run: rec.runs, decisions: l.decisions, spent: st.spent });
  /** Keeps a version of the driver. Milestones stay; the rest are thinned out so they stay evenly spread over its life. */
  function version(why, q, w = l.brain().slice()) {
    const see = probe(l, rec.n), v = { ...at(), why, time: q.time, mistakes: q.offs.length, points: q.points, offs: Float32Array.from(q.offs), w, path: pathOf(q.rows, c.length), danger: see.danger }; st.ages.push(v); if (log) log({ type: 'version', ...at(), why, time: q.time, mistakes: q.offs.length });
    while (st.ages.length > VERSIONS) { let worst = -1, least = 1e9; for (let i = 1; i < st.ages.length - 1; i++) { const gap = Math.log((st.ages[i + 1].decisions + 2e4) / (st.ages[i - 1].decisions + 2e4)) + (st.ages[i].why ? 9 : 0); if (gap < least) { least = gap; worst = i; } } st.ages.splice(worst, 1); }
    send({ type: 'ages', ages: st.ages.map(a => ({ ...a })) });
  }
  /** Everything a driver needs to carry on. Until it has a best lap, its newest brain goes along too, so it can still be shown while it rests. */
  const pack = () => ({ ...st, stage: judge.stage, now: st.best ? null : { w: l.brain().slice(), q: l.critic.flat().slice() }, seed: l.seed, settings: l.s, decisions: l.decisions, round: l.round, grown: l.grown, runs: rec.runs, pack: l.pack(), ages: st.ages.map(a => ({ ...a })), notes: rec.pack(), judge: { ...judge.m, solved: [...judge.m.solved], peak: [...judge.m.peak], log: [...judge.m.log], said: { ...judge.m.said } } });
  const save = () => { if (!l) return; saved = now(); send({ type: 'save', state: pack() }); };
  function cars(force) { const t = now(); if (!force && t - shown < 30) return; shown = t; const n = l.s.cars, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) { const k = l.cars[i]; a[i * 4] = k.s; a[i * 4 + 1] = k.n; a[i * 4 + 2] = k.v; a[i * 4 + 3] = rec.cars[i].points / Math.max(1, rec.cars[i].secs); } const w = new Float32Array(l.wrecks); l.wrecks.length = 0; send({ type: 'cars', cars: a, wrecks: w, pace, spent: st.spent, decisions: l.decisions, runs: rec.runs, crashes: st.crashes + l.tally.crashes }, [a.buffer, w.buffer]); }
  /** The newest brain, for the cars on screen. */
  function mind(force) { const t = now(); if (!force && t - brainAt < 300) return; brainAt = t; const w = l.brain().slice(), q = l.critic.flat().slice(); send({ type: 'brain', w, q, wide: [Math.exp(l.spread[0]), Math.exp(l.spread[1])], round: l.round }, [w.buffer, q.buffer]); }
  /** Everything written down so far, a couple of times a second. */
  function lens(force) { const t = now(); if (!force && t - seenAt < 500) return; seenAt = t; send({ type: 'lens', ...rec.view(), ...probe(l, rec.n), journal: judge.news(), guards: judge.guards, verdict: judge.verdict, stage: judge.stage, done: judge.m.done, exam, ...at(), updates: l.opt, saved: l.pool.length }); }
  /** The test lap: the driver as it is, nothing random, against the clock. What goes wrong in it is practised next. */
  function test() {
    const q = quick = testLap(c, brain(), l.pace, { crash: l.s.crash }); l.study(q); st.tests++; const news = q.time && (!st.best || q.time < st.best.time), had = st.best ? st.best.time : 0, was = judge.stage; let sat = null;
    if (st.best && l.round % EXAM_EVERY === 0) { exam = sat = { ...sitExam(c, brain(), l.pace, l.s.crash), ...at() }; }
    if (q.time && !st.first) st.first = { decisions: l.decisions, spent: st.spent, crashes: st.crashes, runs: rec.runs, tests: st.tests }; if (news) st.best = { time: q.time, decisions: l.decisions, spent: st.spent, w: l.brain().slice(), q: l.critic.flat().slice(), rows: rowsOf(q, 6) };
    rec.onEval(q, l.decisions, exam); const heard = rec.last || {}; judge.look(at(), { test: q, corners: rec.rates ? rec.corners() : [], update: r ? { moved: r.moved, value: r.value, explained: r.explained, spread: r.spread, kmh: heard.kmh } : null, exam: sat, practice: heard.practice, crash: heard.crash ?? 1, crashes: st.crashes }); if (log && sat) log({ type: 'exam', ...sat });
    const why = !l.round ? 'before any practice' : news && !had ? 'first clean lap' : news && judge.cut && q.time <= judge.cut && !(had <= judge.cut) ? 'quick enough to race' : judge.m.done && !st.told ? 'converged enough' : ''; if (why) { version(why, q); next = Math.max(3e4, l.decisions * 1.5); } else if (l.decisions >= next && (q.time || !st.best || l.decisions > next * 1.25)) { next = Math.max(3e4, l.decisions * 1.5); version('', q); }
    const t = now(); if (news || pace !== 'flat' || t - roundAt > 120 || !l.round) { roundAt = t; const rows = rowsOf(q, 4); send({ ...(r || {}), shape: undefined, type: 'round', cars: l.s.cars, wrecked: r ? r.crashes : 0, ...at(), runs: rec.runs, crashes: st.crashes, tests: st.tests, metres: st.metres, test: { time: q.time, took: q.took, done: q.done, offs: q.offs, points: q.points, rows }, first: st.first, best: st.best ? { time: st.best.time, decisions: st.best.decisions, spent: st.best.spent } : null }, [rows.buffer]); }
    if (news) send({ type: 'best', best: { ...st.best } }); mind(pace === 'real' || !l.round); lens(pace === 'real' || !l.round || was !== judge.stage);
    if (judge.m.done && !st.told) { st.told = true; on = false; lens(true); mind(true); save(); send({ type: 'done', verdict: judge.verdict, best: st.best.time }); }
  }
  return {
    get learner() { return l; }, get state() { return st; }, get recorder() { return rec; }, get judge() { return judge; }, get running() { return on; }, pack,
    handle(m) {
      if (m.type === 'perfect') { const d = m.data, t = refine(d, m.sweeps || 9, (best, done) => send({ type: 'closer', time: best, done })); send({ type: 'perfect', data: t }); }
      if (m.type === 'start') {
        c = makeCircuit(m.data); const f = m.from, corners = m.corners || findCorners(c), set = { ...LIVE, ...(f ? f.settings : {}), ...(m.settings || {}) }; rec = new Recorder(c, corners, { crash: set.crash, gamma: set.gamma, log }); if (f) rec.unpack(f.notes); l = new LiveLearner(c, m.seed || 1, set, false, rec); exam = null; quick = null;
        judge = new Judge({ zones: rec.zones, length: c.length, target: m.target || m.data.ideal, cut: m.cut || 0, ladder: m.ladder || [], start: set.curious, rules: m.rules }, f && f.judge && f.judge.solved.length === rec.zones.length ? structuredClone(f.judge) : null);
        judge.tell = log && (e => log({ type: 'journal', ...e }));
        st = { spent: 0, crashes: 0, tests: 0, metres: 0, first: null, best: null, ages: [], told: false, ...(f ? { spent: f.spent, crashes: f.crashes, tests: f.tests, metres: f.metres, first: f.first, best: f.best, ages: f.ages.map(a => ({ ...a })), told: !!f.told } : {}) };
        if (f) { l.adopt(f.pack); l.decisions = f.decisions; l.round = f.round; l.grown = f.grown; if (!f.notes) rec.runs = f.runs; next = Math.max(3e4, (f.ages.length ? f.ages[f.ages.length - 1].decisions : f.decisions) * 1.5); } else next = 0;
        stage = 'drive'; r = null; on = true; once = false; pace = m.pace || 'flat'; owed = 0; hold = 0; last = saved = now(); cars(true); test(); // the first test lap shows what it can do before any practice
      }
      if (!l) return; if (m.type === 'pace') { pace = m.pace; hold = 0; owed = 0; } if (m.type === 'pause') { on = false; save(); } if (m.type === 'go') { on = true; once = false; last = now(); } if (m.type === 'step') { on = once = true; last = now(); }
      if (m.type === 'save') save(); if (m.type === 'prices') { l.s.crash = rec.crash = m.crash; l.s.fines = { ...m.fines }; } if (m.type === 'drill') l.focus = m.on ? { from: m.from, s: m.s } : null; if (m.type === 'wipe') { rec.wipe(); lens(true); }
    },
    /** Does a little work and says how many milliseconds to wait before the next turn. */
    turn() {
      if (!on || !l) return -1; const t = now(), gone = (t - last) / 1000, dt = Math.min(0.25, gone); last = t; st.spent += Math.min(gone, 5); // a round can take a second on a busy computer; anything longer than five was the computer asleep
      if (t < hold) return Math.min(50, hold - t);
      if (stage === 'drive') { let full = false; if (pace === 'flat') { while (!full && now() - t < 14) full = l.collect(4); } else { owed = Math.min(owed + dt * PACES[pace], 10); const n = Math.floor(owed); if (n) { owed -= n; full = l.collect(n); } } cars(); if (full) stage = 'learn'; else return pace === 'flat' ? 0 : 8; }
      if (stage === 'learn') { r = l.improve(); st.crashes += r.crashes; st.metres += r.kmh / 3.6 * r.choices / 15; stage = 'adjust'; if (pace === 'real') { send({ ...r, shape: undefined, type: 'stage', at: 'score' }); hold = now() + HOLD; return 20; } }
      if (stage === 'adjust') { stage = 'test'; if (pace === 'real') { send({ type: 'stage', at: 'adjust' }); hold = now() + HOLD; return 20; } }
      // Every round until the first clean lap, then every other one: the schedule follows the round, not the clock, so a seed always gives the same driver.
      if (stage === 'test') { stage = 'drive'; if (!st.best || l.round % 2 === 0) test(); if (now() - saved > 5000) save(); if (once) { once = on = false; mind(true); lens(true); save(); send({ type: 'held' }); return -1; } if (on && pace === 'real') { send({ type: 'stage', at: 'test' }); hold = now() + HOLD; return 20; } } return on ? 0 : -1;
    } };
}
/** The first so many columns of a test lap in one block: clock, metres, metres left, metres a second, pedal, steering. */
function rowsOf(q, wide) { const a = new Float32Array(q.rows.length * wide); q.rows.forEach((k, i) => { for (let j = 0; j < wide; j++) a[i * wide + j] = k[j]; }); return a; }

if (typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope) {
  const send = (m, move) => self.postMessage(m, move || []), bell = new MessageChannel(); let going = false, t = null; // the first message says what this thread is for
  const again = () => { const wait = t.turn(); if (wait < 0) { going = false; return; } if (wait < 1) bell.port2.postMessage(0); else setTimeout(again, wait); }; bell.port1.onmessage = again; // a message comes back sooner than the shortest timer
  self.onmessage = e => { t = t || ({ school: makeSchool, league: makeLeague, trial: makeTrial }[e.data.type] || makeTrainer)(send); t.handle(e.data); if (!going) { going = true; again(); } };
}
