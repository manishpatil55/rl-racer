// The training screen's 3D picture: cars learning on the road, what they can see, and what is known about each stretch of it.
// Uses three.js (global THREE).
import { along, PREVIEW, EDGES } from './f1.js';
import { spotAt } from './world.js';
import { makeCar, makeCrowd, freeCar, poseCar, detail, YELLOW } from './car3d.js';
import { COPIES } from './student.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), GOOD = [0.04, 1.25, 0.34], BAD = [1.7, 0.09, 0.05], EVEN = [0.62, 0.62, 0.58], SEES = [0.42, 0.78, 1.5];
const blend = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
/** Colours for what the road can show: crashes, danger the critic senses, points it expects, how wrong its guesses are. */
export const PAINTS = { crash: [1.5, 0.07, 0.04], danger: [1.9, 0.5, 0.02], expect: [0.05, 0.9, 0.62], odd: [1.0, 0.22, 1.7] };
/** Green when a choice went better than the critic expected, red when worse. size: how big a surprise counts as big. */
export const verdict = (better, size) => { const k = clamp(better / size, -1, 1); return [...blend(EVEN, k > 0 ? GOOD : BAD, Math.min(1, Math.abs(k) * 1.25)), 0.22 + 0.62 * Math.abs(k)]; };

/** A mesh made of loose four-cornered pieces that can change every frame. */
function pieces(max, order) {
  const at = new Float32Array(max * 12), tint = new Float32Array(max * 16), ix = new Uint32Array(max * 6); for (let i = 0; i < max; i++) ix.set([0, 1, 2, 1, 3, 2].map(k => k + i * 4), i * 6);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(at, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(tint, 4).setUsage(THREE.DynamicDrawUsage)); g.setIndex(new THREE.BufferAttribute(ix, 1));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 })); mesh.frustumCulled = false; mesh.renderOrder = order; let n = 0;
  return { mesh, clear() { n = 0; }, add(a, b, c, d, from, to = from) { if (n >= max) return; at.set(a, n * 12); at.set(b, n * 12 + 3); at.set(c, n * 12 + 6); at.set(d, n * 12 + 9); tint.set(from, n * 16); tint.set(from, n * 16 + 4); tint.set(to, n * 16 + 8); tint.set(to, n * 16 + 12); n++; }, done() { g.setDrawRange(0, n * 6); g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true; mesh.visible = n > 0; }, free() { g.dispose(); mesh.material.dispose(); } };
}

