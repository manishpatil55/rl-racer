import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { predict, advise, places } from '../src/strategy.js';
const races = JSON.parse(readFileSync(new URL('../data/races.json', import.meta.url)));
/** The same race as a live feed would know it when the leader finishes `lap`: everything later is wiped or made up. */
function live(race, lap) {
  const r = structuredClone(race), now = Math.min(...r.drivers.flatMap(d => d.L.filter(l => l[0] === lap).map(l => l[2]))) + 0.01;
  for (const d of r.drivers) { d.place = 1 + (d.n * 7) % 20; d.L = d.L.filter(l => l[1] <= now).map(l => l[2] > now ? [l[0], l[1], now + 500, l[3], l[4], 0, 0] : l); }
  r.slow = r.slow.filter(z => z[0] <= now).map(z => z[1] > now ? [z[0], now + 999, z[2]] : z); return r;
}
test('the forecast never sees ahead: hiding the future changes nothing', () => {
  for (const race of races) for (const lap of [6, 14, 23, 34, race.laps - 3]) { const a = predict(race, lap, 200), b = predict(live(race, lap), lap, 200), f = t => t.table.map(q => [q.code, q.win, q.podium, q.lo, q.hi, q.soon]);
    assert.deepEqual(f(b), f(a), `${race.year} lap ${lap}`); const code = a.table[2].code; assert.equal(JSON.stringify(advise(b.snap, code, 60)), JSON.stringify(advise(a.snap, code, 60)), `${race.year} lap ${lap} advice`); }
});
test('chances add up, and the last lap is nearly certain', () => {
  for (const race of races) { for (const lap of [8, 30]) { const { table } = predict(race, lap, 300), s = k => table.reduce((t, q) => t + q[k], 0); assert.ok(Math.abs(s('win') - 1) < 1e-6); assert.ok(Math.abs(s('podium') - 3) < 1e-6); }
    const end = predict(race, race.laps - 1, 300), win = end.table.find(q => race.key === 9574 ? q.code === 'RUS' : q.k.d.place === 1); // Spa 2024: Russell won on the road and was disqualified afterwards
    assert.ok(win.win > 0.9, `${race.track} ${race.year}: ${win.win}`); assert.ok(places(race, end.table, end.snap).model < 2); }
});
