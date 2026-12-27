// Light that never changes is worked out once and kept: which ground the sun reaches past every tree, stand and fence,
// and how much sky each spot can see. After that a shadow over the whole circuit costs one look-up a pixel.

const QUAD = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
/** Is the sun's view of w blocked by something nearer? Blends four neighbours for a soft edge. */
const SUN_AT = `uniform highp sampler2D tSun; uniform highp mat4 uSunM; uniform highp float uSunN, uDeep; uniform float uBaked;
  float sunAt(vec3 w, float slack){ highp vec3 p = (uSunM * vec4(w, 1.)).xyz * .5 + .5; if (uBaked < .5 || p.x < 0. || p.y < 0. || p.x > 1. || p.y > 1.) return 1.; highp vec2 t = p.xy * uSunN - .5, i = floor(t), f = t - i; i += .5; highp float z = p.z - slack / uDeep;
    vec4 s = step(vec4(z), vec4(texture2D(tSun, i / uSunN).x, texture2D(tSun, (i + vec2(1., 0.)) / uSunN).x, texture2D(tSun, (i + vec2(0., 1.)) / uSunN).x, texture2D(tSun, (i + 1.) / uSunN).x)); return mix(mix(s.x, s.y, f.x), mix(s.z, s.w, f.x), f.y); }`;
/** At night the light comes from the lamps, so things take the light of the ground they stand over. */
const POOL = 'uniform sampler2D tGround; uniform vec4 uGround; uniform float uPool; float poolAt(vec3 w){ return texture2D(tGround, clamp(w.xz * uGround.xy + uGround.zw, 0., 1.)).r; }';
/** Four looks, for flat walls where a jagged edge would show. */
const SOFTER = 'float sunSoft(vec3 w, float slack){ vec3 a = vec3(uSunM[0][0], uSunM[1][0], uSunM[2][0]), b = vec3(uSunM[0][1], uSunM[1][1], uSunM[2][1]); a *= 1.6 / uSunN / dot(a, a); b *= 1.6 / uSunN / dot(b, b); return (sunAt(w + a, slack) + sunAt(w - a, slack) + sunAt(w + b, slack) + sunAt(w - b, slack)) * .25; }';

/** Every lit material gets two dials, sunHere and skyHere, that the baked light turns down. Must run before any material is compiled. */
export function installBake() {
  const C = THREE.ShaderChunk, line = 'getDirectionalDirectLightIrradiance( directionalLight, geometry, directLight );'; if (!C.lights_fragment_begin.includes(line)) throw new Error('three.js changed its light code'); if (C.lights_pars_begin.includes('sunHere')) return;
  C.lights_pars_begin = 'float sunHere = 1., skyHere = 1.;\n' + C.lights_pars_begin; C.lights_fragment_begin = C.lights_fragment_begin.replace(line, line + ' directLight.color *= sunHere;');
  C.aomap_fragment = '#ifdef STANDARD\n reflectedLight.indirectDiffuse *= skyHere; reflectedLight.indirectSpecular *= skyHere * (.35 + .65 * sunHere);\n#endif\n' + C.aomap_fragment;
}

/** One set of baked maps, shared by every material in a world. */
export const bakedUniforms = () => ({ tSun: { value: null }, uSunM: { value: new THREE.Matrix4() }, uSunN: { value: 1 }, uDeep: { value: 1 }, uBaked: { value: 0 }, tGround: { value: null }, uGround: { value: new THREE.Vector4(1, 1, 0, 0) }, uToSun: { value: new THREE.Vector3(0, 1, 0) }, uPool: { value: 0 } });
const WORLD = off => `#include <project_vertex>\n { vec4 bkP = vec4(transformed, 1.); vec3 bkN = objectNormal;\n #ifdef USE_INSTANCING\n bkP = instanceMatrix * bkP; bkN = mat3(instanceMatrix) * bkN;\n #endif\n vBk = (modelMatrix * bkP).xyz + normalize(mat3(modelMatrix) * bkN) * ${off}; }`;
/** Join a material's shader to the baked light. ground: one filtered look-up. solid: compares depth at every pixel. soft: compares at every corner, for cars and leaves.
 *  own: the material works out vBk, and vSunny if soft, for itself. */
