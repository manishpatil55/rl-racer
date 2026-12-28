import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeCircuit } from '../src/f1.js';
import { makeRng } from '../src/core.js';
import { testLap, driver, safeSpeeds } from '../src/live.js';
import { makeTrainer, VERSIONS, EXAM_EVERY } from '../src/learn.js';
import { shape, circuitFrom, surprise } from '../src/sketch.js';
import { Mind, Run, Student, Pack, Duel, Parade, Replay, Ghost, whatIf, chance, CHOICES } from '../src/student.js';
import { freeze, thaw, keepDriver, readDriver, dropDriver, brainOf, checkpoint } from '../src/drivers.js';
import { reportPage } from '../src/report.js';
const suzuka = JSON.parse(readFileSync(new URL('../data/suzuka.json', import.meta.url))), drawn = circuitFrom(shape(surprise(makeRng(3))), suzuka.car), c = makeCircuit(drawn), few = { cars: 32 };
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
/** A trainer with its own clock, so nothing here depends on how busy the computer is. */
function train(start, { until = () => false, rounds = 1, speed = 1, log = null } = {}) { let clock = 0; const got = [], t = makeTrainer(m => got.push(m), () => clock += speed, log); t.handle({ type: 'start', data: drawn, seed: 2, pace: 'flat', settings: few, ...start }); const to = t.learner.round + rounds; let n = 0; while (t.running && t.learner.round < to && !until(t) && n++ < 1e6) t.turn(); return { t, got, of: type => got.filter(m => m.type === type) }; }

test('a seed gives the same driver on a slow computer and a fast one', () => { const a = train({}, { rounds: 5, speed: 0.4 }).t, b = train({}, { rounds: 5, speed: 5 }).t; assert.deepEqual(Array.from(a.learner.brain()), Array.from(b.learner.brain())); assert.notDeepEqual(Array.from(a.learner.brain()), Array.from(train({ seed: 3 }, { rounds: 5 }).t.learner.brain())); });
test('one round at a time: it drives, learns, tests, then waits', () => {
  const { t, of } = train({}, { rounds: 1 }); t.handle({ type: 'pause' }); const was = t.learner.round; assert.equal(t.turn(), -1); assert.equal(t.learner.round, was); t.handle({ type: 'step' }); let n = 0; while (t.turn() >= 0 && n++ < 1e6); assert.equal(t.learner.round, was + 1); assert.equal(of('held').length, 1); assert.equal(t.turn(), -1, 'and it stays stopped');
});
test('it writes a log a program can read, and saves carry on where they stopped', () => {
  const log = [], { t, of } = train({}, { rounds: 26, log: e => log.push(JSON.parse(JSON.stringify(e))) }); for (const type of ['round', 'test', 'failure', 'version', 'journal']) assert.ok(log.some(e => e.type === type), `no ${type} in the log`); assert.equal(log.filter(e => e.type === 'round').length, 26);
  t.handle({ type: 'save' }); const save = thaw(freeze(of('save').at(-1).state)), k = train({ from: save }, { rounds: 1 }).t; assert.equal(k.learner.round, t.learner.round + 1); assert.ok(k.state.crashes >= t.state.crashes); assert.equal(k.judge.m.log[0].text, t.judge.m.log[0].text); assert.equal(k.state.ages[0].why, 'before any practice');
  assert.ok(t.state.ages.length >= 2 && t.state.ages.length <= VERSIONS); assert.ok(t.state.ages.every((a, i, all) => !i || a.decisions > all[i - 1].decisions)); assert.ok(EXAM_EVERY > 0);
});
test('drilling a corner sends practice there, and letting go stops it', () => {
  const { t } = train({}, { rounds: 2 }), z = t.recorder.zones[1]; const share = () => { t.recorder.starts.fill(0); const to = t.learner.round + 3; while (t.learner.round < to) t.turn(); return t.recorder.corners()[1].share; }, plain = share(); t.handle({ type: 'drill', from: z.from, s: z.s, on: true }); const drilled = share(); t.handle({ type: 'drill', on: false }); assert.equal(t.learner.focus, null); assert.ok(drilled > 0.35 && drilled > plain + 0.15, `${plain} then ${drilled}`);
});

