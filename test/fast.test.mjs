import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSums, BatchNet } from '../src/fast.js';
import { Net } from '../src/ppo.js';
import { makeRng } from '../src/core.js';

const near = (a, b, by, what) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < by, `${what} ${i}: ${v} against ${b[i]}`));
function setup(plain, n = 9) { const q = makeSums(BatchNet.room(32, 64, 2, 16), plain), net = new BatchNet(q, 32, 64, 2, 16), rng = makeRng(4), x = q.take(n * 32); net.init(rng, 1); for (let i = 0; i < x.length; i++) x[i] = i % 32 === 31 ? 1 : rng.normal(); return { q, net, x, n }; }

test('the quick sums really run as WebAssembly here', () => assert.ok(setup(false).q.quick));
for (const plain of [false, true]) test(`answers and slopes match the plain network, ${plain ? 'in JavaScript' : 'in WebAssembly'}`, () => {
  const { net, x, n } = setup(plain), slow = new Net([31, 64, 64, 2]); slow.p.set(net.flat()); const out = net.forward(x, n);
  for (let i = 0; i < n; i++) near(Array.from(slow.forward(x.subarray(i * 32, i * 32 + 31))), [out[i * 4], out[i * 4 + 1]], 2e-3, 'answer');
  net.dOut.fill(0); for (let i = 0; i < n; i++) { const o = slow.forward(x.subarray(i * 32, i * 32 + 31)); net.dOut[i * 4] = o[0]; net.dOut[i * 4 + 1] = o[1] - 1; slow.backward([o[0], o[1] - 1]); }
  net.backward(n); const g = net.g.slice(), p = net.p.slice(); net.p.set(g); const flat = net.flat(); net.p.set(p); near(Array.from(slow.g), flat, 0.02, 'slope');
});
