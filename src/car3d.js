// A 2025-shaped single-seater, built from code: about 5.4 m long, 3.6 m between the axles, no real team's livery.
import { spotAt } from './world.js';
import { TYRES } from './life.js';
import { baked } from './bake.js';

export const YELLOW = 0xffb300, BLUE = 0x1656c8, RED = 0xc4141c;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Gathers triangles for one material. */
class Skin {
  /** fine 1 is the car you sit next to, 0.35 the one half a kilometre away. */
  constructor(fine = 1) { this.pos = []; this.idx = []; this.fine = fine; }
  few(n, least) { return Math.max(least, Math.round(n * this.fine)); }
  /** A hull over cross-sections [x, bottom, top, halfWidth, squareness, lean], rounded between them. z shifts it sideways. */
  hull(rows, z = 0, R = 26) {
    R = this.few(R, 7); const J = this.few(5, 1), smooth = [], n = rows.length, at = (i, k) => rows[Math.max(0, Math.min(n - 1, i))][k] ?? (k === 4 ? 0.62 : 0);
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < J; j++) { const t = j / J; smooth.push([0, 1, 2, 3, 4, 5].map(k => { const a = at(i - 1, k), b = at(i, k), c = at(i + 1, k), d = at(i + 2, k); return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); })); } smooth.push([0, 1, 2, 3, 4, 5].map(k => at(n - 1, k)));
    const base = this.pos.length / 3; for (const [x, lo, hi, w, q, lean] of smooth) for (let i = 0; i < R; i++) { const a = i / R * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a), f = v => Math.sign(v) * Math.abs(v) ** q; const y = (lo + hi) / 2 + f(sn) * (hi - lo) / 2; this.pos.push(x, y, z + f(cs) * Math.max(0.004, w) + lean * (y - lo)); }
    for (let r = 0; r + 1 < smooth.length; r++) for (let i = 0; i < R; i++) { const a = base + r * R + i, b = base + r * R + (i + 1) % R; this.idx.push(a, b, a + R, b, b + R, a + R); }
    for (const [r, flip] of [[0, 0], [smooth.length - 1, 1]]) for (let i = 1; i + 1 < R; i++) this.idx.push(base + r * R, base + r * R + (flip ? i : i + 1), base + r * R + (flip ? i + 1 : i)); return this;
  }
  /** A wing: f(u, v) for u across -1..1, v along the chord 0..1 gives [x, y, z]; thin, both sides. */
  sheet(f, nu = 12, nv = 5, thick = 0.012) { nu = this.few(nu, 4); nv = this.few(nv, 1); for (const o of [thick / 2, -thick / 2]) { const b = this.pos.length / 3; for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const p = f(i / nu * 2 - 1, j / nv); this.pos.push(p[0], p[1] + o, p[2]); } for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = b + i * (nv + 1) + j, c = a + nv + 1; o > 0 ? this.idx.push(a, a + 1, c, a + 1, c + 1, c) : this.idx.push(a, c, a + 1, a + 1, c, c + 1); } } return this; }
  /** A flat plate from outline points [x, y] at sideways position z(x, y). */
  plate(points, z, thick = 0.015) { for (const o of [thick / 2, -thick / 2]) { const b = this.pos.length / 3; for (const [x, y] of points) this.pos.push(x, y, (typeof z === 'function' ? z(x, y) : z) + o); for (let i = 1; i + 1 < points.length; i++) o > 0 ? this.idx.push(b, b + i, b + i + 1) : this.idx.push(b, b + i + 1, b + i); } return this; }
  tube(a, b, r = 0.014, wide = 1) { const d = b.clone().sub(a), l = d.length(), u = d.normalize(), p = Math.abs(u.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0), s = p.cross(u).normalize(), t = u.clone().cross(s), k = this.pos.length / 3, R = this.few(7, 3); for (const e of [0, l]) for (let i = 0; i < R; i++) { const q = i / R * 6.2832, c = a.clone().addScaledVector(u, e).addScaledVector(s, Math.cos(q) * r * wide).addScaledVector(t, Math.sin(q) * r); this.pos.push(c.x, c.y, c.z); } for (let i = 0; i < R; i++) { const x = k + i, y = k + (i + 1) % R; this.idx.push(x, y, x + R, y, y + R, x + R); } return this; }
  path(points, r) { const c = new THREE.CatmullRomCurve3(points), g = new THREE.TubeGeometry(c, this.few(40, 12), r, this.few(9, 4), false), k = this.pos.length / 3; this.pos.push(...g.attributes.position.array); for (const i of g.index.array) this.idx.push(k + i); return this; }
  geometry() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setIndex(this.idx); g.computeVertexNormals(); return g; }
}

