// Building blocks for scenery. Everything that never moves is poured into one batch that shares one material and one picture,
// then cut into tiles, so a tile costs a single draw and the camera can skip the ones it cannot see.

export const lin = h => new THREE.Color(h).convertSRGBToLinear();
export function picture(w, h, draw, repeat) { const k = document.createElement('canvas'); k.width = w; k.height = h; draw(k.getContext('2d'), w, h); const t = new THREE.CanvasTexture(k); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (repeat) t.repeat.set(...repeat); return t; }

/** One sheet that holds every sign, the crowd and a plain white patch. room(w, h, draw) returns where the drawing sits: [u, v, wide, high]. */
export class Sheet {
  constructor(W = 2048, H = 1024) { this.k = document.createElement('canvas'); this.k.width = W; this.k.height = H; this.g = this.k.getContext('2d'); this.g.fillStyle = '#fff'; this.g.fillRect(0, 0, W, H); this.x = 0; this.y = 0; this.row = 0; this.white = this.room(24, 24, () => {}); }
  room(w, h, draw, pad = 4) { const { k, g } = this; if (this.x + w + 2 * pad > k.width) { this.x = 0; this.y += this.row; this.row = 0; } const x = this.x + pad, y = this.y + pad; if (y + h + pad > k.height) throw new Error('the trim sheet is full'); g.save(); g.beginPath(); g.rect(x - pad, y - pad, w + 2 * pad, h + 2 * pad); g.clip(); g.translate(x, y); draw(g, w, h); g.restore(); this.x += w + 2 * pad; this.row = Math.max(this.row, h + 2 * pad); return [x / k.width, 1 - (y + h) / k.height, w / k.width, h / k.height]; }
  texture() { const t = new THREE.CanvasTexture(this.k); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; return t; }
}

