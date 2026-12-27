// The official time: run saved brains through the same JavaScript simulator the page uses.
// node tools/referee.mjs <file.f32> [...]
import { readFileSync } from 'node:fs';
import { makeCircuit, flyingLap, F1_OBS } from '../src/f1.js';
import { Net } from '../src/ppo.js';
export const data = JSON.parse(readFileSync(new URL('../data/' + (process.env.TRACK || 'suzuka') + '.json', import.meta.url)));
export const circuit = makeCircuit(data), SIZES = [F1_OBS, 64, 64, 2];
export function brain(file) { const b = readFileSync(file), net = new Net(SIZES); net.p.set(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + net.p.length * 4))); return net; }
if ((process.argv[1] || '').endsWith('referee.mjs')) for (const f of process.argv.slice(2)) {
  const net = brain(f), r = flyingLap(circuit, x => net.forward(x));
  console.log(f.split('/').slice(-2).join('/'), r.time ? r.time.toFixed(3) + ' s' : `no lap, stopped after ${r.dist.toFixed(0)} m`);
}
