// A 2025-shaped single-seater, built from code: about 5.4 m long, 3.6 m between the axles, no real team's livery.
import { spotAt } from './world.js';
import { TYRES } from './life.js';

export const YELLOW = 0xffb300, BLUE = 0x1656c8, RED = 0xc4141c;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Gathers triangles for one material. */
class Skin {
  constructor() { this.pos = []; this.idx = []; }
  /** A hull over cross-sections [x, bottom, top, halfWidth, squareness, lean], rounded between them. z shifts it sideways. */
  hull(rows, z = 0, R = 26) {
    const smooth = [], n = rows.length, at = (i, k) => rows[Math.max(0, Math.min(n - 1, i))][k] ?? (k === 4 ? 0.62 : 0);
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < 5; j++) { const t = j / 5; smooth.push([0, 1, 2, 3, 4, 5].map(k => { const a = at(i - 1, k), b = at(i, k), c = at(i + 1, k), d = at(i + 2, k); return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); })); } smooth.push([0, 1, 2, 3, 4, 5].map(k => at(n - 1, k)));
    const base = this.pos.length / 3; for (const [x, lo, hi, w, q, lean] of smooth) for (let i = 0; i < R; i++) { const a = i / R * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a), f = v => Math.sign(v) * Math.abs(v) ** q; const y = (lo + hi) / 2 + f(sn) * (hi - lo) / 2; this.pos.push(x, y, z + f(cs) * Math.max(0.004, w) + lean * (y - lo)); }
    for (let r = 0; r + 1 < smooth.length; r++) for (let i = 0; i < R; i++) { const a = base + r * R + i, b = base + r * R + (i + 1) % R; this.idx.push(a, b, a + R, b, b + R, a + R); }
    for (const [r, flip] of [[0, 0], [smooth.length - 1, 1]]) for (let i = 1; i + 1 < R; i++) this.idx.push(base + r * R, base + r * R + (flip ? i : i + 1), base + r * R + (flip ? i + 1 : i)); return this;
  }
  /** A wing: f(u, v) for u across -1..1, v along the chord 0..1 gives [x, y, z]; thin, both sides. */
  sheet(f, nu = 12, nv = 5, thick = 0.012) { for (const o of [thick / 2, -thick / 2]) { const b = this.pos.length / 3; for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const p = f(i / nu * 2 - 1, j / nv); this.pos.push(p[0], p[1] + o, p[2]); } for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = b + i * (nv + 1) + j, c = a + nv + 1; o > 0 ? this.idx.push(a, a + 1, c, a + 1, c + 1, c) : this.idx.push(a, c, a + 1, a + 1, c, c + 1); } } return this; }
  /** A flat plate from outline points [x, y] at sideways position z(x, y). */
  plate(points, z, thick = 0.015) { for (const o of [thick / 2, -thick / 2]) { const b = this.pos.length / 3; for (const [x, y] of points) this.pos.push(x, y, (typeof z === 'function' ? z(x, y) : z) + o); for (let i = 1; i + 1 < points.length; i++) o > 0 ? this.idx.push(b, b + i, b + i + 1) : this.idx.push(b, b + i + 1, b + i); } return this; }
  tube(a, b, r = 0.014, wide = 1) { const d = b.clone().sub(a), l = d.length(), u = d.normalize(), p = Math.abs(u.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0), s = p.cross(u).normalize(), t = u.clone().cross(s), k = this.pos.length / 3, R = 7; for (const e of [0, l]) for (let i = 0; i < R; i++) { const q = i / R * 6.2832, c = a.clone().addScaledVector(u, e).addScaledVector(s, Math.cos(q) * r * wide).addScaledVector(t, Math.sin(q) * r); this.pos.push(c.x, c.y, c.z); } for (let i = 0; i < R; i++) { const x = k + i, y = k + (i + 1) % R; this.idx.push(x, y, x + R, y, y + R, x + R); } return this; }
  path(points, r) { const c = new THREE.CatmullRomCurve3(points), g = new THREE.TubeGeometry(c, 40, r, 9, false), k = this.pos.length / 3; this.pos.push(...g.attributes.position.array); for (const i of g.index.array) this.idx.push(k + i); return this; }
  mesh(m, shadow = true) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setIndex(this.idx); g.computeVertexNormals(); const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = shadow; return o; }
}

