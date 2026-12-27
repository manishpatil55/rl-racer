// How heavy is the picture? In the game page's console: (await import('/tools/bench-view.js')).default()
// Drives one camera round fixed spots behind a field of cars and times the drawing alone, ten frames at a time and with the GPU made to finish them. The best of three goes is kept.
export default async function bench({ spots = 12, frames = 10, cars = 6 } = {}) {
  const g = window.__game, { pic, world, track } = g, R = pic.R, gl = R.getContext(), px = new Uint8Array(4), c = track.c, { spotAt, makeCar, poseCar, detail, freeCar } = g.kit, THREE = window.THREE;
  const cam = new THREE.PerspectiveCamera(60, 1.6, 0.12, 9000), field = Array.from({ length: cars }, (_, i) => { const k = makeCar([0xffb300, 0x1656c8, 0xc4141c, 0x2a9d5a, 0x7a3fd0, 0xd06a20][i % 6], { light: world.baked }); world.scene.add(k); return k; }), hidden = [];
  for (const a of g.actors) if (a.car.visible) { a.car.visible = false; hidden.push(a.car); }
  const up = new THREE.Vector3(), go = new THREE.Vector3(), f = new THREE.Vector3(), finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px), out = [];
  for (let i = 0; i < spots; i++) {
    const s = i / spots * c.length; field.forEach((k, j) => poseCar(c, k, { s: s + [0, 9, 17, 34, 70, 160][j % 6], n: j % 2 ? 1.6 : -1.6, turn: 0, v: 60, ax: 0, ay: 0, steer: 0, brake: 0 }, 0.016, 1));
    const b = spotAt(c, s - 6.5, 0), a = spotAt(c, s + 14, 0); cam.position.set(b.x, b.y + 2, b.z); cam.lookAt(up.set(a.x, a.y + 0.8, a.z)); f.set(b.x, b.y, b.z); if (detail) for (const k of field) detail(k, k.position.distanceTo(cam.position)); cam.updateMatrixWorld(); world.follow(f, cam.position, go, null, 0, 5, 1, 1, cam.getWorldDirection(new THREE.Vector3()), Math.atan(Math.tan(Math.PI / 6) * 1.68));
    pic.rush = 1; const dash = cam.getWorldDirection(new THREE.Vector3()); // 1.2 m a frame is 260 km/h, so the motion blur does its full work
    R.info.autoReset = false; pic.draw(world.scene, cam, 17.6); R.info.reset(); pic.draw(world.scene, cam, 17.6); const calls = R.info.render.calls, tris = R.info.render.triangles; R.info.autoReset = true; finish();
    const all = [], cpu = []; for (let n = 0; n < 3; n++) { const t = performance.now(); for (let q = 0; q < frames; q++) { cam.position.addScaledVector(dash, q & 1 ? -1.2 : 1.2); pic.draw(world.scene, cam, 17.6); } cpu.push((performance.now() - t) / frames); finish(); all.push((performance.now() - t) / frames); } out.push([calls, tris, Math.min(...all), Math.min(...cpu)]); await new Promise(r => setTimeout(r, 0));
  }
  for (const k of field) freeCar ? freeCar(k) : world.scene.remove(k); for (const k of hidden) k.visible = true; const avg = k => out.reduce((a, o) => a + o[k], 0) / out.length, top = k => Math.max(...out.map(o => o[k]));
  return { track: track.name, pixels: pic.pixels, calls: Math.round(avg(0)), triangles: Math.round(avg(1)), ms: +avg(2).toFixed(2), cpu: +avg(3).toFixed(2), worst: { calls: top(0), triangles: top(1), ms: +top(2).toFixed(2) }, memory: { ...R.info.memory } };
}
