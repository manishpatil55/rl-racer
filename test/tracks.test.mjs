// Every circuit in the shipped game: its road, real laps, history, and what changes once you have taught a driver there.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { openTrack } from '../src/tracks.js'; import { clockText, signed } from '../src/words.js'; import { placeIn } from '../src/board.js'; import { makeTrainer } from '../src/learn.js';
const J = f => JSON.parse(readFileSync(new URL('../data/' + f, import.meta.url))), SLUGS = ['suzuka', 'monza', 'spa', 'silverstone', 'interlagos'];
test('times read as a lap time', () => { assert.equal(clockText(86.983), '1:26.983'); assert.equal(clockText(120), '2:00.000'); assert.equal(signed(0.0931), '+0.093'); assert.equal(signed(-1.2), '-1.200'); });
test('a place on the board counts only quicker drivers', () => { const o = [['A', 80], ['B', 81], ['C', 82]]; assert.equal(placeIn(o, 79), 1); assert.equal(placeIn(o, 80.5), 2); assert.equal(placeIn(o, 90), 4); });
for (const slug of SLUGS) test(`${slug}: opens with nobody trained, the real laps to chase and its history`, () => {
  const data = J(slug + '.json'), t = openTrack(slug, data, null); assert.equal(t.brain, null); assert.equal(t.ai.time, 0); assert.deepEqual(t.rivals, []); assert.ok(data.ideal < t.holder.time, 'the perfect lap beats the real one');
  assert.ok(t.corners.length > 6 && t.brakes.length > 2); const half = t.real.timeAt(data.length / 2); assert.ok(half > t.holder.time * 0.35 && half < t.holder.time * 0.65, `half way at ${half} s`);
  for (const y of [2025, 2024, 2023]) { const q = data.history[y].quali; assert.ok(q.length > 15, y); for (let i = 1; i < 9; i++) assert.ok(q[i][1] >= q[i - 1][1], `${y} order`); } assert.equal(data.history[2025].quali[0][1], t.holder.time);
});
test('a driver taught here laps on its own, repeats its time, and lines up with its younger selves', () => {
  const data = J('interlagos.json'), t = makeTrainer(() => {}); t.handle({ type: 'start', data, seed: 4, pace: 'flat' }); while (t.learner.round < 250 && !(t.state.best && t.state.ages.filter(a => a.time).length > 1)) t.turn(); assert.ok(t.state.best, 'no clean lap in 250 rounds');
  const k = openTrack('interlagos', data, { state: { best: t.state.best, ages: t.state.ages } }); assert.ok(!k.ai.failed); assert.ok(Math.abs(k.ai.time - t.state.best.time) < 1e-6); assert.ok(k.ai.time > data.ideal, `${k.ai.time} is under the perfect lap ${data.ideal}`);
  assert.equal(k.rivals[0].time, t.state.best.time); for (let i = 1; i < k.rivals.length; i++) assert.ok(k.rivals[i].time > k.rivals[0].time);
});
