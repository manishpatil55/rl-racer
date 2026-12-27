// A still from anywhere on the track, for checking the picture. In the game page's console: import('/tools/look-view.js').then(m => m.default(700))
export default function look(s, { back = 6.5, up = 2, side = 0, ahead = 14, fov = 60, rise = 0.8, time = null, cloud = 0.2 } = {}) {
  const g = window.__game, { spotAt } = g.kit, THREE = window.THREE, c = g.track.c, b = spotAt(c, s - back, side), a = spotAt(c, s + ahead, side), v = new THREE.Vector3(a.x, a.y, a.z); g.S.byHand = true; if (time) g.world.light(time, cloud, true);
  g.cam.clearViewOffset(); g.cam.fov = fov; g.cam.updateProjectionMatrix(); g.cam.position.set(b.x, b.y + up, b.z); g.cam.lookAt(a.x, a.y + rise, a.z); g.pic.exposure = g.world.look.exposure;
  for (let i = 0; i < 2; i++) { g.world.follow(v, g.cam.position, new THREE.Vector3(), null, 0, 5, 0.577 / Math.tan(fov * Math.PI / 360)); g.pic.cut(); g.pic.draw(g.world.scene, g.cam, 17.6); }
  for (const e of document.querySelectorAll('body > *:not(canvas)')) e.style.visibility = 'hidden'; return { near: g.world.woods && g.world.woods.near, calls: g.pic.R.info.render.calls, pixels: g.pic.pixels };
}
/** From above and to one side, for towns, bridges and the shape of the land. */
export function above(s, { h = 60, away = 120, turn = 0.6, fov = 50, time = null, cloud = 0.2 } = {}) {
  const g = window.__game, THREE = window.THREE, p = g.kit.spotAt(g.track.c, s, 0), v = new THREE.Vector3(p.x, p.y, p.z); g.S.byHand = true; if (time) g.world.light(time, cloud, true);
  g.cam.clearViewOffset(); g.cam.fov = fov; g.cam.updateProjectionMatrix(); g.cam.position.set(p.x + Math.cos(turn) * away, p.y + h, p.z + Math.sin(turn) * away); g.cam.lookAt(v); g.pic.exposure = g.world.look.exposure;
  for (let i = 0; i < 2; i++) { g.world.follow(v, g.cam.position, new THREE.Vector3(), null, 0, 5, 0.577 / Math.tan(fov * Math.PI / 360)); g.pic.cut(); g.pic.draw(g.world.scene, g.cam, 17.6); }
  for (const e of document.querySelectorAll('body > *:not(canvas)')) e.style.visibility = 'hidden';
}
