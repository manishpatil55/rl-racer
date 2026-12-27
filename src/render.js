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

export function makePicture(canvas, { calm = false } = {}) {
  const R = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  R.outputEncoding = THREE.sRGBEncoding; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.physicallyCorrectLights = false; R.autoClear = true;
  const two = R.capabilities.isWebGL2, half = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null), flatScene = new THREE.Scene(), flatCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; flatScene.add(quad);
  const blur = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: { tC: { value: null }, tD: { value: null }, uRe: { value: new THREE.Matrix4() }, uAmount: { value: 0.5 }, uReach: { value: 0.045 } }, vertexShader: VERT, fragmentShader: `
    varying vec2 vUv; uniform sampler2D tC, tD; uniform mat4 uRe; uniform float uAmount, uReach;
    void main(){ vec4 c = texture2D(tC, vUv), p = uRe * vec4(vec3(vUv, texture2D(tD, vUv).x) * 2. - 1., 1.);
      vec2 v = (vUv - (p.xy / p.w * .5 + .5)) * uAmount * c.a; v *= min(1., uReach / max(length(v), 1e-5)); if (dot(v, v) < 3e-7) { gl_FragColor = vec4(c.rgb, 1.); return; }
      float j = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .005837)))); vec4 s = vec4(c.rgb, 1.);
      for (int i = 0; i < 9; i++) { vec4 t = texture2D(tC, vUv + v * ((float(i) + j) / 9. - .5)); s += vec4(min(t.rgb, vec3(40.)), 1.) * t.a; }
      gl_FragColor = vec4(s.rgb / s.a, 1.); }` });
  const finish = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tC: { value: null }, uDim: { value: 0 }, uCool: { value: 0 }, uTime: { value: 0 } }, vertexShader: VERT, fragmentShader: `
    varying vec2 vUv; uniform sampler2D tC; uniform float uDim, uCool, uTime;
    void main(){ vec2 e = vUv - .5; vec3 c = texture2D(tC, vUv).rgb; c *= 1. - .42 * dot(e, e); gl_FragColor = vec4(c, 1.);
      #include <tonemapping_fragment>
      vec3 g = gl_FragColor.rgb; float l = dot(g, vec3(.2126, .7152, .0722)); g = mix(vec3(l), g, 1.22 - .3 * uCool);
      g += mix(vec3(-.004, .002, .012), vec3(.012, .004, -.010), smoothstep(.05, .6, l)) * (1. - uCool); g = mix(g, g * vec3(.93, .99, 1.07), uCool); gl_FragColor = vec4(g * (1. - uDim), 1.);
      #include <encodings_fragment>
      gl_FragColor.rgb += (fract(52.9829 * fract(dot(gl_FragCoord.xy + uTime, vec2(.06711, .005837)))) - .5) / 255.; }` });
  let S, A, bloom, w = 0, h = 0, scale = 1, slow = 0, quick = 0, last = 0, exposure = 1, rush = 0;
  const free = () => { if (S) { S.depthTexture && S.depthTexture.dispose(); S.dispose(); A.dispose(); } };
  function size(force) {
    const cw = canvas.clientWidth || innerWidth, ch = canvas.clientHeight || innerHeight, r = Math.min(devicePixelRatio || 1, Math.sqrt(2.3e6 / (cw * ch))) * scale, W = Math.max(2, Math.round(cw * r)), H = Math.max(2, Math.round(ch * r));
    if (!force && W === w && H === h) return false; w = W; h = H; free(); R.setPixelRatio(1); R.setSize(w, h, false);
    S = two ? new THREE.WebGLMultisampleRenderTarget(w, h, half) : new THREE.WebGLRenderTarget(w, h, half); S.depthTexture = new THREE.DepthTexture(w, h, two ? THREE.UnsignedIntType : THREE.UnsignedShortType);
    A = new THREE.WebGLRenderTarget(w, h, { ...half, depthBuffer: false });
    if (!bloom) { bloom = new THREE.UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.28, 0.6, 1); [bloom.renderTargetBright, ...bloom.renderTargetsHorizontal, ...bloom.renderTargetsVertical].forEach(q => { q.texture.type = THREE.HalfFloatType; }); }
    bloom.setSize(w / 2, h / 2); return true;
  }
  const before = new THREE.Matrix4(), now = new THREE.Matrix4(), inv = new THREE.Matrix4(); let known = false;
  const show = (m, target) => { quad.material = m; R.setRenderTarget(target); R.render(flatScene, flatCam); };
  return {
    R, bloomBy(v) { if (bloom) bloom.strength = v; }, set exposure(v) { exposure = v; }, set calm(v) { calm = v; }, /** 0 at walking pace, 1 flat out: the shutter stays open longer. */ set rush(v) { rush = v; }, cut() { known = false; }, get pixels() { return `${w}x${h}`; }, /** 1 when frames come easily, 0 when the picture is already as small as it goes. */ get room() { return (scale - 0.55) / 0.45; }, grade(cool, dim) { finish.uniforms.uCool.value = cool; finish.uniforms.uDim.value = dim; }, resize: () => size(false),
    /** Build every shader and pipeline now, with the settings draw() uses, so nothing has to be built in the middle of a corner. */
    prepare(scene, cam) { size(false); const held = [], tone = R.toneMapping, was = R.getRenderTarget(); scene.traverse(o => { if (o.material && o.geometry) { held.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; } }); R.toneMapping = THREE.NoToneMapping; R.setRenderTarget(S); R.compile(scene, cam); R.shadowMap.needsUpdate = true; R.render(scene, cam); for (const [o, v, f] of held) { o.visible = v; o.frustumCulled = f; } R.toneMapping = tone; R.setRenderTarget(was); known = false; },
    draw(scene, cam, ms) {
      if (size(false)) known = false; if (cam.aspect !== w / h) { cam.aspect = w / h; cam.updateProjectionMatrix(); }
      cam.updateMatrixWorld(); now.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse.copy(cam.matrixWorld).invert());
      R.toneMapping = THREE.NoToneMapping; R.shadowMap.needsUpdate = true; R.setRenderTarget(S); R.render(scene, cam); let src = S;
      const shadows = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false; R.shadowMap.needsUpdate = false;
      if (!calm && known) { blur.uniforms.tC.value = S.texture; blur.uniforms.tD.value = S.depthTexture; blur.uniforms.uRe.value.multiplyMatrices(before, inv.copy(now).invert()); blur.uniforms.uAmount.value = Math.min(0.95, (0.35 + 0.5 * rush) * 16.7 / Math.max(ms, 6)); blur.uniforms.uReach.value = 0.045 + 0.05 * rush; show(blur, A); src = A; }
      before.copy(now); known = true; bloom.render(R, null, src, 0, false);
      R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = exposure; finish.uniforms.tC.value = src.texture; finish.uniforms.uTime.value = (finish.uniforms.uTime.value + 7.3) % 97; show(finish, null); R.shadowMap.autoUpdate = shadows;
      // Frame-time governor: drop resolution when frames run long, win it back when there is room.
      if (ms > 21) { slow++; quick = 0; } else if (ms < 17.6) { quick++; slow = Math.max(0, slow - 1); } last++;
      if (last > 90 && slow > 40 && scale > 0.55) { scale = Math.max(0.55, scale * 0.86); slow = quick = last = 0; } else if (last > 900 && quick > 850 && scale < 1) { scale = Math.min(1, scale * 1.08); slow = quick = last = 0; }
    },
  };
}
