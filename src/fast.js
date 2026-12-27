// Quick matrix maths, so learning can run live in a browser. The inner loops are a tiny WebAssembly program, assembled byte by
// byte below, that handles four numbers at a time. Where a browser can't run it, plain JavaScript does the same sums, slower.
//
//   spread(X, W, Y, …)  Y += X W          inputs forward through a layer
//   gather(X, W, Y, …)  W += Xᵀ Y         which weights caused the error
//   back(X, W, Y, …)    X  = Y Wᵀ         the error, handed back one layer
//   squash(A, end)      A  = tanh A       (a fraction that stays within 0.0001 of tanh)
//   bend(D, H, end)     D *= 1 - H²       the slope of tanh
// X has one row per example; W has one row per input. Rows are a multiple of four numbers wide. Everything is measured in bytes.

function assemble() {
  const leb = n => { const o = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };
  const sleb = n => { const o = []; for (;;) { const b = n & 127; n >>= 7; if ((n === 0 && !(b & 64)) || (n === -1 && b & 64)) { o.push(b); return o; } o.push(b | 128); } };
  const I32 = 0x7f, V128 = 0x7b, get = i => [0x20, i], put = i => [0x21, i], num = n => [0x41, ...sleb(n)], ADD = 0x6a, simd = (op, ...more) => [0xfd, ...leb(op), ...more];
  const LOAD = simd(0, 2, 0), STORE = simd(11, 2, 0), splat = at => simd(9, 2, ...leb(at)), add = simd(228), sub = simd(229), mul = simd(230), div = simd(231), min = simd(232), max = simd(233), all = x => simd(12, ...new Uint8Array(new Float32Array([x, x, x, x]).buffer));
  const X = 0, W = 1, Y = 2, END = 3, XROW = 4, ROW = 5, WEND = 6, w = 7, j = 8, x = 9, sum = 14, K = [0, 1, 2, 3], plus = (a, b) => [...get(a), ...get(b), ADD];
  const until = (i, end) => [...get(i), ...get(end), 0x49, 0x0d, 0], loop = body => [0x03, 0x40, ...body, 0x0b], step = (i, by) => [...get(i), ...by, ADD, ...put(i)];
  const across = body => [...num(0), ...put(j), ...loop([...body, ...step(j, num(16)), ...until(j, ROW)])];
  const rows = (ahead, inner) => loop([...get(W), ...put(w), ...get(X), ...put(x), ...loop([...inner, ...step(x, num(4 * ahead)), ...K.slice(0, ahead).flatMap(() => step(w, get(ROW))), ...until(w, WEND)]), ...step(Y, get(ROW)), ...step(X, get(XROW)), ...until(X, END)]);
  const y = plus(Y, j), four = K.flatMap(k => [...get(x), ...splat(4 * k), ...put(10 + k)]), at = k => [...plus(w, j), ...K.slice(0, k).flatMap(() => [...get(ROW), ADD])];
  const spread = rows(4, [...four, ...across([...y, ...y, ...LOAD, ...K.flatMap(k => [...at(k), ...LOAD, ...get(10 + k), ...mul, ...add]), ...STORE])]);
  const gather = rows(4, [...four, ...across([...y, ...LOAD, ...put(sum), ...K.flatMap(k => [...at(k), ...at(k), ...LOAD, ...get(sum), ...get(10 + k), ...mul, ...add, ...STORE])])]);
  const back = rows(1, [...all(0), ...put(sum), ...across([...get(sum), ...y, ...LOAD, ...at(0), ...LOAD, ...mul, ...add, ...put(sum)]), ...get(x), ...K.flatMap(k => [...get(sum), ...simd(31, k), ...(k ? [0x92] : [])]), 0x38, 2, 0]);
  const poly = cs => cs.slice(1).reduce((o, c) => [...o, ...get(3), ...mul, ...all(c), ...add], all(cs[0]));
  const squash = loop([...get(0), ...get(0), ...LOAD, ...all(-4.97), ...max, ...all(4.97), ...min, ...put(2), ...get(2), ...get(2), ...mul, ...put(3), ...get(2), ...poly([1, 378, 17325, 135135]), ...mul, ...poly([28, 3150, 62370, 135135]), ...div, ...STORE, ...step(0, num(16)), ...until(0, 1)]);
  const bend = loop([...get(0), ...get(0), ...LOAD, ...all(1), ...get(1), ...LOAD, ...get(1), ...LOAD, ...mul, ...sub, ...mul, ...STORE, ...step(0, num(16)), ...step(1, num(16)), ...until(0, 2)]);
  const vec = l => [...leb(l.length), ...l.flat()], sec = (id, body) => [id, ...leb(body.length), ...body], type = n => [0x60, ...vec(Array(n).fill(I32)), 0], text = s => vec([...s].map(q => q.charCodeAt(0)));
  const fn = (locals, code) => { const b = [...vec(locals), ...code, 0x0b]; return [...leb(b.length), ...b]; }, big = [[3, I32], [5, V128]];
  return new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...sec(1, vec([type(7), type(2), type(3)])), ...sec(2, vec([[...text('m'), ...text('m'), 2, 0, 1]])), ...sec(3, vec([[0], [0], [0], [1], [2]])),
    ...sec(7, vec(['spread', 'gather', 'back', 'squash', 'bend'].map((n, i) => [...text(n), 0, i]))), ...sec(10, vec([fn(big, spread), fn(big, gather), fn(big, back), fn([[2, V128]], squash), fn([], bend)]))]);
}