/** What each part is made of: roughness, metal, clear coat, how much sky it mirrors. The first and third take the car's own colours. */
const PARTS = { paint: [0.42, 0, 0.7, 0.6], carbon: [0.42, 0, 0.5, 0.9], trim: [0.4, 0, 1, 1], rubber: [0.9, 0, 0, 0.12], hazeIn: [0.45, 0.5, 0, 0.8], hazeOut: [0.6, 0.35, 0, 0.6], alloy: [0.35, 0.7, 0, 1], ring: [0.8, 0, 0, 0], hole: [1, 0, 0, 0] }, KEYS = Object.keys(PARTS);
/** Join shapes into one mesh. Corners remember which part they belong to, and are stored in 16 bits. list: [part, geometry, matrix?] */
function weld(list) {
  const P = [], N = [], K = [], I = [], v = new THREE.Vector3(), n = new THREE.Vector3(); for (const [part, g, m] of list) { const at = P.length / 3, p = g.attributes.position, q = g.attributes.normal; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); n.fromBufferAttribute(q, i); if (m) { v.applyMatrix4(m); n.transformDirection(m); } P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z); K.push(KEYS.indexOf(typeof part === 'function' ? part(p.getX(i), p.getY(i)) : part)); } if (g.index) for (const i of g.index.array) I.push(at + i); else for (let i = 0; i < p.count; i++) I.push(at + i); }
  const count = K.length, a = new Int16Array(count * 4), b = new Int8Array(count * 4), k = new Uint8Array(count * 4); for (let i = 0; i < count; i++) { for (let j = 0; j < 3; j++) { a[i * 4 + j] = Math.round(P[i * 3 + j] / 4 * 32767); b[i * 4 + j] = Math.round(N[i * 3 + j] * 127); } k[i * 4] = K[i]; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 4, true)); g.setAttribute('normal', new THREE.BufferAttribute(b, 4, true)); g.setAttribute('aPart', new THREE.BufferAttribute(k, 4)); g.setIndex(new THREE.BufferAttribute(count < 65536 ? new Uint16Array(I) : new Uint32Array(I), 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.95); return g;
}

