import test from 'node:test';
import assert from 'node:assert/strict';
import { RULES } from '../src/core.js';
import { Notebook, habitOf, readRules, RECIPES, SLIDERS, MISSIONS } from '../src/lessons.js';

const gen = (round, e = {}, r = {}) => ({ round,
  exam: { dist: 200, laps: 0.1, crashed: true, ...e },
  report: { decisions: round * 1536, choices: 1536, crashes: 20, metresPerSec: 20, straight: 200, bend: 198, spread: [0.6, 0.6], ...r } });
const parked = n => gen(n, { dist: 1, laps: 0, crashed: false }, { crashes: 0, metresPerSec: 0.1 });
const titles = notes => notes.filter(n => !n.silent).map(n => n.title);

test('habits are read from behaviour', () => {
  assert.equal(habitOf(gen(9, { laps: 1.2, crashed: false })), 'race');
  assert.equal(habitOf(parked(9)), 'park');
  assert.equal(habitOf(gen(9, { dist: 40 }, { crashes: 400 })), 'crash');
  assert.equal(habitOf(gen(9)), null);
});

test('the lap note fires once, and only when a lap happened', () => {
  const b = new Notebook(), ctx = { rules: RULES };
  assert.ok(!titles(b.watch(gen(1), ctx)).some(t => /lap/.test(t)));
  assert.ok(titles(b.watch(gen(2, { laps: 1.1, crashed: false }), ctx)).some(t => /First full lap, in round 2/.test(t)));
  assert.ok(!titles(b.watch(gen(3, { laps: 1.1, crashed: false }), ctx)).some(t => /lap/.test(t)));
});

test('a parked car settles, checks the guess and blames the right rule', () => {
  for (const [guess, right] of [['park', true], ['race', false], [undefined, null]]) {
    const b = new Notebook(), all = [];
    for (let i = 1; i <= 20; i++) all.push(...b.watch(parked(i), { rules: { ...RULES, crash: 100 }, guess }));
    const settled = all.filter(n => n.habit);
    assert.equal(settled.length, 1);
    assert.equal(settled[0].right, right);
    assert.match(settled[0].text, /You do pay it to drive/);
  }
});

test('a car that keeps changing its mind never settles', () => {
  const b = new Notebook();
  for (let i = 1; i <= 30; i++) for (const n of b.watch(i % 3 ? parked(i) : gen(i), { rules: RULES })) assert.ok(!n.habit);
});

test('braking is only claimed when bends really are slower', () => {
  const run = bend => { const b = new Notebook(); return titles(b.watch(gen(5, { laps: 1.5, crashed: false }, { straight: 260, bend }), { rules: RULES })); };
  assert.ok(run(200).includes('It worked out braking'));
  assert.ok(!run(250).includes('It worked out braking'));
});

test('rules from storage are cleaned, and sliders can show every recipe', () => {
  assert.deepEqual(readRules(null), RULES);
  assert.equal(readRules({ crash: 1e9 }).crash, 100);
  assert.equal(readRules({ crash: 'x' }).crash, RULES.crash);
  for (const r of RECIPES) assert.deepEqual(readRules(r.rules), r.rules);
  assert.equal(SLIDERS.length, Object.keys(RULES).length);
  assert.equal(new Set(MISSIONS.map(m => m.id)).size, MISSIONS.length);
});

test('finding its nerve needs real parking first, then real distance', () => {
  const b = new Notebook(), ctx = { rules: { ...RULES, crash: 100 } };
  for (let i = 1; i <= 7; i++) b.watch(parked(i), ctx);
  assert.ok(titles(b.watch(gen(8, { dist: 900 }), ctx)).includes('It found its nerve'));
  const c = new Notebook();
  c.watch(parked(1), ctx);
  assert.ok(!titles(c.watch(gen(2, { dist: 900 }), ctx)).includes('It found its nerve'));
});

test('default rules settle quietly, unusual ones get explained', () => {
  const lap = i => gen(i, { laps: 1.5, dist: 5000, crashed: false }, { crashes: 0 });
  const run = rules => { const b = new Notebook(), all = []; for (let i = 1; i <= 20; i++) all.push(...b.watch(lap(i), { rules })); return all.find(n => n.habit); };
  assert.equal(run(RULES).silent, true);
  assert.match(run({ ...RULES, progress: 0, speed: 2 }).text, /never paid it for laps/);
});
