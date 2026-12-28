// The picture: high dynamic range with 4x antialiasing, camera motion blur, glow, film tone and a frame-time governor.
// Uses three.js r128 (global THREE) with its Sky, CopyShader, LuminosityHighPassShader, Pass and UnrealBloomPass scripts.

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
/** Heights thin the haze out, and it glows towards the sun. Must run before any material is compiled. */
export function installHaze() {
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogRay;\n#endif'; C.fog_vertex = '#ifdef USE_FOG\n vFogRay = mvPosition.xyz * mat3(viewMatrix);\n#endif';
  C.fog_pars_fragment = '#ifdef USE_FOG\n uniform vec3 fogColor; varying vec3 vFogRay; uniform float fogDensity; uniform float fogNear; uniform float fogFar;\n#endif';
  C.fog_fragment = `#ifdef USE_FOG
    float fd = length(vFogRay); vec3 fr = vFogRay / max(fd, 1e-3); float worldY = cameraPosition.y + vFogRay.y;
    float ff = 1. - exp(-fogDensity * fd * exp(-max(worldY - ${'HAZE_BASE'}, 0.) * .010));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, clamp(ff, 0., 1.));
  #endif`.replace('HAZE_BASE', '20.');
}

/** How much picture to draw. px: most pixels; edges: 4x antialiasing by the graphics chip, or a cheap smoothing pass; blur: samples in the camera blur; shafts: light through the trees; fringe: colour split at the lens edge. */
export const LEVELS = {
  performance: { name: 'Performance', px: 1.05e6, edges: false, blur: 0, shafts: 0, fringe: 0, shadow: 1024, grass: 0.3, sky: 5 },
  balanced: { name: 'Balanced', px: 1.8e6, edges: false, blur: 7, shafts: 0, fringe: 0, shadow: 2048, grass: 0.75, sky: 4 },
  cinematic: { name: 'Cinematic', px: 2.6e6, edges: true, blur: 11, shafts: 1, fringe: 1, shadow: 2048, grass: 1, sky: 3 },
};
const STEPS = [1, 0.86, 0.74, 0.64, 0.55];
/**
 * Keeps frames on time. It shrinks the picture a step within a few late frames, and only grows it again after a long clean run.
 * If growing made frames late, it waits twice as long before trying again.
 */
export class Governor {
  constructor() { this.step = 0; this.late = 0; this.good = 0; this.rest = 0; this.wait = 600; this.grew = 1e9; this.sunk = 0; }
  get scale() { return STEPS[this.step]; }
  /** ms: time since the last frame; goal: the time a frame may take. True when the size should change. */
  look(ms, goal) {
    this.grew++; if (this.rest > 0) { this.rest--; return false; } if (ms > 150) return false; // the page was asleep, not slow
    const slow = ms > goal * 1.3; this.late += ((slow ? 1 : 0) - this.late) / 24; this.good = slow ? Math.max(0, this.good - 40) : this.good + 1;
    if (this.late > 0.3) { this.late = 0; this.good = 0; this.rest = 20; if (this.grew < 400) { this.wait = Math.min(9600, this.wait * 2); this.grew = 1e9; } if (this.step === STEPS.length - 1) { this.sunk++; return false; } this.step++; return true; }
    if (this.good > this.wait && this.step > 0) { this.step--; this.good = 0; this.grew = 0; this.rest = 20; return true; } return false;
  }
}