export function baked(p, U, how, { reach = 0, slack = 0.35, own = false } = {}) {
  Object.assign(p.uniforms, U); const soft = how === 'soft', at = '#include <lights_physical_fragment>';
  p.vertexShader = p.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vBk;${soft ? ` varying float vSunny; uniform vec3 uToSun; ${SUN_AT} ${POOL}` : ''}`); if (!own) p.vertexShader = p.vertexShader.replace('#include <project_vertex>', WORLD(soft ? '.12' : '0.') + (soft ? `\n vSunny = uPool > .5 ? poolAt(vBk) : sunAt(vBk + uToSun * ${reach.toFixed(2)}, ${slack.toFixed(2)});` : ''));
  p.fragmentShader = p.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vBk; ${how === 'ground' ? 'uniform sampler2D tGround; uniform vec4 uGround; uniform float uBaked, uPool;' : soft ? 'varying float vSunny;' : `${SUN_AT} ${SOFTER} ${POOL}`}`)
    .replace(at, at + (how === 'ground' ? '\n{ vec2 g = vBk.xz * uGround.xy + uGround.zw; float off = uPool > .5 ? .08 : 1.; sunHere = off; if (uBaked > .5 && g.x > 0. && g.y > 0. && g.x < 1. && g.y < 1.) { vec4 b = texture2D(tGround, g); vec2 e = min(g, 1. - g); float k = smoothstep(0., .02, min(e.x, e.y)); sunHere = mix(off, b.r, k); skyHere = mix(1., b.g, k); } }' : soft ? '\nsunHere = vSunny;' : `\n{ vec3 off = vBk + normalize(cross(dFdx(vBk), dFdy(vBk))) * .5; sunHere = uPool > .5 ? poolAt(off) : dot(vViewPosition, vViewPosition) > 6400. ? sunAt(off, ${slack.toFixed(2)}) : sunSoft(off, ${slack.toFixed(2)}); }`));
}

