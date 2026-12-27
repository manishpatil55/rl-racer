// The training loop. It runs in its own thread so the page stays smooth: drive, score, adjust, take a test lap, report, repeat.
import { makeCircuit } from './f1.js';
import { LiveLearner, testLap, driver } from './live.js';
import { refine } from './sketch.js';

/** Choices a second for each car. Real time is 15, because that is how often a driver decides. */
export const PACES = { real: 15, fast: 120, flat: Infinity };
const MOST = 8, HOLD = 1500;

export function makeTrainer(send, now = () => performance.now()) {
  let l = null, c = null, on = false, pace = 'flat', stage = 'drive', hold = 0, last = 0, owed = 0, shown = 0, saved = 0, next = 0, r = null, st = null;
  const brain = () => driver(l.brain(), l.s.hidden);
  function age(extra) { st.ages.push({ decisions: l.decisions, spent: st.spent, ...extra }); if (st.ages.length > MOST) { let worst = 1, least = 1e9; for (let i = 1; i < st.ages.length - 1; i++) { const gap = Math.log((st.ages[i + 1].decisions + 2e4) / (st.ages[i - 1].decisions + 2e4)); if (gap < least) { least = gap; worst = i; } } st.ages.splice(worst, 1); } }
  const save = () => { if (!l) return; saved = now(); send({ type: 'save', state: { ...st, decisions: l.decisions, round: l.round, grown: l.grown, runs: st.runs + l.runs, pack: l.pack(), ages: st.ages.map(a => ({ ...a })) } }); };
  function cars(force) { const t = now(); if (!force && t - shown < 30) return; shown = t; const n = l.s.cars, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const k = l.cars[i]; a[i * 3] = k.s; a[i * 3 + 1] = k.n; a[i * 3 + 2] = k.v; } const w = new Float32Array(l.wrecks); l.wrecks.length = 0; send({ type: 'cars', cars: a, wrecks: w, pace, spent: st.spent, decisions: l.decisions, runs: st.runs + l.runs, crashes: st.crashes + l.tally.crashes }, [a.buffer, w.buffer]); }
  /** The test lap: nothing random, against the clock. Its mistakes are what gets practised next. */
  function test() {
    const q = testLap(c, brain(), l.pace, { crash: l.s.crash }); l.study(q); st.tests++; const news = q.time && (!st.best || q.time < st.best.time);
    if (q.time && !st.first) st.first = { decisions: l.decisions, spent: st.spent, crashes: st.crashes, runs: st.runs + l.runs, tests: st.tests };
    if (news) { st.best = { time: q.time, decisions: l.decisions, spent: st.spent, w: l.brain().slice() }; }
    if (l.decisions >= next) { next = Math.max(3e4, l.decisions * 1.7); if (!q.time && !st.best) age({ time: 0, w: l.brain().slice() }); else { const had = st.ages[st.ages.length - 1]; if (!had || !had.time || had.time - st.best.time > 0.15) age({ time: st.best.time, w: st.best.w }); } send({ type: 'ages', ages: st.ages.map(a => ({ ...a })) }); }
    const rows = new Float32Array(q.rows.length * 4); q.rows.forEach((k, i) => rows.set([k[0], k[1], k[2], k[3]], i * 4));
    send({ ...(r || {}), type: 'round', wrecked: r ? r.crashes : 0, round: l.round, decisions: l.decisions, runs: st.runs + l.runs, crashes: st.crashes, tests: st.tests, spent: st.spent, metres: st.metres, test: { time: q.time, took: q.took, done: q.done, offs: q.offs, points: q.points, rows }, first: st.first, best: st.best ? { time: st.best.time, decisions: st.best.decisions, spent: st.best.spent } : null }, [rows.buffer]);
    if (news) send({ type: 'best', best: { ...st.best } });
  }
  return {
    get learner() { return l; }, get state() { return st; },
    handle(m) {
      if (m.type === 'perfect') { const d = m.data, t = refine(d, m.sweeps || 9, (best, done) => send({ type: 'closer', time: best, done })); send({ type: 'perfect', data: t }); }
      if (m.type === 'start') {
        c = makeCircuit(m.data); l = new LiveLearner(c, m.seed || 1, m.settings || {}); const f = m.from; st = { spent: 0, crashes: 0, tests: 0, runs: 0, metres: 0, first: null, best: null, ages: [], ...(f ? { spent: f.spent, crashes: f.crashes, tests: f.tests, runs: f.runs, metres: f.metres, first: f.first, best: f.best, ages: f.ages.map(a => ({ ...a })) } : {}) };
        if (f) { l.adopt(f.pack); l.decisions = f.decisions; l.round = f.round; l.grown = f.grown; l.runs = 0; next = Math.max(3e4, (f.ages.length ? f.ages[f.ages.length - 1].decisions : f.decisions) * 1.7); } else next = 0;
        stage = 'drive'; r = null; on = true; pace = m.pace || 'flat'; owed = 0; hold = 0; last = saved = now(); cars(true); test(); // the first test lap shows what it can do before any practice
      }
      if (m.type === 'pace') { pace = m.pace; hold = 0; owed = 0; } if (m.type === 'pause') { on = false; save(); } if (m.type === 'go' && l) { on = true; last = now(); } if (m.type === 'save') save();
    },
    /** Does a little work and says how many milliseconds to wait before the next turn. */
    turn() {
      if (!on || !l) return -1; const t = now(), dt = Math.min(0.25, (t - last) / 1000); last = t; st.spent += dt; if (t < hold) return Math.min(50, hold - t);
      if (stage === 'drive') { let full = false; if (pace === 'flat') { while (!full && now() - t < 14) full = l.collect(4); } else { owed = Math.min(owed + dt * PACES[pace], 10); const n = Math.floor(owed); if (n) { owed -= n; full = l.collect(n); } } cars(); if (full) stage = 'learn'; else return pace === 'flat' ? 0 : 8; }
      if (stage === 'learn') { r = l.improve(); st.crashes += r.crashes; st.metres += r.kmh / 3.6 * r.choices / 15; stage = 'adjust'; if (pace === 'real') { send({ ...r, type: 'stage', at: 'score' }); hold = now() + HOLD; return 20; } }
      if (stage === 'adjust') { stage = 'test'; if (pace === 'real') { send({ type: 'stage', at: 'adjust' }); hold = now() + HOLD; return 20; } }
      if (stage === 'test') { stage = 'drive'; test(); if (now() - saved > 4000) save(); if (pace === 'real') { send({ type: 'stage', at: 'test' }); hold = now() + HOLD; return 20; } } return 0;
    } };
}

if (typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope) {
  const t = makeTrainer((m, move) => self.postMessage(m, move || [])), bell = new MessageChannel(); let going = false;
  const again = () => { const wait = t.turn(); if (wait < 0) { going = false; return; } if (wait < 1) bell.port2.postMessage(0); else setTimeout(again, wait); }; bell.port1.onmessage = again; // a message comes back sooner than the shortest timer
  self.onmessage = e => { t.handle(e.data); if (!going) { going = true; again(); } };
}
