// Writes the line a trained driver takes, as metres left of centre at each track point. A starting point for circuit.mjs.
// TRACK=<slug> node tools/line.mjs <brain.f32> <out.json>
import { writeFileSync } from 'node:fs'; import { brain, circuit as c } from './referee.mjs'; import { flyingLap } from '../src/f1.js';
const net = brain(process.argv[2]), r = flyingLap(c, x => net.forward(x), true); if (!r.time) throw new Error('no lap'); const rows = r.rows, out = []; let j = 1;
for (let i = 0; i < c.n; i++) { const s = c.length + i * c.ds; while (rows[j][1] < s) j++; const a = rows[j - 1], b = rows[j], u = (s - a[1]) / (b[1] - a[1]); out.push(+(a[2] + (b[2] - a[2]) * u).toFixed(3)); }
writeFileSync(process.argv[3], JSON.stringify(out)); console.log(c.data?.name || '', r.time.toFixed(3));
