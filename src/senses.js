// The driver's 31 senses in groups, and what happens when one group goes missing.
import { F1_OBS } from './f1.js';
import { testLap } from './live.js';

const run = (a, n) => Array.from({ length: n }, (_, i) => a + i);
export const SENSES = [
  { id: 'ahead', name: 'The bends ahead', at: run(9, 11) }, { id: 'speed', name: 'Its own speed', at: [0] }, { id: 'edges', name: 'How far each edge is', at: [1, 2] }, { id: 'width', name: 'Road width ahead', at: run(20, 8) },
  { id: 'body', name: 'Its angle and grip', at: [3, 4] }, { id: 'hands', name: 'Its own last move', at: [5, 6] }, { id: 'road', name: 'Slope and DRS zones', at: [7, 8] },
];
export const sensesOf = ids => SENSES.filter(k => ids.includes(k.id)).flatMap(k => k.at);
/** A driver that always senses the same thing where the list says so: nothing (0), or whatever `fill` holds. */
export function blinded(forward, list, fill = null) { const o = new Float32Array(F1_OBS); return x => { o.set(x); for (const i of list) o[i] = fill ? fill[i] : 0; return forward(o); }; }
/**
 * Which senses does it lean on? One test lap for each group, with that group stuck at its average, against a normal lap.
 * Call the answer again and again: each call drives one lap and gives { id, name, took, mistakes, extra }, then null.
 */
export function senseTest(c, forward, pace) {
  const sum = new Float64Array(F1_OBS); let n = 0, base = null, i = -1, fill = null; const lap = f => { const q = testLap(c, f, pace); return { took: q.took, mistakes: q.offs.length, done: q.done }; };
  return () => {
    if (i < 0) { i = 0; base = lap(o => { for (let j = 0; j < F1_OBS; j++) sum[j] += o[j]; n++; return forward(o); }); fill = Float32Array.from(sum, v => v / n); return { id: 'all', name: 'Everything', ...base, extra: 0 }; }
    if (i >= SENSES.length) return null; const k = SENSES[i++], q = lap(blinded(forward, k.at, fill)); return { id: k.id, name: k.name, ...q, extra: q.took - base.took };
  };
}
