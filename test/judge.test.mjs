import { test } from 'node:test';
import assert from 'node:assert/strict';
import { converged, illusion, guards, stageOf, Judge, RULES, STAGES, describe } from '../src/judge.js';
import { zonesOf } from '../src/record.js';

const good = { decisions: 8e6, bests: [[5e5, 90], [2e6, 80], [5e6, 79.95]], exams: [5, 4, 5].map(clean => ({ clean, of: 5 })), kls: Array(30).fill(0.012) };
test('converged needs all three: no time found, exams passed, settled down', () => {
  assert.ok(converged(good).done); assert.equal(converged(good).checks.length, 3); assert.ok(converged(good).checks.every(k => k.ok && k.value && k.need));
  assert.ok(!converged({ ...good, bests: [[5e5, 90], [5e6, 80], [7.9e6, 78]] }).done, 'it is still finding time');
  assert.ok(!converged({ ...good, exams: [5, 3, 5].map(clean => ({ clean, of: 5 })) }).done, 'it failed one of the last three exams');
  assert.ok(!converged({ ...good, exams: good.exams.slice(1) }).done, 'it has only sat two exams');
  assert.ok(!converged({ ...good, kls: Array(30).fill(0.04) }).done, 'it is still changing a lot');
});
test('it cannot be called finished before a clean lap, or soon after one', () => {
  const none = converged({ ...good, bests: [] }); assert.ok(!none.done); assert.equal(none.checks[0].value, 'no clean lap yet');
  const fresh = converged({ ...good, decisions: 1.5e6, bests: [[1e6, 90]] }); assert.ok(!fresh.done); assert.match(fresh.checks[0].value, /too soon/);
});
test('patience grows with practice, so a long run needs a long flat stretch', () => {
  const bests = [[1e6, 90], [15.5e6, 80]]; assert.ok(!converged({ ...good, decisions: 18e6, bests }).done, '2.5 million flat choices out of 18 million is not enough'); assert.ok(converged({ ...good, decisions: 21e6, bests }).done);
});
test('it spots practice getting better while test laps stand still', () => {
  const up = Array.from({ length: 30 }, (_, i) => 30 + i), flat = Array(30).fill(40); assert.ok(illusion(up, flat)); assert.ok(!illusion(up, up)); assert.ok(!illusion(flat, flat)); assert.ok(!illusion(up.slice(0, 20), flat.slice(0, 20)), 'too few rounds to say');
});
const calm = { moved: 0.012, value: 0.01, explained: 0.95, spread: [0.3, 0.3] }, watch = (more = {}, u = {}) => guards({ round: 40, updates: [...Array(20).fill(calm), { ...calm, ...u }], kmh: 150, crash: 0.5, best: false, start: 0.5, practice: [], test: [], ...more }).filter(g => !g.ok).map(g => g.id);
test('each warning light has its own cause, and none are lit in a healthy run', () => {
  assert.deepEqual(watch(), []); assert.deepEqual(watch({}, { moved: 0.2 }), ['step']); assert.deepEqual(watch({}, { value: 1, explained: 0.1 }), ['critic']); assert.deepEqual(watch({}, { spread: [0.02, 0.03] }), ['nudges']);
  assert.deepEqual(watch({ kmh: 30, crash: 0.1 }), ['loophole'], 'crawling to avoid fines'); assert.deepEqual(watch({ kmh: 30, crash: 0.1, best: true }), []);
  assert.deepEqual(watch({ practice: Array.from({ length: 30 }, (_, i) => 30 + i), test: Array(30).fill(40) }), ['real']); assert.deepEqual(guards({ updates: [] }), []);
});
test('stages follow the test laps', () => {
  const at = more => STAGES[stageOf({ round: 20, mistakes: 40, firstMistakes: 50, best: 0, cut: 93, done: false, ...more })];
  assert.equal(at({ round: 0 }), 'Random numbers'); assert.equal(at({}), 'Staying on the road'); assert.equal(at({ mistakes: 20 }), 'Learning the corners'); assert.equal(at({ mistakes: 2 }), 'Linking a whole lap'); assert.equal(at({ mistakes: 2, crawling: true }), 'Staying on the road');
  assert.equal(at({ best: 100 }), 'Finding time'); assert.equal(at({ best: 92 }), 'Quick enough to race'); assert.equal(at({ best: 92, done: true }), 'Converged enough');
});
const zones = zonesOf([{ name: 'Hairpin', s: 500 }, { name: 'Chicane', s: 1500 }], 2000), judge = () => new Judge({ zones, length: 2000, target: 60, cut: 64, ladder: [['P1', 'Ann', 60], ['P20', 'Bo', 63]] }), up = { moved: 0.01, value: 0.01, explained: 0.9, spread: [0.4, 0.4], kmh: 150 };
const lap = (offs, time = 0) => ({ offs, time, points: 40 }), look = (j, round, t, rate = [0, 0], more = {}) => j.look({ round, run: 1, decisions: round * 8192, spent: round }, { test: t, corners: rate.map(r => ({ rate: r, seen: 9, total: 100 })), update: round ? up : null, practice: 40, ...more });
test('the journal says what was learned, once, in order', () => {
  const j = judge(); look(j, 0, lap([400, 900, 1500])); for (let r = 1; r < 9; r++) look(j, r, lap([500, 1500]), [0.7, 0.9]); for (let r = 9; r < 16; r++) look(j, r, lap([1500]), [0.01, 0.9]); look(j, 16, lap([], 70), [0, 0.1], { crashes: 1234 }); look(j, 17, lap([], 62), [0, 0]); look(j, 18, lap([], 62), [0, 0]);
  const text = j.m.log.map(e => e.text); assert.match(text[0], /^Before any practice: 3 mistakes/); assert.equal(text.filter(t => /Stopped crashing at Hairpin/.test(t)).length, 1); assert.ok(text.some(t => /First clean lap: 1:10.000, after 1,234 crashes/.test(t))); assert.ok(text.some(t => /Quick enough to race/.test(t))); assert.ok(text.some(t => /Quicker than Bo’s real lap, in this game’s car/.test(t)));
  assert.ok(j.m.log.every((e, i, a) => !i || e.round >= a[i - 1].round)); assert.equal(new Set(text).size, text.length, 'nothing is said twice'); assert.equal(j.news().length, text.length); assert.equal(j.news().length, 0);
});
test('a corner it forgets goes back in the journal', () => {
  const j = judge(); look(j, 0, lap([500, 1500])); for (let r = 1; r < 9; r++) look(j, r, lap([500]), [0.7, 0]); for (let r = 9; r < 16; r++) look(j, r, lap([]), [0.01, 0]); for (let r = 16; r < 22; r++) look(j, r, lap([500]), [0.4, 0]);
  assert.equal(j.m.log.filter(e => /Crashing at Hairpin again/.test(e.text)).length, 1);
});
test('its rules can be changed, and a saved journal carries on', () => {
  const j = new Judge({ zones, length: 2000, target: 60, rules: { patience: 10 } }); assert.equal(j.rules.patience, 10); assert.equal(j.rules.gain, RULES.gain); look(j, 0, lap([500])); const k = new Judge({ zones, length: 2000, target: 60 }, structuredClone(j.m)); assert.equal(k.m.log.length, 1); look(k, 0, lap([500])); assert.equal(k.m.log.length, 1);
});
test('a group of mistakes reads as words', () => { assert.deepEqual(describe({ zone: 1, cause: 'fast', share: 0.21, rate: 0.5, was: 0.8 }, zones), { where: 'Chicane', what: 'going in too fast', share: '21%', now: '50%', was: '80%' }); assert.equal(describe({ zone: -1, cause: 'drift', share: 0, rate: 0, was: 0 }, zones).where, 'On the straights'); });