/** The same five sums in plain JavaScript. */
export function plainSums(memory) {
  const f = new Float32Array(memory.buffer), each = (X, W, Y, END, XROW, ROW, WEND, inner) => { const c = ROW >> 2; for (let a = X >> 2, y = Y >> 2; a < END >> 2; a += XROW >> 2, y += c) for (let w = W >> 2, x = a; w < WEND >> 2; w += c, x++) inner(x, w, y, c); };
  return {
    spread: (...a) => each(...a, (x, w, y, c) => { const v = f[x]; if (v) for (let j = 0; j < c; j++) f[y + j] += v * f[w + j]; }), gather: (...a) => each(...a, (x, w, y, c) => { const v = f[x]; if (v) for (let j = 0; j < c; j++) f[w + j] += v * f[y + j]; }),
    back: (...a) => each(...a, (x, w, y, c) => { let s = 0; for (let j = 0; j < c; j++) s += f[y + j] * f[w + j]; f[x] = s; }),
    squash: (a, end) => { for (let i = a >> 2; i < end >> 2; i++) f[i] = Math.tanh(f[i]); }, bend: (d, h, end) => { for (let i = d >> 2, k = h >> 2; i < end >> 2; i++, k++) f[i] *= 1 - f[k] * f[k]; },
  };
}

const PAGE = 65536;
/** Room for numbers, and the sums that work on them. */
export function makeSums(floats, plain = false) {
  const memory = new WebAssembly.Memory({ initial: Math.ceil(floats * 4 / PAGE) + 1 }); let used = 16, sums = null;
  if (!plain) try { sums = new WebAssembly.Instance(new WebAssembly.Module(assemble()), { m: { m: memory } }).exports; } catch (e) { /* no SIMD here */ }
  return { ...(sums || plainSums(memory)), quick: !!sums, take(n) { const a = new Float32Array(memory.buffer, used * 4, n); used += Math.ceil(n / 4) * 4; return a; } };
}