let shared = null;
function shapes() {
  if (shared) return shared; const paint = new Skin(), carbon = new Skin(), trim = new Skin(), flap = new Skin();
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
  const R = 0.36, tyre = w => { const h = w / 2, p = [[0.225, -h + 0.02], [0.25, -h], [0.315, -h - 0.004], [0.342, -h + 0.018], [R, -h + 0.05], [R, h - 0.05], [0.342, h - 0.018], [0.315, h + 0.004], [0.25, h], [0.225, h - 0.02]].map(q => new THREE.Vector2(q[0], q[1])), g = new THREE.LatheGeometry(p, 40); g.rotateX(Math.PI / 2); return g; }, rim = w => { const g = new THREE.CylinderGeometry(0.228, 0.228, w - 0.05, 28); g.rotateX(Math.PI / 2); return g; };
  return shared = { paint, carbon, trim, flap, tyreF: tyre(0.305), tyreR: tyre(0.405), rimF: rim(0.305), rimR: rim(0.405), ring: new THREE.TorusGeometry(0.292, 0.013, 6, 44) };
}

export function makeCar(colour, { ghost = false, accent = 0xf2f2ee, tyre = 'soft' } = {}) {
  const S = shapes(), car = new THREE.Group(), body = new THREE.Group(), lin = h => new THREE.Color(h).convertSRGBToLinear(); car.add(body);
  const veil = () => new THREE.MeshStandardMaterial({ color: lin(colour), transparent: true, opacity: 0.34, depthWrite: false, emissive: lin(colour), emissiveIntensity: 0.55, roughness: 0.4 }), solid = (o, P = THREE.MeshPhysicalMaterial) => ghost ? veil() : new P({ metalness: 0, side: THREE.DoubleSide, transparent: false, opacity: 0, ...o });
  // Opacity 0 on an opaque material only marks its pixels, so the motion blur leaves the cars sharp.
  const paint = solid({ color: lin(colour), roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.08, envMapIntensity: 0.6 }), carbon = solid({ color: 0x070708, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.2, envMapIntensity: 0.9 }), trim = solid({ color: lin(accent), roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.06 }), rubber = solid({ color: 0x08080a, roughness: 0.9, reflectivity: 0.2, envMapIntensity: 0.3 }), alloy = solid({ color: 0x16181a, roughness: 0.35, metalness: 0.7 }, THREE.MeshStandardMaterial);
  for (const [s, m] of [[S.paint, paint], [S.carbon, carbon], [S.trim, trim]]) body.add(s.mesh(m, !ghost));
  const flap = new THREE.Group(); flap.position.set(-2.40, 0.90, 0); flap.add(S.flap.mesh(paint, !ghost)); body.add(flap);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, 20, 14), trim); helmet.scale.set(1.12, 1, 0.95); helmet.position.set(-0.02, 0.70, 0); const visor = new THREE.Mesh(new THREE.SphereGeometry(0.137, 20, 8, -0.9 + Math.PI, 1.8, 1.05, 0.55), carbon); visor.scale.copy(helmet.scale); visor.position.copy(helmet.position); const head = new THREE.Group(); head.add(helmet, visor); body.add(head);
  const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.2, 0.05, 24), new THREE.MeshBasicMaterial({ color: 0x020202, transparent: ghost, opacity: ghost ? 0.2 : 0 })); hole.scale.set(1.7, 1, 1); hole.position.set(0.1, 0.612, 0); body.add(hole);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.11, 0.09), new THREE.MeshBasicMaterial({ color: 0x2a0505 })); lamp.position.set(-2.38, 0.35, 0); body.add(lamp);
  const ring = new THREE.MeshBasicMaterial({ color: lin(TYRES[tyre].colour), transparent: ghost, opacity: ghost ? 0.4 : 0 }), wheels = [], discs = [];
  for (const [x, w, t, r] of [[1.8, 0.305, S.tyreF, S.rimF], [-1.8, 0.405, S.tyreR, S.rimR]]) for (const k of [1, -1]) { const hub = new THREE.Group(), spin = new THREE.Group(), tm = new THREE.Mesh(t, rubber); hub.position.set(x, 0.36, -k * (0.995 - w / 2)); tm.castShadow = !ghost; spin.add(tm, new THREE.Mesh(r, alloy)); for (let i = 0; i < 5; i++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, w - 0.03), alloy); sp.rotation.z = i * Math.PI / 5; spin.add(sp); }
    const rg = new THREE.Mesh(S.ring, ring); rg.position.z = -k * (w / 2 + 0.003); spin.add(rg); const hot = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.2, 24), new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); hot.position.z = -k * (w / 2 + 0.002); hub.add(spin, hot); car.add(hub); wheels.push({ hub, spin, front: x > 0, left: k > 0, roll: 0 }); discs.push(hot); }
  car.userData = { body, wheels, flap, lamp, head, ring, discs, paint, ghost, dive: 0, lean: 0, heave: 0, veils: ghost ? [paint, carbon, trim, rubber, alloy] : null };
  return car;
}
export const setTyres = (car, kind) => car.userData.ring.color.set(TYRES[kind].colour).convertSRGBToLinear();

