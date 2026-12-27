// Every circuit in the shipped game: its road, real laps, history, trained driver and place on the comparison board.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { openTrack, clockText, signed } from '../src/tracks.js'; import { placeIn } from '../src/board.js';
const J = f => JSON.parse(readFileSync(new URL('../data/' + f, import.meta.url))), brains = J('brains.json'), SLUGS = ['suzuka', 'monza', 'spa', 'silverstone', 'interlagos'];
test('times read as a lap time', () => { assert.equal(clockText(86.983), '1:26.983'); assert.equal(clockText(120), '2:00.000'); assert.equal(signed(0.0931), '+0.093'); assert.equal(signed(-1.2), '-1.200'); });
test('a place on the board counts only quicker drivers', () => { const o = [['A', 80], ['B', 81], ['C', 82]]; assert.equal(placeIn(o, 79), 1); assert.equal(placeIn(o, 80.5), 2); assert.equal(placeIn(o, 90), 4); });
test('all five circuits ship with a qualifying and a race driver', () => { for (const t of SLUGS) { assert.ok(brains[t], t); assert.ok(brains[t].q.w && brains[t].r && brains[t].r.w, t + ' race'); assert.equal(brains[t].ages.length, 4, t); } });
for (const slug of SLUGS) test(`${slug}: the AI's lap is driven live, on the road, and no quicker than its car allows`, () => {
  const data = J(slug + '.json'), t = openTrack(slug, data, brains[slug]); assert.ok(!t.ai.failed, `stopped at ${t.ai.dist}`); assert.ok(Math.abs(t.ai.time - brains[slug].lap) < 0.0005); assert.ok(t.ai.time >= data.ideal, `${t.ai.time} is under the perfect lap ${data.ideal}`);
  assert.ok(t.ai.time < t.holder.time * 1.02); const half = data.length / 2, d = Math.abs(t.ai.replay.timeAt(half) - t.real.timeAt(half)); assert.ok(d < 2.5, `half way they are ${d} s apart`); assert.ok(t.corners.length > 6 && t.brakes.length > 2);
  for (const y of [2025, 2024, 2023]) { const q = data.history[y].quali; assert.ok(q.length > 15, y); for (let i = 1; i < 9; i++) assert.ok(q[i][1] >= q[i - 1][1], `${y} order`); } assert.equal(data.history[2025].quali[0][1], t.holder.time);
});