const made = {};
/** The car's shapes at one level of detail, built once and shared by every car. */
function shapes(fine) {
  if (made[fine]) return made[fine]; const paint = new Skin(fine), carbon = new Skin(fine), trim = new Skin(fine), flap = new Skin(fine), few = (n, least) => paint.few(n, least);
  // Nose, cockpit sides and engine cover.
  paint.hull([[2.86, 0.17, 0.24, 0.07, 0.7], [2.6, 0.17, 0.32, 0.12, 0.66], [2.1, 0.2, 0.43, 0.155, 0.6], [1.5, 0.22, 0.55, 0.2, 0.55], [0.95, 0.2, 0.63, 0.27, 0.52], [0.62, 0.17, 0.655, 0.33, 0.5], [0.2, 0.14, 0.6, 0.36, 0.5], [-0.35, 0.12, 0.62, 0.36, 0.5], [-0.9, 0.12, 0.66, 0.31, 0.58], [-1.5, 0.14, 0.58, 0.2, 0.66], [-2.05, 0.2, 0.46, 0.11, 0.7], [-2.35, 0.26, 0.42, 0.07, 0.7]]);
  paint.hull([[-0.36, 0.66, 0.97, 0.13, 0.75], [-0.5, 0.55, 0.99, 0.16, 0.72], [-0.95, 0.45, 0.93, 0.15, 0.72], [-1.5, 0.35, 0.78, 0.09, 0.75], [-2.1, 0.32, 0.6, 0.035, 0.8]]);
  paint.plate([[-0.9, 0.9], [-1.4, 0.93], [-2.12, 0.86], [-2.22, 0.55], [-1.5, 0.7]], 0, 0.02);
  // Sidepods, cut away underneath and sloping down to the tail.
  for (const k of [1, -1]) paint.hull([[0.62, 0.40, 0.60, 0.10, 0.5], [0.52, 0.36, 0.625, 0.20, 0.48], [0.1, 0.3, 0.62, 0.26, 0.5], [-0.5, 0.24, 0.57, 0.27, 0.55], [-1.1, 0.18, 0.44, 0.23, 0.6], [-1.7, 0.13, 0.28, 0.13, 0.7], [-2.0, 0.12, 0.2, 0.05, 0.8]], k * 0.52);
  for (const k of [1, -1]) carbon.hull([[0.655, 0.43, 0.585, 0.115, 0.45], [0.56, 0.42, 0.59, 0.13, 0.45]], k * 0.52, 18);
  carbon.hull([[-0.33, 0.74, 0.945, 0.085, 0.7], [-0.4, 0.74, 0.945, 0.09, 0.7]], 0, 16); // airbox mouth
  // Floor with raised, curled edges, plank and diffuser.
  carbon.sheet((u, v) => { const x = 1.0 - v * 2.75, w = 0.30 + 0.49 * Math.min(1, (1.0 - x) / 0.75) - (x < -1.1 ? (-1.1 - x) * 0.42 : 0); return [x, 0.055 + 0.075 * Math.abs(u) ** 7 + (v < 0.1 ? (0.1 - v) * 0.9 : 0), u * w]; }, 20, 18, 0.02);
  carbon.sheet((u, v) => [-1.72 - v * 0.62, 0.06 + v * v * 0.24, u * (0.5 - 0.02 * v)], 6, 6, 0.015); for (const z of [-0.5, -0.25, 0, 0.25, 0.5]) carbon.plate([[-1.72, 0.05], [-2.34, 0.05], [-2.34, 0.3], [-1.95, 0.12]], z, 0.012);
  // Front wing: four elements that sweep back and twist up towards the tips.
  const arc = u => 1 - Math.abs(u); for (const [i, dx, y, ch] of [[0, 0, 0.095, 0.24], [1, -0.17, 0.125, 0.17], [2, -0.29, 0.165, 0.14], [3, -0.39, 0.21, 0.12]]) (i === 0 || i === 2 ? carbon : i === 1 ? paint : trim).sheet((u, v) => { const a = Math.abs(u), sweep = 0.34 * a * a, z = u * 0.965, mid = Math.max(0, 1 - a / 0.14); return [2.94 + dx - sweep - v * ch, y + v * (0.03 + 0.035 * i) * (0.45 + 0.8 * a) - 0.012 * mid * i, z]; }, 28, 4, 0.01);
  for (const k of [1, -1]) paint.plate([[2.68, 0.055], [2.12, 0.055], [2.08, 0.2], [2.2, 0.33], [2.42, 0.3]], (x, y) => k * (0.965 + 0.05 * (y - 0.05)), 0.018);
  // Rear wing: curved main plane into endplates, beam wing, pylon.
  carbon.sheet((u, v) => { const a = Math.abs(u), lift = 0.07 * (1 - a ** 4) * -1 + 0.03; return [-2.18 - v * 0.30, 0.80 + lift + v * v * 0.09, u * 0.485]; }, 20, 5, 0.014); carbon.sheet((u, v) => [-2.12 - v * 0.2, 0.36 + v * 0.07 + 0.02 * u * u, u * 0.44], 10, 3, 0.012);
  for (const k of [1, -1]) paint.plate([[-2.05, 0.35], [-2.42, 0.3], [-2.56, 0.62], [-2.56, 0.93], [-2.16, 0.93], [-2.08, 0.7]], k * 0.49, 0.018); carbon.tube(V(-2.0, 0.4, 0), V(-2.28, 0.8, 0), 0.022, 0.7);
  flap.sheet((u, v) => [-v * 0.22, v * 0.012 * (1 - v), u * 0.475], 14, 4, 0.012);
  // Halo, mirrors, suspension.
  carbon.path([V(-0.32, 0.72, 0.30), V(-0.1, 0.80, 0.305), V(0.25, 0.845, 0.265), V(0.52, 0.85, 0.14), V(0.60, 0.848, 0), V(0.52, 0.85, -0.14), V(0.25, 0.845, -0.265), V(-0.1, 0.80, -0.305), V(-0.32, 0.72, -0.30)], 0.023); carbon.tube(V(0.60, 0.845, 0), V(0.80, 0.62, 0), 0.02, 0.8);
  for (const k of [1, -1]) { carbon.tube(V(0.72, 0.6, k * 0.3), V(0.66, 0.735, k * 0.52), 0.01); trim.hull([[0.72, 0.69, 0.765, 0.03, 0.6], [0.66, 0.68, 0.775, 0.10, 0.5], [0.61, 0.685, 0.77, 0.10, 0.5]], k * 0.57, 14); 
    for (const [x, y0, y1, dx] of [[1.8, 0.47, 0.46, 0.3], [1.8, 0.47, 0.46, -0.26], [1.8, 0.27, 0.24, 0.28], [1.8, 0.27, 0.24, -0.3]]) carbon.tube(V(x + dx, y0, k * 0.16), V(x, y1, k * 0.68), 0.011, 2.1); carbon.tube(V(1.72, 0.24, k * 0.2), V(1.8, 0.42, k * 0.66), 0.012); for (const [y0, y1, dx] of [[0.42, 0.45, 0.36], [0.42, 0.45, -0.12], [0.24, 0.23, 0.4], [0.24, 0.23, -0.1]]) carbon.tube(V(-1.8 + dx, y0, k * 0.13), V(-1.8, y1, k * 0.6), 0.012, 2.1);
    carbon.sheet((u, v) => [2.02 - v * 0.42, 0.74 + 0.02 * Math.sin(v * 3.1), k * 0.8 + u * 0.12], 4, 6, 0.01); }
  trim.hull([[2.3, 0.355, 0.38, 0.03, 0.7], [1.6, 0.52, 0.547, 0.05, 0.7], [1.0, 0.62, 0.642, 0.06, 0.7]], 0, 10);
  const R = 0.36, m = new THREE.Matrix4(), tyre = w => { const h = w / 2, p = [[0.225, -h + 0.02], [0.25, -h], [0.315, -h - 0.004], [0.342, -h + 0.018], [R, -h + 0.05], [R, h - 0.05], [0.342, h - 0.018], [0.315, h + 0.004], [0.25, h], [0.225, h - 0.02]].map(q => new THREE.Vector2(q[0], q[1])), g = new THREE.LatheGeometry(p, few(40, 12)); g.rotateX(Math.PI / 2); return g; };
  // A whole wheel in one piece, stripes on both faces so either side can point out. Fast, the five spokes smear into a disc that is brighter in the middle, where they cover more of it.
  const smear = new THREE.RingGeometry(0.035, 0.213, 40, 1), wheel = (w, fast = false) => { const rim = new THREE.CylinderGeometry(0.228, 0.228, w - 0.05, few(28, 10)), ring = new THREE.TorusGeometry(0.292, 0.013, few(6, 3), few(44, 14)); rim.rotateX(Math.PI / 2); return weld([['rubber', tyre(w)], ['alloy', rim], ...(fine < 1 ? [] : fast ? [1, -1].map(k => [(x, y) => Math.hypot(x, y) < 0.1 ? 'hazeIn' : 'hazeOut', smear, new THREE.Matrix4().makeRotationY(k > 0 ? 0 : Math.PI).setPosition(0, 0, k * (w / 2 - 0.015))]) : [0, 1, 2, 3, 4].map(i => ['alloy', new THREE.BoxGeometry(0.42, 0.03, w - 0.03), new THREE.Matrix4().makeRotationZ(i * Math.PI / 5)])), ...[1, -1].map(k => ['ring', ring, new THREE.Matrix4().makeTranslation(0, 0, k * (w / 2 + 0.003))])]); };
  const helmet = new THREE.SphereGeometry(0.135, few(20, 8), few(14, 6)), visor = new THREE.SphereGeometry(0.137, few(20, 6), few(8, 3), -0.9 + Math.PI, 1.8, 1.05, 0.55), sit = new THREE.Matrix4().makeScale(1.12, 1, 0.95).setPosition(-0.02, 0.70, 0), hole = new THREE.CylinderGeometry(0.235, 0.2, 0.05, few(24, 10)), wing = flap.geometry(), shut = new THREE.Matrix4().makeRotationZ(-0.62).setPosition(-2.40, 0.90, 0);
  const body = [['paint', paint.geometry()], ['carbon', carbon.geometry()], ['trim', trim.geometry()], ['hole', hole, m.clone().makeScale(1.7, 1, 1).setPosition(0.1, 0.612, 0)]], head = [['trim', helmet, sit], ['carbon', visor, sit]];
  return made[fine] = { body: weld(fine < 1 ? [...body, ...head, ['paint', wing, shut]] : body), head: weld(head), flap: weld([['paint', wing]]), wheelF: wheel(0.305), wheelR: wheel(0.405), fastF: wheel(0.305, true), fastR: wheel(0.405, true) };
}
/** The wide body: flared arches over all four tyres, and skirts along the floor that swell into the rear ones. */
let widened = null;
function wideBody() {
  if (widened) return widened; const arch = (w, r0) => { const top = new Skin(), lip = new Skin(), half = w / 2 + 0.035, at = (a, r, z) => [Math.cos(a) * r, Math.sin(a) * r, z], from = 0.3, sweep = 2.55; top.sheet((u, v) => { const a = from + v * sweep, e = Math.abs(u) ** 5; return at(a, r0 + 0.02 * Math.sin(v * Math.PI) - 0.03 * e, u * half); }, 14, 22, 0.012); for (const k of [1, -1]) lip.path(Array.from({ length: 9 }, (_, i) => V(...at(from + i / 8 * sweep, r0 - 0.027 + 0.02 * Math.sin(i / 8 * Math.PI), k * half))), 0.011); return weld([['paint', top.geometry()], ['trim', lip.geometry()]]); };
  const side = new Skin(), edge = new Skin(); for (const k of [1, -1]) { side.hull([[1.12, 0.07, 0.1, 0.015, 0.5], [0.7, 0.06, 0.155, 0.035, 0.45], [-0.5, 0.06, 0.18, 0.045, 0.45], [-1.05, 0.065, 0.27, 0.075, 0.5], [-1.33, 0.1, 0.4, 0.1, 0.55], [-1.39, 0.16, 0.38, 0.06, 0.6]], k * 0.8, 18); edge.sheet((u, v) => [1.05 - v * 2.3, 0.05, k * (0.8 + 0.055 * u)], 3, 8, 0.014); }
  return widened = { front: arch(0.305, 0.45), rear: arch(0.405, 0.412), side: weld([['paint', side.geometry()], ['carbon', edge.geometry()]]) };
}
const LAMP = new THREE.BoxGeometry(0.03, 0.11, 0.09), DISC = new THREE.RingGeometry(0.1, 0.2, 24), garage = { solid: [], ghost: [] };

