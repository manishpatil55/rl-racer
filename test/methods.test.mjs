// Other ways to learn, prices that change mid-run, senses taken away, and the comparisons built on them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeCircuit, senseF1, newF1, F1_OBS } from '../src/f1.js';
import { makeRng } from '../src/core.js';
import { LiveLearner, testLap, driver, safeSpeeds, FINES } from '../src/live.js';
import { METHODS, TWEAKS, MOVES, makeLearner, playerOf } from '../src/rivals.js';
import { SENSES, sensesOf, blinded, senseTest } from '../src/senses.js';
import { makeTrial } from '../src/trial.js';
import { makeTrainer } from '../src/learn.js';
import { changes, changeText } from '../src/judge.js';
import { addLap, lapRows } from '../src/records.js';
import { shape, circuitFrom, surprise } from '../src/sketch.js';

const suzuka = JSON.parse(readFileSync(new URL('../data/suzuka.json', import.meta.url))), drawn = circuitFrom(shape(surprise(makeRng(3))), suzuka.car), c = makeCircuit(drawn), pace = safeSpeeds(c);
const teach = (l, choices) => { while (l.decisions < choices) { l.collect(); l.improve(); } return testLap(c, l.play(), pace); };

for (const [kind, choices] of [['ppo', 2e5], ['a2c', 6e5], ['reinforce', 8e5], ['dqn', 2.5e5], ['double', 2.5e5], ['dueling', 2.5e5], ['td3', 1.2e5]]) test(`${METHODS[kind].name} learns: it drives better after practice than before`, () => {
  const l = makeLearner(kind, c, 1), was = testLap(c, l.play(), pace).points, now = teach(l, choices); console.log(`    points a second ${was.toFixed(1)} to ${now.points.toFixed(1)}, ${now.offs.length} mistakes`); assert.ok(now.points > was + 8, `${was} to ${now.points}`);
});
test('the same seed gives the same driver, whatever the method', () => { for (const kind of ['dueling', 'td3', 'a2c']) { const go = seed => { const l = makeLearner(kind, c, seed); teach(l, 1.2e4); return Array.from(l.plain()); }; assert.deepEqual(go(4), go(4), kind); assert.notDeepEqual(go(4), go(5), kind); } });
test('a driver that picks from a list only ever picks from the list', () => { const l = makeLearner('dueling', c, 2), play = l.play(), o = new Float32Array(F1_OBS); for (let s = 0; s < c.length; s += 97) assert.ok(MOVES.includes(play(senseF1(c, newF1(s, 0, 40), o)))); assert.throws(() => playerOf('ppo', l.plain(), 48)); });
test('every setting on offer builds a learner that runs', () => { for (const kind of Object.keys(METHODS)) for (const [, , set] of [...TWEAKS, ...METHODS[kind].tweaks]) { const l = makeLearner(kind, c, 1, set); l.collect(3); assert.ok(l.decisions > 0); assert.equal(typeof l.play()(new Float32Array(F1_OBS))[0], 'number'); } });
test('the senses cover all 31 inputs once, except the three about the car’s health', () => { const all = SENSES.flatMap(k => k.at).sort((a, b) => a - b); assert.deepEqual(all, Array.from({ length: 28 }, (_, i) => i)); });
test('a blind driver learns and drives without that sense', () => {
  const blind = sensesOf(['ahead']), l = makeLearner('ppo', c, 1, { blind }), seen = []; l.collect(2); for (let i = 0; i < 128; i++) for (const j of blind) seen.push(l.obs[i * l.IN + j]); assert.ok(seen.every(v => v === 0));
  const o = new Float32Array(F1_OBS).fill(1); blinded(x => { for (const j of blind) assert.equal(x[j], 0); assert.equal(x[0], 1); return [0, 0]; }, blind)(o); assert.equal(o[blind[0]], 1, 'the original is left alone');
});
test('taking a sense away is measured against a normal lap', () => { const l = makeLearner('ppo', c, 1); teach(l, 3e5); const next = senseTest(c, l.play(), pace), rows = []; for (let k; (k = next());) rows.push(k); assert.equal(rows.length, SENSES.length + 1); assert.equal(rows[0].extra, 0); assert.ok(Math.max(...rows.slice(1).map(k => k.extra)) > 5, 'losing the most important sense hurts'); });
test('extra fines cost points, and with none switched on nothing changes', () => {
  const go = fines => { const l = new LiveLearner(c, 3, fines ? { fines } : {}); teach({ ...l, collect: () => l.collect(), improve: () => l.improve(), play: () => driver(l.brain(), 48), get decisions() { return l.decisions; } }, 1.7e4); return l; }; assert.deepEqual(Array.from(go(null).brain()), Array.from(go({ ...FINES }).brain()));
  const a = new LiveLearner(c, 3, {}), b = new LiveLearner(c, 3, { fines: { ...FINES, clock: 30 } }); a.collect(1); b.collect(1); const unit = 0.45 * (1 - a.s.gamma); for (let i = 0; i < 128; i++) assert.ok(Math.abs(a.rew[i] - b.rew[i] - 2 * unit) < 1e-5, 'thirty a second is two a choice');
});
test('prices can change in the middle of a run, and the fines show up in its charts', () => {
  let clock = 0; const got = [], t = makeTrainer(m => got.push(m), () => clock += 1); t.handle({ type: 'start', data: drawn, seed: 2, pace: 'flat', settings: { cars: 32 } }); while (t.learner.round < 3) t.turn(); const w = Array.from(t.learner.brain()); t.handle({ type: 'prices', crash: 22, fines: { ...FINES, hands: 4 } }); assert.deepEqual(Array.from(t.learner.brain()), w, 'it keeps what it knows');
  assert.equal(t.learner.s.crash, 22); while (t.learner.round < 8) t.turn(); const f = t.recorder.view().fines; assert.ok(Array.from(f.hands.mean).some(v => v < -0.1)); assert.ok(Array.from(f.edge.mean).every(v => Math.abs(v) < 1e-9)); assert.equal(t.pack().settings.fines.hands, 4);
});
test('a comparison stops on time and sends a driver that can be put on the road', () => {
  let clock = 0; const got = [], t = makeTrial(m => got.push(m), () => clock += 5); t.handle({ type: 'trial', data: drawn, kind: 'dueling', seed: 1, secs: 6 }); let n = 0; while (t.turn() >= 0 && n++ < 1e5); const last = got.at(-1); assert.equal(last.end, true); assert.ok(last.secs >= 6 && last.secs < 8); assert.ok(got.length > 5); assert.equal(got[0].decisions, 0); const a = playerOf(last.brain.kind, last.brain.w, last.brain.hidden)(new Float32Array(F1_OBS)); assert.ok(MOVES.includes(a));
});
test('what changed between two versions is told corner by corner', () => {
  const L = 1500, flat = v => ({ n: new Int8Array(100), v: new Uint8Array(100).fill(v) }), zones = [{ name: 'One', from: 150, to: 450 }, { name: 'Two', from: 900, to: 1200 }], a = { path: flat(30), offs: Float32Array.of(1000) }, b = { path: flat(30), offs: new Float32Array(0) }; for (let i = 10; i < 30; i++) b.path.v[i] = 40; const [one, two] = changes(a, b, zones, L);
  assert.ok(Math.abs(one.secs + 2.5) < 0.2, `${one.secs}`); assert.equal(Math.round(one.kmh), 36); assert.equal(two.secs, -5); assert.equal(changeText(two), 'went off there, now clean'); assert.equal(changeText(one), '36 km/h quicker at its slowest');
});
test('the list of best laps keeps one for each name, quickest first, and is safe to show', () => { let l = []; for (const [who, time] of [['PPO', 95], ['TD3', 99], ['PPO', 97], ['PPO', 93], ['<b>', 98], ['none', 0]]) l = addLap(l, { who, time, seed: 1, choices: 2e6 }); assert.deepEqual(l.map(k => k.time), [93, 98, 99]); assert.ok(!lapRows(l, 90).includes('<b>')); assert.match(lapRows(l, 90), /2\.0M choices/); });