/** The machine that fills the maps. area: { x0, x1, z0, z1, low, high } in metres. cast: a scene of things that block light. floor: a scene of the ground itself. */
export function makeBake(R, U, area, cast, floor) {
  const fine = R.capabilities.isWebGL2 && R.capabilities.maxTextureSize >= 8192 && !matchMedia('(pointer: coarse)').matches, N = fine ? 4096 : 2048, wide = area.x1 - area.x0, deep = area.z1 - area.z0, k = N / Math.max(wide, deep), gw = Math.round(wide * k), gh = Math.round(deep * k);
  if (!R.capabilities.isWebGL2) return { run() {}, dispose() {}, get lie() { return null; } };
  const near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }, withDepth = (w, h) => { const t = new THREE.WebGLRenderTarget(w, h, { ...near, format: THREE.RedFormat, type: THREE.UnsignedByteType }); t.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedShortType); return t; };
  const sunT = withDepth(N, N), topT = withDepth(gw >> 1, gh >> 1), lieT = new THREE.WebGLRenderTarget(gw >> 1, gh >> 1, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, format: THREE.RGFormat, type: THREE.HalfFloatType });
  const lightT = new THREE.WebGLRenderTarget(gw, gh, { format: THREE.RGFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false }); lightT.texture.anisotropy = 8; lightT.texture.internalFormat = 'RG8'; lieT.texture.internalFormat = 'RG16F'; // this three.js does not know two-channel textures by itself
  const above = new THREE.OrthographicCamera(-wide / 2, wide / 2, deep / 2, -deep / 2, 0, area.high - area.low + 20); above.position.set((area.x0 + area.x1) / 2, area.high + 10, (area.z0 + area.z1) / 2); above.up.set(0, 0, -1); above.lookAt(above.position.x, area.low, above.position.z); above.updateMatrixWorld();
  const sunCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null), flat = new THREE.Scene(), eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; flat.add(quad);
  const work = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { ...U, tLie: { value: lieT.texture }, tTop: { value: topT.depthTexture }, uArea: { value: new THREE.Vector4(area.x0, area.z0, wide, deep) }, uSpan: { value: new THREE.Vector2(area.low, area.high + 10) }, uMoon: { value: 1 } }, vertexShader: QUAD, fragmentShader: `
    varying vec2 vUv; uniform sampler2D tLie; uniform highp sampler2D tTop; uniform vec4 uArea; uniform vec2 uSpan; uniform float uMoon; uniform vec3 uToSun; ${SUN_AT}
    float h(vec2 p){ return fract(52.9829 * fract(dot(p, vec2(.06711, .005837)))); }
    void main(){ highp vec2 g = vec2(vUv.x, 1. - vUv.y); float y = texture2D(tLie, vUv).r + uSpan.x; highp vec3 w = vec3(uArea.x + g.x * uArea.z, y, uArea.y + g.y * uArea.w); float turn = h(gl_FragCoord.xy) * 6.2832, lit = 0., shut = 0.;
      for (int i = 0; i < 16; i++) { float r = sqrt((float(i) + .5) / 16.), a = float(i) * 2.39996 + turn; vec2 o = r * vec2(cos(a), sin(a)); lit += sunAt(w + vec3(o.x * .65, .12, o.y * .65), .55);
        vec2 q = o * r * 9.; highp float top = uSpan.y - texture2D(tTop, vUv + vec2(q.x / uArea.z, -q.y / uArea.w)).x * (uSpan.y - uSpan.x + 10.); shut += clamp((top - y - .7) / (1.5 + .5 * length(q)), 0., 1.); }
      gl_FragColor = vec4(lit / 16. * uMoon, 1. - .72 * shut / 16., 0., 1.); }` });
  // One soft round splash of light for each lamp, added on top.
  const splash = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, vertexShader: 'varying vec2 vP; void main(){ vP = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 vP; void main(){ float q = dot(vP, vP), k = pow(1. + q * 11., -1.5) * smoothstep(1., .55, q); gl_FragColor = vec4(k * .82, 0., 0., 0.); }', side: THREE.DoubleSide });
  const pools = new THREE.Scene(), pour = lamps => { const p = [], u = [], ix = [], r = 52; lamps.forEach(([x, z], i) => { for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { p.push(x + a * r, area.high, z + b * r); u.push(a, b); } ix.push(...[0, 1, 2, 0, 2, 3].map(k => k + i * 4)); }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix); const m = new THREE.Mesh(g, splash); m.frustumCulled = false; pools.add(m); };
  let known = false; const c = new THREE.Vector3(), into = (scene, cam, target) => { R.setRenderTarget(target); R.clear(); R.render(scene, cam); };
  return { get lie() { return lieT.texture; }, size: [gw, gh], megabytes: (N * N * 3 + (gw >> 1) * (gh >> 1) * 7 + gw * gh * 2.7) / 1e6,
    /** lamps: [[x, z], ...] when they are what lights the track. */
    run(toSun, lamps = null) {
      const was = R.getRenderTarget(), clear = new THREE.Color(), alpha = R.getClearAlpha(); R.getClearColor(clear); R.setClearColor(0, 0); if (!known) { into(cast, above, topT); into(floor, above, lieT); known = true; }
      sunCam.position.set((area.x0 + area.x1) / 2, (area.low + area.high) / 2, (area.z0 + area.z1) / 2); sunCam.up.set(0, 1, 0); if (toSun.y > 0.99) sunCam.up.set(0, 0, 1); sunCam.lookAt(c.copy(sunCam.position).sub(toSun)); sunCam.updateMatrixWorld(); const back = sunCam.matrixWorld.clone().invert(), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (let i = 0; i < 8; i++) { c.set(i & 1 ? area.x1 : area.x0, i & 2 ? area.high : area.low, i & 4 ? area.z1 : area.z0).applyMatrix4(back); [c.x, c.y, c.z].forEach((v, j) => { lo[j] = Math.min(lo[j], v); hi[j] = Math.max(hi[j], v); }); }
      Object.assign(sunCam, { left: lo[0], right: hi[0], bottom: lo[1], top: hi[1], near: -hi[2], far: -lo[2] }); sunCam.updateProjectionMatrix(); U.uSunM.value.multiplyMatrices(sunCam.projectionMatrix, back); U.uSunN.value = N; U.uDeep.value = hi[2] - lo[2]; U.uToSun.value.copy(toSun);
      into(cast, sunCam, sunT); U.tSun.value = sunT.depthTexture; U.uBaked.value = 1; quad.material = work; work.uniforms.uMoon.value = lamps ? 0.1 : 1; U.uPool.value = lamps ? 1 : 0; R.setRenderTarget(lightT); R.render(flat, eye); if (lamps) { if (!pools.children.length) pour(lamps); const auto = R.autoClear; R.autoClear = false; R.render(pools, above); R.autoClear = auto; } U.tGround.value = lightT.texture; U.uGround.value.set(1 / wide, -1 / deep, -area.x0 / wide, 1 + area.z0 / deep); R.setRenderTarget(was); R.setClearColor(clear, alpha);
    },
    dispose() { for (const t of [sunT, topT, lieT, lightT]) { if (t.depthTexture) t.depthTexture.dispose(); t.dispose(); } work.dispose(); splash.dispose(); for (const m of pools.children) m.geometry.dispose(); quad.geometry.dispose(); } };
}
/** What blocks light: opaque shapes, or leaves with holes in them. */
export const blocker = map => new THREE.ShaderMaterial({ side: THREE.DoubleSide, colorWrite: false, uniforms: { tM: { value: map || null } }, vertexShader: `varying vec2 vUv; void main(){ vUv = uv; vec4 p = vec4(position, 1.);\n #ifdef USE_INSTANCING\n p = instanceMatrix * p;\n #endif\n gl_Position = projectionMatrix * modelViewMatrix * p; }`, fragmentShader: map ? 'varying vec2 vUv; uniform sampler2D tM; void main(){ if (texture2D(tM, vUv).a < .4) discard; gl_FragColor = vec4(1.); }' : 'varying vec2 vUv; void main(){ gl_FragColor = vec4(1.); }' });
/** The ground as a map: its height above low, and whether grass grows there. */
export const lieOf = (low, grass) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uL: { value: low }, uG: { value: grass } }, vertexShader: 'varying float vY; void main(){ vec4 p = modelMatrix * vec4(position, 1.); vY = p.y; gl_Position = projectionMatrix * viewMatrix * p; }', fragmentShader: 'varying float vY; uniform float uL, uG; void main(){ gl_FragColor = vec4(vY - uL, uG, 0., 1.); }' });