/** One material paints the whole car: each corner says which part it is, and the car's colours sit in a small table. */
function skin(ghost, U) {
  const tint = KEYS.map(() => new THREE.Color(0, 0, 0)), m = ghost ? new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.34, depthWrite: false, roughness: 0.4 }) : new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, transparent: false, opacity: 0, clearcoat: 1, clearcoatRoughness: 0.09, metalness: 1, roughness: 1 }); // opacity 0 on an opaque material only marks its pixels, so the motion blur leaves the cars sharp
  for (const [k, hex] of [['carbon', 0x070708], ['rubber', 0x08080a], ['alloy', 0x16181a], ['hazeIn', 0x101214], ['hazeOut', 0x060708], ['hole', 0x020202]]) tint[KEYS.indexOf(k)].setHex(hex);
  m.onBeforeCompile = p => { if (U) baked(p, U, 'soft', { reach: 0.4, slack: 0.4 }); p.uniforms.uTint = { value: tint }; p.uniforms.uMade = { value: KEYS.map(k => new THREE.Vector4(...PARTS[k])) };
    p.vertexShader = p.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 aPart; uniform vec3 uTint[${KEYS.length}]; uniform vec4 uMade[${KEYS.length}]; varying vec3 vTint; varying vec4 vMade;`).replace('#include <begin_vertex>', '#include <begin_vertex>\nint part = int(aPart.x + .5); vTint = uTint[part]; vMade = uMade[part];');
    p.fragmentShader = p.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTint; varying vec4 vMade;').replace('#include <map_fragment>', 'diffuseColor.rgb = vTint;');
    if (ghost) p.fragmentShader = p.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vTint * .55;');
    else p.fragmentShader = p.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vMade.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMade.y;').replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat = vMade.z;').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectSpecular *= vMade.w;'); };
  m.customProgramCacheKey = () => `car ${ghost} ${!!U}`; m.userData = { tint }; return m;
}

/** world: the one it will drive in, so shade from trees and stands falls on it. Cars come out of a garage and go back with freeCar. */
export function makeCar(colour, { ghost = false, accent = 0xf2f2ee, tyre = 'soft', light = null, wide = false } = {}) {
  const parked = garage[ghost ? 'ghost' : 'solid'].findIndex(k => k.userData.light === light); let car = parked >= 0 ? garage[ghost ? 'ghost' : 'solid'].splice(parked, 1)[0] : null; if (!car) car = build(ghost, light);
  const u = car.userData, c = new THREE.Color(colour).convertSRGBToLinear(), t = u.skin.userData.tint; if (ghost) for (const q of t) q.copy(c); else { t[0].copy(c); t[2].set(accent).convertSRGBToLinear(); } setTyres(car, tyre); Object.assign(u, { dive: 0, lean: 0, heave: 0 }); u.wheels.forEach(w => { w.roll = 0; }); car.visible = true; u.head.visible = true; if (wide && !u.kit) u.kit = [...u.wheels.map(w => u.put(wideBody()[w.front ? 'front' : 'rear'], w.hub)), u.put(wideBody().side, u.whole)]; u.wide = wide; if (u.kit) for (const k of u.kit) k.visible = wide; detail(car, 0); return car;
}
function build(ghost, light) {
  const near = shapes(1), far = shapes(0.35), car = new THREE.Group(), body = new THREE.Group(), whole = new THREE.Group(), m = skin(ghost, light), put = (g, to, casts = !ghost) => { const q = new THREE.Mesh(g, m); q.scale.setScalar(4); q.castShadow = casts; q.receiveShadow = !ghost; to.add(q); return q; };
  car.add(body); body.add(whole); put(near.body, whole); const flap = new THREE.Group(); flap.position.set(-2.40, 0.90, 0); put(near.flap, flap); whole.add(flap); const head = new THREE.Group(); put(near.head, head); whole.add(head); const plain = put(far.body, body); plain.visible = false;
  const lamp = new THREE.Mesh(LAMP, new THREE.MeshBasicMaterial({ color: 0x2a0505 })); lamp.position.set(-2.38, 0.35, 0); body.add(lamp);
  const wheels = [], discs = []; for (const [x, w, a, b, fast] of [[1.8, 0.305, near.wheelF, far.wheelF, near.fastF], [-1.8, 0.405, near.wheelR, far.wheelR, near.fastR]]) for (const k of [1, -1]) { const hub = new THREE.Group(); hub.position.set(x, 0.36, -k * (0.995 - w / 2)); const spin = put(a, hub); spin.userData = { near: a, far: b, fast };
    const hot = new THREE.Mesh(DISC, new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); hot.position.z = -k * (w / 2 + 0.006); hot.visible = false; hub.add(hot); car.add(hub); wheels.push({ hub, spin, front: x > 0, left: k > 0, roll: 0, fast: false }); discs.push(hot); }
  car.userData = { put, kit: null, wide: false, body, whole, plain, wheels, flap, lamp, head, discs, skin: m, ghost, light, dive: 0, lean: 0, heave: 0 }; return car;
}
/** Put a car away for the next race instead of throwing it out. */
export function freeCar(car) { if (car.parent) car.parent.remove(car); const u = car.userData; for (const o of u.body.children.slice()) if (![u.whole, u.plain, u.lamp].includes(o)) u.body.remove(o); const g = garage[u.ghost ? 'ghost' : 'solid']; if (!g.includes(car)) g.push(car); }
/** A new world has new light, so cars made for the old one are scrapped. */
export function emptyGarage() { for (const k of ['solid', 'ghost']) { for (const car of garage[k]) { car.userData.skin.dispose(); car.userData.lamp.material.dispose(); for (const d of car.userData.discs) d.material.dispose(); } garage[k] = []; } }
/** Many simple cars in one draw call. tint(i, colour) and put(i, matrix or null) set one of them. */
export function makeCrowd(count, light) {
  const far = shapes(0.35), list = [[far.body, 0, 0, 0]]; for (const [x, w, g] of [[1.8, 0.305, far.wheelF], [-1.8, 0.405, far.wheelR]]) for (const k of [1, -1]) list.push([g, x, 0.36, -k * (0.995 - w / 2)]);
  const P = [], N = [], C = [], I = [], dark = { carbon: 0.10, rubber: 0.04, alloy: 0.22, trim: 0.7, ring: 0.5 }; for (const [g, x, y, z] of list) { const at = P.length / 3, p = g.attributes.position.array, q = g.attributes.normal.array, k = g.attributes.aPart.array; for (let i = 0; i < p.length; i += 4) { P.push(p[i] / 32767 * 4 + x, p[i + 1] / 32767 * 4 + y, p[i + 2] / 32767 * 4 + z); N.push(q[i] / 127, q[i + 1] / 127, q[i + 2] / 127); const v = KEYS[k[i]] === 'paint' ? 1 : dark[KEYS[k[i]]] ?? 0.08; C.push(v, v, v); } for (const i of g.index.array) I.push(at + i); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.setIndex(I);
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0, transparent: false, opacity: 0 }); m.onBeforeCompile = p => { if (light) baked(p, light, 'soft', { reach: 0.4, slack: 0.4 }); p.fragmentShader = p.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor * .22;'); }; m.customProgramCacheKey = () => `crowd ${!!light}`;
  const mesh = new THREE.InstancedMesh(geo, m, count), none = new THREE.Matrix4().makeScale(0, 0, 0); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; for (let i = 0; i < count; i++) mesh.setMatrixAt(i, none);
  return { mesh, put(i, matrix) { mesh.setMatrixAt(i, matrix || none); }, tint(i, r, g, b) { mesh.instanceColor.setXYZ(i, r, g, b); }, done() { mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true; }, free() { geo.dispose(); m.dispose(); } };
}
/** Swap to the simple car when it is small on screen. apparent: metres away, divided by the zoom. */
export function detail(car, apparent) { const u = car.userData, plain = apparent > (u.plain.visible ? 62 : 70); if (plain === u.plain.visible) return; u.plain.visible = plain; u.whole.visible = !plain; if (u.kit) for (const k of u.kit) k.visible = u.wide && !plain; for (const w of u.wheels) w.spin.geometry = w.spin.userData[plain ? 'far' : w.fast ? 'fast' : 'near']; }
export const setTyres = (car, kind) => { if (!car.userData.ghost) car.userData.skin.userData.tint[KEYS.indexOf('ring')].set(TYRES[kind].colour).convertSRGBToLinear(); };

/** Put a car on the road and make it look alive. p: s, n, turn, v, ax, ay (m/s2), steer (wheel angle, rad), drs, brake, spin[4]?, hot (brake temp), rain. */
export function poseCar(c, car, p, dt, t = 0) {
  const q = spotAt(c, p.s, p.n), u = car.userData; car.position.set(q.x, q.y + (p.lift || 0), q.z); car.rotation.set(0, q.dir + p.turn, q.up * Math.cos(p.turn), 'YZX');
  u.wheels.forEach((w, i) => { const rate = p.spin ? p.spin[i] : p.v / 0.36, fast = rate > (w.fast ? 22 : 28); if (fast !== w.fast) { w.fast = fast; if (!u.plain.visible) w.spin.geometry = w.spin.userData[fast ? 'fast' : 'near']; } w.roll += rate * dt; w.spin.rotation.z = -w.roll; if (w.front) w.hub.rotation.y = p.steer; });
  const k = 1 - Math.exp(-dt * 10), g = 9.81; u.dive += (Math.max(-5, Math.min(2, p.ax / g)) * 0.0042 - u.dive) * k; u.lean += (Math.max(-5, Math.min(5, p.ay / g)) * 0.0045 - u.lean) * k; u.body.rotation.z = u.dive; u.body.rotation.x = u.lean; u.body.position.y = -Math.min(0.022, p.v * p.v * 0.0000035) + (p.v > 20 ? 0.0025 * Math.sin(t * 41) * Math.sin(t * 27) * p.v / 80 : 0);
  u.flap.rotation.z = p.drs ? 0.02 : -0.62; const blink = p.rain && (t * 8 | 0) & 1; u.lamp.material.color.setRGB(p.brake > 0.05 || blink ? 9 : 0.12, 0.02, 0.01);
  const h = Math.max(0, ((p.hot || 0) - 560) / 500); for (const d of u.discs) { d.visible = h > 0.01; d.material.opacity = Math.min(1, h); d.material.color.setRGB(3.2 * h, 0.9 * h * h, 0.12 * h * h); } return q;
}
/** Ghosts fade when they are on top of you, so they never block the view. */
export function veil(car, distance) { const u = car.userData; if (u.ghost) u.skin.opacity = 0.34 * Math.max(0.12, Math.min(1, (distance - 2) / 13)); }

/** What the driver sees: wheel with display, and hands. */
let cabin = null;
/** The view from the seat. One is enough, since only one car is yours. */
export const makeCockpit = () => cabin || (cabin = buildCockpit());
function buildCockpit() {
  const g = new THREE.Group(), k = document.createElement('canvas'); k.width = 256; k.height = 128; const x = k.getContext('2d'), tex = new THREE.CanvasTexture(k); tex.encoding = THREE.sRGBEncoding; const dark = new THREE.MeshPhysicalMaterial({ color: 0x08080a, roughness: 0.5, clearcoat: 0.4, side: THREE.DoubleSide, opacity: 0, transparent: false });
  // The face of the wheel is built flat: x to the right, y up, z towards the driver.
  const wheel = new THREE.Group(), face = new THREE.Group(); face.rotation.y = -Math.PI / 2; wheel.add(face); const own = o => ({ opacity: 0, transparent: false, ...o }), mat = o => new THREE.MeshStandardMaterial(own(o)), put = (geo, m, x0 = 0, y0 = 0, z0 = 0) => { const q = new THREE.Mesh(geo, m); q.position.set(x0, y0, z0); face.add(q); return q; }, bend = (pts, r, m, n = 18) => put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(q => V(...q))), n, r, 10), m), ball = (r, m, q) => put(new THREE.SphereGeometry(r, 12, 9), m, ...q);
  const grip = mat({ color: 0x15161a, roughness: 0.92 }), sleeve = mat({ color: 0x8c1216, roughness: 0.85 }), pale = mat({ color: 0xd8dade, roughness: 0.6 }), metal = mat({ color: 0x8a9099, roughness: 0.35, metalness: 0.7 });
  const plate = new THREE.Shape(); plate.moveTo(-0.088, 0.066); plate.lineTo(0.088, 0.066); plate.quadraticCurveTo(0.118, 0.066, 0.124, 0.05); plate.quadraticCurveTo(0.098, 0.03, 0.1, 0.002); plate.quadraticCurveTo(0.1, -0.03, 0.12, -0.05); plate.quadraticCurveTo(0.1, -0.076, 0.07, -0.076); plate.lineTo(-0.07, -0.076); plate.quadraticCurveTo(-0.1, -0.076, -0.12, -0.05); plate.quadraticCurveTo(-0.1, -0.03, -0.1, 0.002); plate.quadraticCurveTo(-0.098, 0.03, -0.124, 0.05); plate.quadraticCurveTo(-0.118, 0.066, -0.088, 0.066);
  put(new THREE.ExtrudeGeometry(plate, { depth: 0.018, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 10 }), dark, 0, 0, -0.012); const lcd = put(new THREE.PlaneGeometry(0.124, 0.062), new THREE.MeshBasicMaterial(own({ map: tex })), 0, 0.027, 0.0112);
  const round = (x0, y0, r, colour, tall = 0.007) => { const base = put(new THREE.CylinderGeometry(r * 1.35, r * 1.35, 0.003, 18), metal, x0, y0, 0.011), b = put(new THREE.CylinderGeometry(r, r * 1.05, tall, 18), mat({ color: colour, roughness: 0.55 }), x0, y0, 0.011 + tall / 2); base.rotation.x = b.rotation.x = Math.PI / 2; return b; };
  for (const [x0, y0, c1] of [[0.08, 0.05, 0xc42020], [0.082, 0.028, 0x1f9a4a], [0.082, 0.006, 0xd8a416], [-0.08, 0.05, 0x2a62d0], [-0.082, 0.028, 0xe0e2e6], [-0.082, 0.006, 0xd05a16]]) round(x0, y0, 0.0062, c1); for (const [x0, y0, turn] of [[-0.05, -0.038, 0.5], [0, -0.046, -0.3], [0.05, -0.038, 1.1]]) { round(x0, y0, 0.0125, 0x1b1d22, 0.011); const mark = put(new THREE.BoxGeometry(0.0022, 0.0105, 0.001), pale, x0 + Math.sin(turn) * 0.006, y0 + Math.cos(turn) * 0.006, 0.0224); mark.rotation.z = -turn; }
  for (const k of [1, -1]) {
    bend([[k * 0.1, 0.066, 0], [k * 0.131, 0.056, 0], [k * 0.143, 0.02, 0], [k * 0.142, -0.02, 0], [k * 0.13, -0.058, 0], [k * 0.095, -0.074, 0]], 0.0145, grip, 26); const paddle = put(new THREE.BoxGeometry(0.058, 0.04, 0.003), metal, k * 0.098, 0.03, -0.034); paddle.rotation.y = k * 0.12;
    // A gloved hand: fingers round the back of the grip, thumb resting on the front, the heel of the hand towards us.
    const palm = ball(1, grip, [k * 0.163, -0.012, 0.012]); palm.scale.set(0.021, 0.044, 0.026); palm.rotation.z = k * 0.08; for (let i = 0; i < 4; i++) { const y0 = 0.029 - i * 0.0205, r = i === 3 ? 0.0088 : 0.0101; bend([[k * 0.17, y0 - 0.003, 0.016], [k * 0.173, y0, -0.006], [k * 0.157, y0 + 0.002, -0.025], [k * 0.13, y0 + 0.003, -0.026]], r, grip, 12); ball(r * 1.12, sleeve, [k * 0.1735, y0, -0.004]); }
    bend([[k * 0.166, -0.03, 0.03], [k * 0.155, -0.004, 0.036], [k * 0.138, 0.018, 0.032], [k * 0.12, 0.03, 0.023]], 0.0108, grip, 14); ball(0.0108, grip, [k * 0.12, 0.03, 0.023]); bend([[k * 0.165, -0.034, 0.026], [k * 0.172, -0.058, 0.062], [k * 0.18, -0.08, 0.1]], 0.0245, sleeve, 10); const cuff = put(new THREE.TorusGeometry(0.0245, 0.0045, 8, 20), pale, k * 0.1705, -0.053, 0.054); cuff.lookAt(V(0, 0, 0)); cuff.rotation.set(-0.55, k * 0.2, 0); bend([[k * 0.18, -0.08, 0.1], [k * 0.2, -0.125, 0.19], [k * 0.23, -0.17, 0.3]], 0.034, sleeve, 10);
  }
  wheel.position.set(0.37, 0.668, 0); wheel.rotation.z = 0.2; g.add(wheel); let last = '';
  return { group: g, wheel, show(v, gear, rpm, delta, batt) { const key = `${v | 0}${gear}${rpm * 15 | 0}${delta}${batt * 20 | 0}`; if (key === last) return; last = key; x.fillStyle = '#05070a'; x.fillRect(0, 0, 256, 128); for (let i = 0; i < 15; i++) { x.fillStyle = rpm * 15 > i + 0.5 && rpm > 0.72 ? (i < 5 ? '#27e05a' : i < 10 ? '#ff3b2f' : '#4d7dff') : '#1a1f26'; const on = rpm > 0.72 ? (rpm - 0.72) / 0.28 * 15 > i : false; x.fillStyle = on ? (i < 5 ? '#27e05a' : i < 10 ? '#ff3b2f' : '#5c8bff') : '#1a1f26'; x.fillRect(8 + i * 16, 4, 12, 12); } x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = '700 74px Rubik, sans-serif'; x.fillText(gear, 128, 92); x.font = '600 34px Rubik, sans-serif'; x.fillText(v | 0, 48, 72); x.fillStyle = delta && delta[0] === '-' ? '#3fe07a' : '#ffcf26'; x.fillText(delta || '', 210, 72); x.fillStyle = '#1a1f26'; x.fillRect(12, 106, 232, 12); x.fillStyle = '#ffcf26'; x.fillRect(12, 106, 232 * batt, 12); tex.needsUpdate = true; } };
}