const pad = n => Math.ceil(n / 4) * 4;
/** A network with two hidden layers that works on up to `most` examples at once. The last input must always be 1. */
export class BatchNet {
  static room(ins, hid, outs, most) { const h = pad(hid + 1), o = pad(outs); return 2 * (pad(ins) * h + h * h + h * o) + most * (4 * h + 2 * o) + 64; }
  constructor(q, ins, hid, outs, most) {
    this.q = q; this.ins = pad(ins); this.hid = hid; this.h = pad(hid + 1); this.outs = outs; this.o = pad(outs); const { h, o } = this; this.sizes = [this.ins * h, h * h, h * o]; this.count = this.sizes[0] + this.sizes[1] + this.sizes[2];
    this.p = q.take(this.count); this.g = q.take(this.count); this.h1 = q.take(most * h); this.h2 = q.take(most * h); this.d1 = q.take(most * h); this.d2 = q.take(most * h); this.out = q.take(most * o); this.dOut = q.take(most * o); this.rawIns = ins;
  }
  layer(k) { const a = k > 0 ? this.sizes[0] : 0, b = k > 1 ? this.sizes[1] : 0; return a + b; }
  init(rng, last) { this.p.fill(0); const from = [this.rawIns - 1, this.hid, this.hid], to = [this.hid, this.hid, this.outs], wide = [this.h, this.h, this.o]; for (let l = 0; l < 3; l++) for (let o = 0; o < to[l]; o++) for (let i = 0; i < from[l]; i++) this.p[this.layer(l) + i * wide[l] + o] = rng.normal() * (l < 2 ? 1.4 : last) / Math.sqrt(from[l]); }
  run(kind, x, l, y, n, arr) { const wide = l < 2 ? this.h : this.o, inW = l ? this.h : this.ins, w = arr.byteOffset + 4 * this.layer(l); this.q[kind](x, w, y, x + n * inW * 4, inW * 4, wide * 4, w + 4 * this.sizes[l]); }
  /** x: rows of inputs, somewhere in the same memory. Answers land in this.out, `o` apart. */
  forward(x, n) { const { q, h, o, hid, h1, h2, out, p } = this; h1.fill(0, 0, n * h); h2.fill(0, 0, n * h); out.fill(0, 0, n * o); this.x = x.byteOffset; this.run('spread', this.x, 0, h1.byteOffset, n, p); q.squash(h1.byteOffset, h1.byteOffset + n * h * 4); for (let i = 0; i < n; i++) h1[i * h + hid] = 1; this.run('spread', h1.byteOffset, 1, h2.byteOffset, n, p); q.squash(h2.byteOffset, h2.byteOffset + n * h * 4); for (let i = 0; i < n; i++) h2[i * h + hid] = 1; this.run('spread', h2.byteOffset, 2, out.byteOffset, n, p); return out; }
  /** Fills g with the slope of the loss, given its slope for each answer of the last forward() in this.dOut. */
  backward(n) { const { q, h, h1, h2, d1, d2, dOut, g, p } = this; g.fill(0); this.run('gather', h2.byteOffset, 2, dOut.byteOffset, n, g); this.run('back', d2.byteOffset, 2, dOut.byteOffset, n, p); q.bend(d2.byteOffset, h2.byteOffset, d2.byteOffset + n * h * 4); this.run('gather', h1.byteOffset, 1, d2.byteOffset, n, g); this.run('back', d1.byteOffset, 1, d2.byteOffset, n, p); q.bend(d1.byteOffset, h1.byteOffset, d1.byteOffset + n * h * 4); this.run('gather', this.x, 0, d1.byteOffset, n, g); }
  /** The weights in the order Net in ppo.js keeps them: for each neuron, its inputs, then its bias. */
  flat() { const out = [], from = [this.rawIns - 1, this.hid, this.hid], to = [this.hid, this.hid, this.outs], wide = [this.h, this.h, this.o]; for (let l = 0; l < 3; l++) for (let o = 0; o < to[l]; o++) for (let i = 0; i <= from[l]; i++) out.push(this.p[this.layer(l) + i * wide[l] + o]); return Float32Array.from(out); }
}