export function makePicture(canvas, { calm = false } = {}) {
  const R = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }), gl = R.getContext(), clockGl = R.capabilities.isWebGL2 && gl.getExtension('EXT_disjoint_timer_query_webgl2');
  R.outputEncoding = THREE.sRGBEncoding; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.physicallyCorrectLights = false; R.autoClear = true; R.info.autoReset = false;
  const two = R.capabilities.isWebGL2, half = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null), flatScene = new THREE.Scene(), flatCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; flatScene.add(quad);
  const blur = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, defines: { TAPS: 9 }, uniforms: { tC: { value: null }, tD: { value: null }, uRe: { value: new THREE.Matrix4() }, uAmount: { value: 0.5 }, uReach: { value: 0.045 } }, vertexShader: VERT, fragmentShader: `
    varying vec2 vUv; uniform sampler2D tC, tD; uniform mat4 uRe; uniform float uAmount, uReach;
    void main(){ vec4 c = texture2D(tC, vUv), p = uRe * vec4(vec3(vUv, texture2D(tD, vUv).x) * 2. - 1., 1.);
      vec2 v = (vUv - (p.xy / p.w * .5 + .5)) * uAmount * c.a; v *= min(1., uReach / max(length(v), 1e-5)); if (dot(v, v) < 3e-7) { gl_FragColor = vec4(c.rgb, 1.); return; }
      float j = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .005837)))); vec4 s = vec4(c.rgb, 1.);
      for (int i = 0; i < TAPS; i++) { vec4 t = texture2D(tC, vUv + v * ((float(i) + j) / float(TAPS) - .5)); s += vec4(min(t.rgb, vec3(40.)), 1.) * t.a; }
      gl_FragColor = vec4(s.rgb / s.a, 1.); }` });
  // Light shafts: smear what is brighter than white away from the sun, at a sixteenth of the pixels.
  const shaft = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: { tC: { value: null }, uAt: { value: new THREE.Vector2() }, uTall: { value: 1 } }, vertexShader: VERT, fragmentShader: `
    varying vec2 vUv; uniform sampler2D tC; uniform vec2 uAt; uniform float uTall;
    void main(){ vec2 d = (uAt - vUv) * .72; float j = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .005837)))), w = 1.; vec3 s = vec3(0.);
      for (int i = 0; i < 20; i++) { s += min(texture2D(tC, vUv + d * (float(i) + j) / 20.).rgb, vec3(6.)) * w; w *= .93; }
      vec2 q = (uAt - vUv) * vec2(1., uTall); gl_FragColor = vec4(s / 20. * exp(-dot(q, q) * 3.2), 1.); }` });
  const finish = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tC: { value: null }, tS: { value: null }, uShaft: { value: 0 }, uFringe: { value: 0 }, uSmooth: { value: 0 }, uPix: { value: new THREE.Vector2() }, uDim: { value: 0 }, uCool: { value: 0 }, uTime: { value: 0 } }, vertexShader: VERT, fragmentShader: `
    varying vec2 vUv; uniform sampler2D tC, tS; uniform float uDim, uCool, uTime, uShaft, uFringe, uSmooth; uniform vec2 uPix;
    float lum(vec3 c){ return sqrt(dot(c, vec3(.3, .59, .11)) / (1. + dot(c, vec3(.3, .59, .11)))); }
    // Finds edges by brightness and blends along them: what the graphics chip's own smoothing would do, for a tenth of the work.
    vec3 smoothed(vec3 m){ vec2 p = uPix; vec3 a = texture2D(tC, vUv + p * vec2(-1., -1.)).rgb, b = texture2D(tC, vUv + p * vec2(1., -1.)).rgb, c = texture2D(tC, vUv + p * vec2(-1., 1.)).rgb, d = texture2D(tC, vUv + p).rgb;
      float la = lum(a), lb = lum(b), lc = lum(c), ld = lum(d), lm = lum(m), lo = min(lm, min(min(la, lb), min(lc, ld))), hi = max(lm, max(max(la, lb), max(lc, ld))); if (hi - lo < max(.035, hi * .11)) return m;
      vec2 g = vec2(-((la + lb) - (lc + ld)), (la + lc) - (lb + ld)); float k = 1. / (min(abs(g.x), abs(g.y)) + max((la + lb + lc + ld) * .03, .008)); g = clamp(g * k, -7., 7.) * p;
      vec3 q = .5 * (texture2D(tC, vUv - g * .1667).rgb + texture2D(tC, vUv + g * .1667).rgb), r = q * .5 + .25 * (texture2D(tC, vUv - g * .5).rgb + texture2D(tC, vUv + g * .5).rgb); float lr = lum(r); return lr < lo || lr > hi ? q : r; }
    void main(){ vec2 e = vUv - .5; vec3 c = texture2D(tC, vUv).rgb; if (uSmooth > .5) c = smoothed(c);
      if (uFringe > 0.) { vec2 o = e * dot(e, e) * uFringe; c.r = texture2D(tC, vUv - o).r; c.b = texture2D(tC, vUv + o).b; }
      if (uShaft > 0.) c += texture2D(tS, vUv).rgb * uShaft; c *= 1. - .42 * dot(e, e); gl_FragColor = vec4(c, 1.);
      #include <tonemapping_fragment>
      vec3 g = gl_FragColor.rgb; float l = dot(g, vec3(.2126, .7152, .0722)); g = mix(vec3(l), g, 1.22 - .3 * uCool);
      g += mix(vec3(-.004, .002, .012), vec3(.012, .004, -.010), smoothstep(.05, .6, l)) * (1. - uCool); g = mix(g, g * vec3(.93, .99, 1.07), uCool); gl_FragColor = vec4(g * (1. - uDim), 1.);
      #include <encodings_fragment>
      gl_FragColor.rgb += (fract(52.9829 * fract(dot(gl_FragCoord.xy + uTime, vec2(.06711, .005837)))) - .5) / 255.; }` });
  let S, A, T, bloom, w = 0, h = 0, exposure = 1, rush = 0, level = LEVELS.balanced, id = 'balanced', wish = 'auto', goal = 1000 / 60, count = 0; const gov = new Governor(), asked = [], stats = { cpu: 0, gpu: 0, calls: 0, tris: 0 };
  const free = () => { if (S) { S.depthTexture && S.depthTexture.dispose(); S.dispose(); if (A) A.dispose(); if (T) T.dispose(); } S = A = T = null; };
  function size(force) {
    const cw = canvas.clientWidth || innerWidth, ch = canvas.clientHeight || innerHeight, r = Math.min(devicePixelRatio || 1, Math.sqrt(level.px / (cw * ch))) * gov.scale, W = Math.max(2, Math.round(cw * r)), H = Math.max(2, Math.round(ch * r));
    if (!force && W === w && H === h) return false; w = W; h = H; free(); R.setPixelRatio(1); R.setSize(w, h, false); const blurs = level.blur > 0;
    S = two && level.edges ? new THREE.WebGLMultisampleRenderTarget(w, h, half) : new THREE.WebGLRenderTarget(w, h, half); if (blurs) { S.depthTexture = new THREE.DepthTexture(w, h, two ? THREE.UnsignedIntType : THREE.UnsignedShortType); A = new THREE.WebGLRenderTarget(w, h, { ...half, depthBuffer: false }); }
    if (level.shafts) T = new THREE.WebGLRenderTarget(Math.ceil(w / 4), Math.ceil(h / 4), { ...half, depthBuffer: false });
    if (!bloom) { bloom = new THREE.UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.28, 0.6, 1); [bloom.renderTargetBright, ...bloom.renderTargetsHorizontal, ...bloom.renderTargetsVertical].forEach(q => { q.texture.type = THREE.HalfFloatType; }); }
    bloom.setSize(w / 2, h / 2); finish.uniforms.uPix.value.set(1 / w, 1 / h); return true;
  }
  /** auto starts at Balanced and drops to Performance for good if even the smallest picture can't keep up. */
  function choose(k) { const was = id; id = k === 'auto' ? (wish === 'auto' && id === 'performance' ? id : 'balanced') : k; wish = k; level = LEVELS[id]; if (level.blur && blur.defines.TAPS !== level.blur) { blur.defines.TAPS = level.blur; blur.needsUpdate = true; } if (was !== id || !S) { gov.step = 0; gov.late = gov.good = 0; gov.rest = 40; if (w) size(true); known = false; } }
  const before = new THREE.Matrix4(), now = new THREE.Matrix4(), inv = new THREE.Matrix4(), sunAt = new THREE.Vector3(), front = new THREE.Vector3(); let known = false;
  const show = (m, target) => { quad.material = m; R.setRenderTarget(target); R.render(flatScene, flatCam); };
  /** Time on the graphics chip, asked for now and read when it is ready, a few frames later. */
  function heard() { while (asked.length) { const q = asked[0]; if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) return; const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; if (!gl.getParameter(clockGl.GPU_DISJOINT_EXT) && ms < 500) stats.gpu = stats.gpu ? stats.gpu + (ms - stats.gpu) * 0.3 : ms; gl.deleteQuery(asked.shift()); } }
  return {
    R, stats, bloomBy(v) { if (bloom) bloom.strength = v; }, set exposure(v) { exposure = v; }, set calm(v) { calm = v; }, /** 0 at walking pace, 1 flat out: the shutter stays open longer. */ set rush(v) { rush = v; }, cut() { known = false; }, get pixels() { return `${w}x${h}`; }, /** How much grass to draw: 1 for all of it, less for lighter settings or when frames run late. */ get room() { return level.grass * (gov.scale - 0.55) / 0.45; }, grade(cool, dim) { finish.uniforms.uCool.value = cool; finish.uniforms.uDim.value = dim; }, resize: () => size(false),
    get level() { return id; }, get plan() { return level; }, choose, /** The frame rate to hold, or 0 for whatever the screen does. */ set aim(fps) { goal = 1000 / (fps || 60); }, get scale() { return gov.scale; }, gov,
    /** Build every shader and pipeline now, with the settings draw() uses, so nothing has to be built in the middle of a corner. */
    prepare(scene, cam) { size(false); const held = [], tone = R.toneMapping, was = R.getRenderTarget(); scene.traverse(o => { if (o.material && o.geometry) { held.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; } }); R.toneMapping = THREE.NoToneMapping; if (scene.userData.before) scene.userData.before(R, cam, w, h, level); R.setRenderTarget(S); R.compile(scene, cam); R.shadowMap.needsUpdate = true; R.render(scene, cam); for (const [o, v, f] of held) { o.visible = v; o.frustumCulled = f; } R.toneMapping = tone; R.setRenderTarget(was); known = false; },
    draw(scene, cam, ms) {
      if (size(false)) known = false; if (cam.aspect !== w / h) { cam.aspect = w / h; cam.updateProjectionMatrix(); } R.info.reset(); let q = null; if (clockGl) { heard(); if (count++ % 6 === 0 && asked.length < 4) { q = gl.createQuery(); gl.beginQuery(clockGl.TIME_ELAPSED_EXT, q); } }
      cam.updateMatrixWorld(); now.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse.copy(cam.matrixWorld).invert()); const { before: first, sun } = scene.userData;
      R.toneMapping = THREE.NoToneMapping; if (first) first(R, cam, w, h, level); R.shadowMap.needsUpdate = true; R.setRenderTarget(S); R.render(scene, cam); let src = S;
      const shadows = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false; R.shadowMap.needsUpdate = false;
      if (level.blur && !calm && known) { blur.uniforms.tC.value = S.texture; blur.uniforms.tD.value = S.depthTexture; blur.uniforms.uRe.value.multiplyMatrices(before, inv.copy(now).invert()); blur.uniforms.uAmount.value = Math.min(0.95, (0.35 + 0.5 * rush) * 16.7 / Math.max(ms, 6)); blur.uniforms.uReach.value = 0.045 + 0.05 * rush; show(blur, A); src = A; }
      before.copy(now); known = true; bloom.render(R, null, src, 0, false); let shine = 0;
      if (T && sun) { cam.getWorldDirection(front); const facing = front.dot(sun.dir); if (facing > 0.15 && sun.power > 0.02) { sunAt.copy(cam.position).addScaledVector(sun.dir, 1000).applyMatrix4(now); shaft.uniforms.uAt.value.set(sunAt.x * 0.5 + 0.5, sunAt.y * 0.5 + 0.5); shaft.uniforms.uTall.value = h / w; shaft.uniforms.tC.value = bloom.renderTargetBright.texture; show(shaft, T); finish.uniforms.tS.value = T.texture; shine = sun.power * Math.min(1, (facing - 0.15) * 3); } }
      R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = exposure; const f = finish.uniforms; f.tC.value = src.texture; f.uShaft.value = shine; f.uSmooth.value = level.edges && two ? 0 : 1; f.uFringe.value = calm ? 0 : level.fringe * (0.006 + 0.012 * rush); f.uTime.value = (f.uTime.value + 7.3) % 97; show(finish, null); R.shadowMap.autoUpdate = shadows;
      if (q) { gl.endQuery(clockGl.TIME_ELAPSED_EXT); asked.push(q); } stats.calls = R.info.render.calls; stats.tris = R.info.render.triangles;
      if (gov.look(ms, goal) && size(false)) known = false; if (gov.sunk > 1 && wish === 'auto' && id === 'balanced') { gov.sunk = 0; id = 'performance'; level = LEVELS.performance; gov.step = 0; gov.rest = 40; size(true); known = false; }
    },
  };
}
