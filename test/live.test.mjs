import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeCircuit } from '../src/f1.js';
import { makeRng } from '../src/core.js';
import { LiveLearner, testLap, driver, safeSpeeds, crashCost } from '../src/live.js';
import { makeTrainer } from '../src/learn.js';
import { shape, circuitFrom, surprise } from '../src/sketch.js';
const suzuka = JSON.parse(readFileSync(new URL('../data/suzuka.json', import.meta.url))), drawn = circuitFrom(shape(surprise(makeRng(3))), suzuka.car);

test('a harder crash costs more, and a careful coach charges more for it', () => { assert.ok(crashCost(80, 10) > 2 * crashCost(40, 10)); assert.equal(crashCost(50, 30), 3 * crashCost(50, 10)); });
test('a blank driver cannot lap, and its test lap says where it went wrong', () => {
  const c = makeCircuit(suzuka), l = new LiveLearner(c, 1), q = testLap(c, driver(l.brain(), l.s.hidden), l.pace); assert.equal(q.time, 0); assert.ok(q.offs.length > 5); assert.ok(q.offs.every(s => s >= 0 && s <= c.length)); assert.ok(q.before.length > 5); assert.ok(q.points < 30);
});
test('it learns a drawn track from nothing, inside the training loop, and can stop and carry on', () => {
  const got = {}, all = []; const t = makeTrainer(m => { (got[m.type] ||= []).push(m); all.push(m.type); }); t.handle({ type: 'start', data: drawn, seed: 2, pace: 'flat' }); assert.equal(got.round[0].decisions, 0, 'the first test lap comes before any practice'); assert.equal(got.round[0].test.time, 0);
  const t0 = performance.now(); while (performance.now() - t0 < 25000 && !(t.state.best && t.learner.round > 12)) t.turn(); assert.ok(t.state.best, 'no clean lap yet'); const end = got.round[got.round.length - 1]; assert.ok(end.first.decisions > 0 && end.crashes > 50 && end.runs > 128); assert.ok(end.test.points > got.round[0].test.points);
  const c = makeCircuit(drawn), b = t.state.best, again = testLap(c, driver(b.w, 48), safeSpeeds(c), { record: true }); assert.ok(Math.abs(again.time - b.time) < 1e-9, 'the saved driver repeats its lap exactly'); assert.ok(b.time > drawn.ideal * 0.9);
  t.handle({ type: 'pause' }); assert.equal(t.turn(), -1); const save = structuredClone(got.save.at(-1).state), u = makeTrainer(m => { (got['2' + m.type] ||= []).push(m); }); u.handle({ type: 'start', data: drawn, seed: 9, from: save }); assert.equal(got['2round'][0].decisions, save.decisions); assert.ok(got['2round'][0].test.offs.length < got.round[0].test.offs.length, 'it did not forget');
  assert.ok(save.ages.length >= 2 && save.ages[0].decisions === 0);
});