export function makeStage(c, world, crowd = 24) {
  const { scene } = world, group = new THREE.Group(); scene.add(group); const star = makeCar(YELLOW, { light: world.baked, accent: 0x15181c }), copies = Array.from({ length: COPIES }, () => { const k = makeCar(YELLOW, { ghost: true, light: world.baked }); k.visible = false; scene.add(k); return k; }); scene.add(star);
  const best = makeCar(0xe9eef6, { ghost: true, light: world.baked }), rival = makeCar(YELLOW, { light: world.baked, accent: 0xf2f2ee }), many = makeCrowd(crowd, world.baked); best.visible = rival.visible = false; scene.add(best, rival, many.mesh); many.mesh.visible = false;
  const trail = pieces(400 + COPIES * 130, 3), sight = pieces(80, 5), lines = pieces(4200, 4); group.add(trail.mesh, sight.mesh, lines.mesh); lines.mesh.visible = false; let senses = true; const field = [];

  // The road itself, tinted with whatever map is chosen.
  const rows = Math.round(c.length / 10), heat = new THREE.BufferGeometry(), shade = new Float32Array((rows + 1) * 8); { const p = [], ix = []; for (let i = 0; i <= rows; i++) { const s = i / rows * c.length, a = spotAt(c, s, along(c, c.left, s)), b = spotAt(c, s, -along(c, c.right, s)); p.push(a.x, a.y + 0.02, a.z, b.x, b.y + 0.02, b.z); if (i) ix.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2); } heat.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); heat.setAttribute('color', new THREE.BufferAttribute(shade, 4)); heat.setIndex(ix); }
  const wash = new THREE.Mesh(heat, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 })); wash.frustumCulled = false; wash.renderOrder = 2; group.add(wash);

  const edge = (s, n, w, up = 0.04) => { const a = spotAt(c, s, n + w), b = spotAt(c, s, n - w); return [[a.x, a.y + up, a.z], [b.x, b.y + up, b.z]]; };
  /** The path of a run, coloured by how each choice turned out. */
  function path(steps, end, wide, size, most, fade) {
    const n = steps.length, from = Math.max(0, n - most); let was = null;
    for (let i = from; i < n; i++) { const k = steps[i]; if (!k.side || k.wide !== wide) { k.side = edge(k.car.s, k.car.n, wide); k.wide = wide; } const col = verdict(k.better, size); col[3] *= fade * Math.min(1, (i - from + 1) / 40); if (was) trail.add(was.side[0], was.side[1], k.side[0], k.side[1], was.col, col); was = { side: k.side, col }; }
    if (was && end) { const e = edge(end.s, end.n, wide); trail.add(was.side[0], was.side[1], e[0], e[1], was.col, was.col); }
  }
  /** What the driver is told about the road: how far to each edge, here and further on, and how sharply it bends ahead. */
  function look(p) {
    const q = spotAt(c, p.s, p.n), y = q.y + 0.35, ray = (s, n, a) => { const e = spotAt(c, s, n), dx = e.x - q.x, dz = e.z - q.z, l = Math.hypot(dx, dz) || 1, w = 0.05 + l * 0.0016, ox = -dz / l * w, oz = dx / l * w; sight.add([q.x + ox * 0.4, y, q.z + oz * 0.4], [q.x - ox * 0.4, y, q.z - oz * 0.4], [e.x + ox, e.y + 0.12, e.z + oz], [e.x - ox, e.y + 0.12, e.z - oz], [...SEES, 0.05], [...SEES, a]); sight.add([e.x + ox * 1.6, e.y, e.z + oz * 1.6], [e.x - ox * 1.6, e.y, e.z - oz * 1.6], [e.x + ox * 1.6, e.y + 0.9, e.z + oz * 1.6], [e.x - ox * 1.6, e.y + 0.9, e.z - oz * 1.6], [...SEES, 0.9], [...SEES, 0.1]); };
    ray(p.s, along(c, c.left, p.s), 0.5); ray(p.s, -along(c, c.right, p.s), 0.5); for (const d of EDGES) { ray(p.s + d, along(c, c.left, p.s + d), 0.42); ray(p.s + d, -along(c, c.right, p.s + d), 0.42); }
    for (const d of PREVIEW) { const s = p.s + d, bend = Math.min(1, Math.sqrt(Math.abs(along(c, c.k, s)) * 20) / 0.9), r = 0.42 + d * 0.0035, a = edge(s - r * 1.4, 0, r), b = edge(s + r * 1.4, 0, r), col = [...blend([0.95, 0.95, 0.9], [2.1, 0.55, 0.05], bend), 0.85]; sight.add(a[0], a[1], b[0], b[1], col); }
  }
  const put = (car, p, dt, clock, eye) => { car.visible = true; poseCar(c, car, p, dt, clock); car.updateMatrixWorld(true); detail(car, eye ? car.position.distanceTo(eye) : 0); };
  const tint = (car, hex) => { const u = car.userData; if (u.hue === hex) return; u.hue = hex; const q = new THREE.Color(hex).convertSRGBToLinear(), t = u.skin.userData.tint; if (u.ghost) for (const k of t) k.copy(q); else t[0].copy(q); };
  /** Hides everything; each kind of picture then shows what it needs. */
  function clear(wet = 1) { wash.material.opacity = wet; star.visible = best.visible = rival.visible = many.mesh.visible = false; for (const k of copies) k.visible = false; for (const k of field) k.visible = false; trail.clear(); sight.clear(); }
  const typical = steps => { const tail = steps.slice(-120).map(k => Math.abs(k.better)).sort((a, b) => a - b); return Math.max(6, 3 * (tail[Math.floor(tail.length / 2)] || 0)); }, flat = new THREE.Matrix4(), spin = new THREE.Euler();
  function ghost(g, near, clock, dt, eye) { if (!g || !g.shown) return; const p = g.pose(), gap = Math.abs(p.s + p.lap * c.length - near); if (gap > 700) return; put(best, p, dt, clock, eye); best.userData.skin.opacity = 0.5 * clamp((best.position.distanceTo(eye) - 4) / 14, 0.15, 1); }
  return {
    star, copies, best, rival, get senses() { return senses; }, set senses(v) { senses = v; },
    /** Tints the road. values: how strongly to paint each stretch, 0 to 1; null for nothing. */
    paint(values, colour) { const n = values ? values.length : 0; wash.visible = !!n; if (!n) return; for (let i = 0; i <= rows; i++) { const q = i / rows * n - 0.5, j = Math.floor(q), u = q - j, a = clamp(values[(j + n) % n] * (1 - u) + values[(j + 1) % n] * u, 0, 1) * 0.44; for (const k of [i * 8, i * 8 + 4]) { shade[k] = colour[0]; shade[k + 1] = colour[1]; shade[k + 2] = colour[2]; shade[k + 3] = a; } } heat.attributes.color.needsUpdate = true; },
    /** Lines on the road, one for each lap: { n: metres left of centre at even steps, scale, colour, wide }. */
    draw(list) { lines.clear(); for (const l of list) { const n = l.n.length, at = i => l.n[(i + n) % n]; let was = null; for (let j = 0; j <= n * 4; j++) { const i = Math.floor(j / 4), u = j % 4 / 4, a = at(i - 1), b = at(i), d = at(i + 1), f = at(i + 2), v = Math.abs(d - b) > 45 ? b : b + 0.5 * u * (d - a + u * (2 * a - 5 * b + 4 * d - f + u * (3 * (b - d) + f - a))), e = edge(j / 4 / n * c.length % c.length, v * l.scale, l.wide, 0.05); if (was) lines.add(was[0], was[1], e[0], e[1], l.colour); was = e; } } lines.done(); },
    /** One driver, its trail, its senses, and the copies that try again after a crash. */
    one(st, g, u, dt, clock, eye) {
      clear(st.mode === 'drive' ? 0.8 : 0.16); const p = st.pose(u), group = st.mode === 'tries' || st.mode === 'judge', size = typical(st.star.steps); if (!group) put(star, p, st.mode === 'drive' ? dt : 0, clock, null);
      if (group) copies.forEach((k, i) => { const r = st.copies[i]; if (!r) return; put(k, r.pose(r.off || r.done ? 1 : u), r.off || r.done ? 0 : dt, clock, eye); tint(k, r.off ? 0xff2a1a : st.mode === 'judge' && r.surprise > 0 ? 0x1fe06a : YELLOW); k.userData.skin.opacity = r.off ? 0.5 : 0.62; });
      path(st.star.steps, st.star.car, 0.5, size, 300, group ? 0.35 : 1); if (group) for (const r of st.copies) path(r.steps, r.car, 0.16, size, 125, 1); if (senses && st.mode === 'drive') look(p); if (st.mode === 'drive') ghost(g, p.s, clock, dt, eye); trail.done(); sight.done(); return p;
    },
    /** A crowd, coloured by points: grey at the start, green as a car nears the best run so far. Yellow is the one in front, red is out. */
    crowd(pack, g, u, dt, clock, eye) {
      clear(); many.mesh.visible = true; const front = pack.star, top = Math.max(300, pack.best ? pack.best.points : 0, ...pack.runs.map(k => k.points)); pack.runs.forEach((r, i) => { const p = r.pose(r.off ? 1 : u), gone = r.off ? (pack.t - r.gone) / 60 : 0; if (r === front && !r.off || gone > 2.5) { many.put(i, null); return; } const q = spotAt(c, p.s, p.n); spin.set(0, q.dir + p.turn, q.up, 'YZX'); flat.makeRotationFromEuler(spin).setPosition(q.x, q.y, q.z); many.put(i, flat); if (r.off) many.tint(i, 0.9, 0.05, 0.03); else { const k = clamp(r.points / top, 0, 1), col = blend([0.26, 0.28, 0.32], [0.01, 0.42, 0.12], k); many.tint(i, ...col); } }); many.done();
      const p = front.pose(front.off ? 1 : u); if (!front.off) put(star, p, dt, clock, null); if (senses && !front.off) look(p); ghost(g, p.s, clock, dt, eye);
      if (pack.best && pack.wave > 1) { const s = pack.best.s, a = spotAt(c, s, along(c, c.left, s)), b = spotAt(c, s, -along(c, c.right, s)), col = [1.6, 1.0, 0.05, 0.75], up = [1.6, 1.0, 0.05, 0]; sight.add([a.x, a.y + 0.03, a.z], [b.x, b.y + 0.03, b.z], [a.x, a.y + 2.4, a.z], [b.x, b.y + 2.4, b.z], col, up); } // a gate at the furthest any wave has got
      trail.done(); sight.done(); return p;
    },
    /** Two versions racing. */
    duel(d, u, dt, clock, eye, hues) { clear(); d.runs.forEach((r, i) => { const k = i ? rival : star, held = r.off || r.done; put(k, r.pose(held ? 1 : u), held ? 0 : dt, clock, eye); tint(k, hues[i]); }); trail.done(); sight.done(); },
    /** Every version at one corner. */
    march(parade, u, dt, clock, eye, hues) { clear(); parade.runs.forEach((r, i) => { const k = copies[i]; if (!k) return; const held = r.off || r.done; put(k, r.pose(held ? 1 : u), held ? 0 : dt, clock, eye); tint(k, hues[i]); k.userData.skin.opacity = r.off ? 0.4 : 0.72; path(r.steps, r.car, 0.16, 1e9, 160, 1.6); }); trail.done(); sight.done(); },
    /** A whole field racing. hues: a colour for each car. */
    field(heat, u, dt, clock, eye, hues) {
      clear(0.6); while (field.length < heat.cars.length) { const k = makeCar(YELLOW, { light: world.baked, accent: field.length > 3 ? 0xf2f2ee : 0x15181c }); scene.add(k); field.push(k); }
      field.forEach((k, i) => { const p = heat.cars[i]; if (!p || p.out && heat.t - (p.gone = p.gone || heat.t) > 6) { k.visible = false; return; } put(k, heat.pose(p, u), p.wait > 0 || p.out ? 0 : dt, clock, eye); tint(k, hues[i]); }); trail.done(); sight.done(); return field;
    },
    /** A crash, shown again. */
    replay(r, dt, clock) { clear(0.16); const p = r.pose(), i = Math.floor(r.at), size = Math.max(6, ...r.steps.map(k => Math.abs(k.better))); put(star, p, r.hold ? 0 : dt, clock, null); path(r.steps, null, 0.55, size, 999, 2); const k = r.steps[i], e = edge(k.car.s, k.car.n, 0.9), f = edge(k.car.s + 0.5, k.car.n, 0.9); trail.add(e[0], e[1], f[0], f[1], [1.8, 1.8, 1.8, 0.95]); if (senses) look(p); trail.done(); sight.done(); return p; },
    free() { for (const k of [star, best, rival, ...copies, ...field]) { k.userData.hue = null; freeCar(k); } scene.remove(group, many.mesh); many.free(); trail.free(); sight.free(); lines.free(); heat.dispose(); wash.material.dispose(); },
  };
}