/** Triangles with their own colour, roughness, metal, glow and place on the sheet. glow: 0 none, 1 window, 2 crowd, 3 lamp. */
export class Batch {
  constructor(white) { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.mat = []; this.idx = []; this.white = white; }
  brush(colour, rough = 0.85, metal = 0, { glow = 0, cell = this.white, sky = 1 } = {}) { const c = lin(colour), skin = { c: [Math.sqrt(c.r), Math.sqrt(c.g), Math.sqrt(c.b), glow / 3], m: [rough, metal, sky, 0], cell }; return { quad: (...a) => { this.skin = skin; this.quad(...a); }, box: (...a) => { this.skin = skin; this.box(...a); }, shape: (...a) => { this.skin = skin; this.shape(...a); } }; }
  point(p, n, u, v) { const { c, m, cell } = this.skin; this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(cell[0] + u * cell[2], cell[1] + v * cell[3]); this.col.push(...c); this.mat.push(...m); }
  quad(a, b, c, d) { const k = this.pos.length / 3, e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n) || 1; n[0] /= l; n[1] /= l; n[2] /= l; this.point(a, n, 0, 0); this.point(b, n, 1, 0); this.point(c, n, 1, 1); this.point(d, n, 0, 1); this.idx.push(k, k + 1, k + 2, k, k + 2, k + 3); }
  /** Box centred at p, turned by dir about the vertical. l along dir, h up, w across. */
  box(p, dir, l, h, w, tilt = 0) { const cs = Math.cos(dir), sn = Math.sin(dir), P = (x, y, z) => { const Y = y * Math.cos(tilt) - z * Math.sin(tilt), Z = y * Math.sin(tilt) + z * Math.cos(tilt); return [p[0] + x * cs + Z * sn, p[1] + Y, p[2] - x * sn + Z * cs]; }, a = l / 2, b = h / 2, c = w / 2;
    this.quad(P(-a, -b, c), P(a, -b, c), P(a, b, c), P(-a, b, c)); this.quad(P(a, -b, -c), P(-a, -b, -c), P(-a, b, -c), P(a, b, -c)); this.quad(P(a, -b, c), P(a, -b, -c), P(a, b, -c), P(a, b, c)); this.quad(P(-a, -b, -c), P(-a, -b, c), P(-a, b, c), P(-a, b, -c)); this.quad(P(-a, b, c), P(a, b, c), P(a, b, -c), P(-a, b, -c)); this.quad(P(-a, -b, -c), P(a, -b, -c), P(a, -b, c), P(-a, -b, c)); }
  /** Any three.js shape, moved by a matrix if one is given. */
  shape(g, m = null) { const k = this.pos.length / 3, p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3(), o = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); o.fromBufferAttribute(n, i); if (m) { v.applyMatrix4(m); o.transformDirection(m); } this.point([v.x, v.y, v.z], [o.x, o.y, o.z], 0.5, 0.5); } if (g.index) for (const i of g.index.array) this.idx.push(k + i); else for (let i = 0; i < p.count; i++) this.idx.push(k + i); }
  /** Cut into tiles about size metres across, with every number stored in one or two bytes instead of four. */
  tiles(size) { return cut(this.idx, this.pos, size).map(({ from, index, box }) => { const n = from.length, mid = box.getCenter(new THREE.Vector3()), reach = Math.max(0.01, ...box.getSize(new THREE.Vector3()).toArray().map(v => v / 2)), P = new Int16Array(n * 4), N = new Int8Array(n * 4), T = new Uint16Array(n * 2), C = new Uint8Array(n * 4), M = new Uint8Array(n * 4), q = [mid.x, mid.y, mid.z];
    from.forEach((i, k) => { for (let j = 0; j < 3; j++) { P[k * 4 + j] = Math.round((this.pos[i * 3 + j] - q[j]) / reach * 32767); N[k * 4 + j] = Math.round(this.nor[i * 3 + j] * 127); } for (let j = 0; j < 2; j++) T[k * 2 + j] = Math.round(Math.max(0, Math.min(1, this.uv[i * 2 + j])) * 65535); for (let j = 0; j < 4; j++) { C[k * 4 + j] = Math.round(Math.min(1, this.col[i * 4 + j]) * 255); M[k * 4 + j] = Math.round(Math.min(1, this.mat[i * 4 + j]) * 255); } });
    const g = new THREE.BufferGeometry(), put = (name, a, w) => g.setAttribute(name, new THREE.BufferAttribute(a, w, true)); put('position', P, 4); put('normal', N, 4); put('uv', T, 2); put('aCol', C, 4); put('aMat', M, 4); g.setIndex(new THREE.BufferAttribute(index, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), box.getSize(new THREE.Vector3()).length() / 2 / reach); return { geometry: g, at: mid, scale: reach }; }); }
}
/** Sort triangles into square tiles. Gives, for each tile, which corners it needs, its own index list and its box. */
function cut(idx, pos, size) {
  const bins = new Map(); for (let t = 0; t < idx.length; t += 3) { const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3], key = Math.floor((pos[a] + pos[b] + pos[c]) / 3 / size) * 4096 + Math.floor((pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3 / size); let q = bins.get(key); if (!q) bins.set(key, q = []); q.push(idx[t], idx[t + 1], idx[t + 2]); }
  return [...bins.values()].map(list => { const to = new Map(), from = [], box = new THREE.Box3(), v = new THREE.Vector3(), out = list.map(i => { let k = to.get(i); if (k === undefined) { to.set(i, k = from.length); from.push(i); box.expandByPoint(v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])); } return k; }); return { from, index: from.length < 65536 ? new Uint16Array(out) : new Uint32Array(out), box }; });
}
/** The same for ground, which keeps full accuracy: paint lies 12 mm above the road and must not sink into it. */
export function pieces(g, material, size) {
  const names = Object.keys(g.attributes), src = names.map(n => g.attributes[n]); return cut(g.index.array, g.attributes.position.array, size).map(({ from, index, box }) => { const o = new THREE.BufferGeometry(); names.forEach((name, j) => { const w = src[j].itemSize, a = new Float32Array(from.length * w); from.forEach((i, k) => { for (let q = 0; q < w; q++) a[k * w + q] = src[j].array[i * w + q]; }); o.setAttribute(name, new THREE.BufferAttribute(a, w)); }); o.setIndex(new THREE.BufferAttribute(index, 1)); o.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); const m = new THREE.Mesh(o, material); m.receiveShadow = true; m.matrixAutoUpdate = false; return m; });
}
