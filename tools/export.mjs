// node tools/export.mjs <slug> <out.txt> [grip]   grip 1.15 makes the easier car a driver starts in
// Flattens the circuit for the C trainer, plus a safe speed at each point used only to pick starting speeds.
import { readFileSync, writeFileSync } from 'node:fs';
import { makeCircuit, G } from '../src/f1.js';
const [slug, file, easy = 1] = process.argv.slice(2); if (!slug || !file) throw new Error('usage: export.mjs <slug> <out.txt>');
const d = JSON.parse(readFileSync(new URL(`../data/${slug}.json`, import.meta.url))), c = makeCircuit(d), q = { ...c.car, mu: c.car.mu * easy, muX: c.car.muX * easy };
const v = c.k.map(k => { const left = Math.abs(k) - q.mu * q.cL; return left > 1e-6 ? Math.min(85, Math.sqrt(q.mu * G / left)) : 85; });
for (let j = 2 * c.n; j > 0; j--) { const i = j % c.n, p = (i + c.n - 1) % c.n; v[p] = Math.min(v[p], Math.sqrt(v[i] ** 2 + 2 * 25 * c.ds)); }
for (let j = 0; j < 2 * c.n; j++) { const i = j % c.n, p = (i + 1) % c.n; v[p] = Math.min(v[p], Math.sqrt(v[i] ** 2 + 2 * 8 * c.ds)); }
const out = [c.n, c.ds, c.length, q.mu, q.muX, q.cL, q.cD, q.P, q.drs]; for (let i = 0; i < c.n; i++) out.push(c.k[i], c.up[i], c.left[i], c.right[i], c.drs[i], v[i]);
writeFileSync(file, out.join('\n') + '\n');
console.log(`${d.name}: ${d.length.toFixed(0)} m, real lap ${d.laps[0].time} s`);