/** Put a car on the road and make it look alive. p: s, n, turn, v, ax, ay (m/s2), steer (wheel angle, rad), drs, brake, spin[4]?, hot (brake temp), rain. */
export function poseCar(c, car, p, dt, t = 0) {
  const q = spotAt(c, p.s, p.n), u = car.userData; car.position.set(q.x, q.y + (p.lift || 0), q.z); car.rotation.set(0, q.dir + p.turn, q.up * Math.cos(p.turn), 'YZX');
  u.wheels.forEach((w, i) => { w.roll += (p.spin ? p.spin[i] : p.v / 0.36) * dt; w.spin.rotation.z = -w.roll; if (w.front) w.hub.rotation.y = p.steer; });
  const k = 1 - Math.exp(-dt * 10), g = 9.81; u.dive += (Math.max(-5, Math.min(2, p.ax / g)) * 0.0042 - u.dive) * k; u.lean += (Math.max(-5, Math.min(5, p.ay / g)) * 0.0045 - u.lean) * k; u.body.rotation.z = u.dive; u.body.rotation.x = u.lean; u.body.position.y = -Math.min(0.022, p.v * p.v * 0.0000035) + (p.v > 20 ? 0.0025 * Math.sin(t * 41) * Math.sin(t * 27) * p.v / 80 : 0);
  u.flap.rotation.z = p.drs ? 0.02 : -0.62; const blink = p.rain && (t * 8 | 0) & 1; u.lamp.material.color.setRGB(p.brake > 0.05 || blink ? 9 : 0.12, 0.02, 0.01);
  const h = Math.max(0, ((p.hot || 0) - 560) / 500); for (const d of u.discs) { d.material.opacity = Math.min(1, h); d.material.color.setRGB(3.2 * h, 0.9 * h * h, 0.12 * h * h); } return q;
}
/** Ghosts fade when they are on top of you, so they never block the view. */
export function veil(car, distance) { const u = car.userData; if (!u.veils) return; const a = 0.34 * Math.max(0.12, Math.min(1, (distance - 2) / 13)); for (const m of u.veils) m.opacity = a; }

/** What the driver sees: wheel with display, and hands. */
export function makeCockpit() {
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