const { t: taught, of: said } = train({ seed: 5 }, { rounds: 24 }); taught.handle({ type: 'step' }); while (taught.turn() >= 0); const brain = said('brain').at(-1), mind = new Mind(); mind.learn(brain);
test('the car on screen is the driver that is learning, not a stand-in', () => { assert.deepEqual(Array.from(brain.w), Array.from(taught.learner.brain())); assert.equal(brain.round, taught.learner.round); const w = driver(taught.learner.brain(), 48), run = new Run(c, mind, { ...taught.learner.cars[0], off: false }, { plain: true }), o = mind.sees; run.step(); const a = w(o); near(run.act[0], Math.max(-1, Math.min(1, a[0])), 1e-6); near(run.act[1], Math.max(-1, Math.min(1, a[1])), 1e-6); });
test('a student crashes, blames, goes back and lets copies try, then drives on', () => { const seen = [], s = new Student(c, { seed: 4, tell: e => seen.push(e.type) }); s.learn(brain); const modes = new Set(); for (let i = 0; i < 60 * 90; i++) { s.tick(1 / 60); modes.add(s.mode); } assert.ok(modes.has('drive') && modes.has('blame') && modes.has('tries') && modes.has('judge'), [...modes].join()); assert.ok(seen.includes('crash')); });
test('a crash is blamed on the choices before it', () => { const r = new Run(c, mind, taught.recorder.groups.flatMap(g => g.cases)[0].steps[0].car, { nudge: () => 1 }); for (let i = 0; i < 60 * 30 && !r.off; i++) r.step(); assert.ok(r.off); const end = r.steps.at(-1); assert.ok(end.earned < 0); near(end.better, end.earned - end.worth, 1e-3); });
test('a pack goes out in waves of the same size and remembers the furthest anyone got', () => { const far = [], p = new Pack(c, mind, { size: 12, seed: 2, tell: e => far.push(e.best.far) }); for (let i = 0; i < 60 * 330 && far.length < 2; i++) p.step(); assert.ok(far.length >= 2); assert.ok(far.every((v, i) => !i || v >= far[i - 1])); assert.equal(p.runs.length, 12); });
test('two versions race the same road, and the gap has the right sign', () => { const a = taught.state.ages, d = new Duel(c, a.at(-1), a[0]); let n = 0; while (!d.wait && n++ < 60 * 400) d.step(); assert.ok(d.wait > 0, 'it ends'); assert.ok(d.runs[0].mistakes < d.runs[1].mistakes, 'the newer one makes fewer mistakes'); const p = new Parade(c, a, { from: 0, to: 300, v: 30 }); assert.equal(p.runs.length, a.length); for (let i = 0; i < 300; i++) p.tick(1 / 60); assert.ok(p.runs.every(k => k.car.s > 0)); });
test('what if: every choice is tried from the same place, and its own choice is the yardstick', () => { const car = taught.recorder.groups.flatMap(g => g.cases)[0].steps[0].car, before = JSON.stringify(car), w = whatIf(c, mind, car); assert.equal(w.options.length, CHOICES.length); assert.equal(JSON.stringify(car), before, 'looking changes nothing'); assert.deepEqual(whatIf(c, mind, car), w); assert.ok(w.options.every(o => Number.isFinite(o.better))); near(chance(0, 1), 0.5, 1e-6); near(chance(1, 1), 0.8413, 1e-3); near(chance(-1, 1), 0.1587, 1e-3); });
test('a replay shows the crash that was written down', () => { const k = taught.recorder.groups.flatMap(g => g.cases).at(-1), r = new Replay(k); near(r.pose().s, k.steps[0].car.s, 1e-9); r.go(999); assert.equal(r.at, k.steps.length - 1); near(r.pose().s, k.steps.at(-1).car.s, 1e-9); });
test('a ghost is where the lap was at that moment', () => { const q = testLap(c, driver(taught.learner.brain(), 48), safeSpeeds(c), { record: true }), rows = new Float32Array(q.rows.flatMap(k => Array.from(k).slice(0, 6))), g = new Ghost(c, rows, rows[rows.length - 6]); g.start(300); near(g.pose().s, 300, 1); const v = g.pose().v; g.tick(1); near(g.pose().s, 300 + v, 15); });
test('drivers survive being saved, and old or broken saves are not trusted', () => {
  const rec = { slug: 'x', state: taught.pack() }; assert.equal(keepDriver('x', rec), false, 'no storage here, but it is kept for this visit'); const back = readDriver('x'); assert.deepEqual(Array.from(back.state.pack), Array.from(rec.state.pack)); assert.deepEqual(Array.from(back.state.ages.at(-1).w), Array.from(rec.state.ages.at(-1).w)); dropDriver('x'); assert.equal(readDriver('x'), null); assert.ok(freeze(rec).length < 600000, `${freeze(rec).length} characters`);
  const file = thaw(freeze(checkpoint({ track: 'x', seed: 5, settings: taught.learner.s, version: taught.state.ages.at(-1) }))); assert.equal(file.format, 'beat-the-lap driver'); assert.deepEqual(file.sizes, [31, 48, 48, 2]); assert.doesNotThrow(() => driver(file.weights, 48)); assert.equal(file.seed, 5); assert.ok(file.choices > 0 && 'lap' in file.metrics);
});
test('the report stands alone, says what happened, and is safe to open', () => {
  const lens = said('lens').at(-1), page = reportPage({ state: taught.pack(), chart: lens.chart, hood: lens.hood, track: { name: 'My <b>track</b>', target: 50, holder: '', mine: true }, stage: lens.stage, verdict: lens.verdict, groups: [] }); assert.match(page, /^<!doctype html>/i); assert.ok(!page.includes('<b>track</b>'), 'names are escaped'); assert.ok(!/(src|href)="https?:/.test(page), 'it loads nothing from anywhere else'); assert.equal((page.match(/<script/g) || []).length, (page.match(/<\/script>/g) || []).length); assert.match(page, /Is it finished\?/);
});
test('a driver that has no clean lap yet still comes back as itself', () => {
  const { t, of } = train({}, { rounds: 4 }); assert.equal(t.state.best, null); t.handle({ type: 'save' }); const s = thaw(freeze(of('save').at(-1).state)); assert.deepEqual(Array.from(brainOf(s).w), Array.from(t.learner.brain())); assert.equal(brainOf(s).q.length, t.learner.critic.flat().length); assert.equal(s.stage, t.judge.stage);
  assert.equal(brainOf({ best: null, ages: s.ages }).w, s.ages.at(-1).w, 'an older save shows its newest version'); const lap = { time: 60, w: s.ages[0].w }; assert.equal(brainOf({ best: lap, now: null, ages: s.ages }), lap); assert.equal(brainOf({ ages: [] }), null);
});
