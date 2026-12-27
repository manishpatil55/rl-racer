// Every sound is made here, from numbers: a V6 fired pulse by pulse, tyres, kerbs, wind, rain and the crowd.
const ENGINE = `
const FIRE=[0,90,240,330,480,570],CG=[1,.93,1.05,.96,1.03,.98],s=sampleRate,X=Math.exp,TAU=6.283185;
const sat=x=>x>3?1:x<-3?-1:x*(27+x*x)/(27+9*x*x);
registerProcessor('pu',class extends AudioWorkletProcessor{
static get parameterDescriptors(){return['rpm','thr','ers','cut'].map(name=>({name,defaultValue:name=='rpm'?4500:0,automationRate:'k-rate'}))}
constructor(){super();Object.assign(this,{th:0,i:0,r:4500,t:0,sp:5e4,a:[0,0],b:[0,0],h:[0,0],tt:0,l1:0,l2:0,x1:0,y1:0,p0:0,p1:0,hot:0,w:0,q:1,D:[0,1,2].map(()=>new Float32Array(1024)),L:[.0017*s|0,.00185*s|0,.0033*s|0]})}
rnd(){return(this.q=Math.imul(this.q,1664525)+1013904223|0)/2147483648}
process(_,out,q){const A=out[0][0],M=out[1][0],n=A.length,D=this.D,L=this.L;
this.r+=(q.rpm[0]-this.r)*.4;this.t+=(q.thr[0]-this.t)*.3;
const r=this.r,t=this.t,E=Math.abs(q.ers[0]),on=t*(1-q.cut[0]),d=r*6/s,W=38+22*t,da=X(-d/9),db=X(-d/W),fc=1-X(-TAU*(2200+4400*on)/s),dr=1.4+1.4*on,tb=.06*(this.sp/1e5)**2;
this.sp+=(45e3+6e4*on*Math.min(1,r/10500)-this.sp)*(on>.3?.008:.003);const f0=this.sp/60/s,f1=r/60*26.67/s;
for(let k=0;k<n;k++){const N=this.rnd();let sum=0;this.th+=d;for(let j=0;j<2;j++){this.a[j]*=da;this.b[j]*=db}
if(this.th>=FIRE[this.i]){const e=this.th-FIRE[this.i],j=this.i&1;let g=(.34+.66*on)*CG[this.i]*(1+.05*this.rnd());if(this.hot>0&&t<.1&&this.rnd()>.84)g+=1+.6*this.rnd();this.a[j]+=g*X(-e/9);this.b[j]+=g*X(-e/W);if(++this.i>5){this.i=0;this.th-=720}}
for(let j=0;j<2;j++){let x=(this.b[j]-this.a[j])*(1+(.25+.35*t)*N);this.h[j]+=.45*(D[j][this.w-L[j]&1023]-this.h[j]);D[j][this.w]=x+=.38*this.h[j];sum+=x}
this.tt+=.35*(D[2][this.w-L[2]&1023]-this.tt);const x=D[2][this.w]=sum-.42*this.tt;this.w=this.w+1&1023;this.l1+=fc*(x-this.l1);this.l2+=fc*(this.l1-this.l2);this.y1=this.l2-this.x1+.9955*this.y1;this.x1=this.l2;A[k]=.6*(sat(dr*this.y1+.25)-.2449);
this.p0=(this.p0+f0)%1;this.p1=(this.p1+f1)%1;M[k]=tb*(Math.sin(TAU*this.p0)+.3*N)+.05*E*Math.sin(TAU*this.p1)}
this.hot=t>.6?.7*s:Math.max(0,this.hot-n);return true}})`;

export function makeSound() {
  let ctx, out, parts = null, wanted = true, bad = false; const cars = [];
  const node = (make, set, to) => { const n = make; Object.entries(set).forEach(([k, v]) => { if (n[k] && n[k].setValueAtTime) n[k].value = v; else n[k] = v; }); if (to) n.connect(to); return n; };
  async function start() {
    if (ctx) { if (wanted && ctx.state !== 'running') ctx.resume(); return; } const AC = window.AudioContext || window.webkitAudioContext; if (!AC || !wanted) return; ctx = new AC();
    const limit = node(ctx.createDynamicsCompressor(), { threshold: -6, knee: 0, ratio: 20, attack: 0.002, release: 0.12 }, ctx.destination); out = node(ctx.createGain(), { gain: 0.42 }, limit); ctx.resume();
    try { await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([ENGINE], { type: 'text/javascript' }))); } catch (e) { bad = true; }
    const len = ctx.sampleRate * 3, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; const hiss = node(ctx.createBufferSource(), { buffer: buf, loop: true }); hiss.start();
    const band = (type, f, q) => { const g = node(ctx.createGain(), { gain: 0 }, out), b = node(ctx.createBiquadFilter(), { type, frequency: f, Q: q }, g); hiss.connect(b); return { g: g.gain, f: b.frequency }; };
    const squealGain = node(ctx.createGain(), { gain: 0 }, out), sq = node(ctx.createBiquadFilter(), { type: 'bandpass', frequency: 820, Q: 8 }, squealGain), so = node(ctx.createOscillator(), { type: 'sawtooth', frequency: 700 }, sq); so.start();
    const kg = node(ctx.createGain(), { gain: 0 }, out), kl = node(ctx.createBiquadFilter(), { type: 'lowpass', frequency: 420 }, kg), ko = node(ctx.createOscillator(), { type: 'square', frequency: 60 }, kl); ko.start();
    parts = { scrub: band('bandpass', 900, 0.7), wind: band('bandpass', 500, 0.5), dirt: band('lowpass', 420, 0.6), rain: band('highpass', 3800, 0.4), crowd: band('bandpass', 640, 0.6), squeal: { g: squealGain.gain, f: so.frequency, b: sq.frequency }, kerb: { g: kg.gain, f: ko.frequency } };
    for (let i = 0; i < 3; i++) cars.push(engine());
  }
  function engine() { const g = node(ctx.createGain(), { gain: 0 }), pan = ctx.createStereoPanner ? node(ctx.createStereoPanner(), { pan: 0 }, out) : out, low = node(ctx.createBiquadFilter(), { type: 'lowpass', frequency: 9000 }, g); g.connect(pan); const lag = node(ctx.createDelay(2), { delayTime: 0 }, low), eq = node(ctx.createBiquadFilter(), { type: 'peaking', frequency: 450, gain: 4, Q: 0.8 }, lag);
    if (!bad) { const n = new AudioWorkletNode(ctx, 'pu', { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [1, 1] }), w = node(ctx.createGain(), { gain: 1 }, lag); n.connect(eq, 0); n.connect(w, 1); const p = k => n.parameters.get(k); return { g: g.gain, pan: pan.pan, low: low.frequency, lag: lag.delayTime, whine: w.gain, set(r, t, e, c) { p('rpm').value = r; p('thr').value = t; p('ers').value = e; p('cut').value = c; } }; }
    const re = new Float32Array(32), im = new Float32Array(32); for (const [k, v] of [[1, 0.04], [2, 0.03], [3, 0.5], [6, 1], [9, 0.35], [12, 0.08], [15, 0.2], [18, 0.14], [21, 0.06], [24, 0.2], [30, 0.11]]) im[k] = v; const o = ctx.createOscillator(), v = node(ctx.createGain(), { gain: 0.3 }, eq); o.setPeriodicWave(ctx.createPeriodicWave(re, im)); o.connect(v); o.start(); return { g: g.gain, pan: pan.pan, low: low.frequency, lag: lag.delayTime, whine: { value: 0 }, set(r, t, e, c) { o.frequency.value = r / 120; v.gain.value = (0.1 + 0.3 * t) * (1 - c); } }; }
  const ease = (p, v, k = 0.25) => { p.value += (v - p.value) * k; };
  document.addEventListener('visibilitychange', () => { if (ctx) document.hidden ? ctx.suspend() : wanted && ctx.resume(); });
  return {
    start, get on() { return wanted; }, set(v) { wanted = v; if (ctx) v ? ctx.resume() : ctx.suspend(); else if (v) start(); },
    /** engines: up to three of {rpm, thr, ers, cut, dist, pan, inside}; me: what the car under the camera is doing. */
    update(engines, me, quiet) {
      if (!parts || ctx.state !== 'running') return; const m = quiet ? 0 : 1; cars.forEach((n, i) => { const e = engines[i]; if (!e || !m) { ease(n.g, 0); return; } const far = Math.max(8, e.dist); ease(n.g, (e.inside ? 0.85 : 7.5 / far)); ease(n.low, e.inside ? 7500 : Math.max(500, 15000 / (1 + e.dist / 70))); ease(n.pan, e.pan || 0); ease(n.lag, e.inside ? 0 : Math.min(1.8, e.dist / 343), 0.35); n.whine.value = e.dist < 40 ? 1 : 0.2; n.set(Math.max(3800, e.rpm), e.thr, e.ers || 0, e.cut || 0); });
      const v = me.v || 0, u = Math.max(0, Math.min(1, ((me.slip || 0) - 0.95) / 0.9)) * (v > 6 ? 1 : 0); ease(parts.scrub.g, m * 0.22 * u); ease(parts.squeal.g, m * 0.05 * u * u * (1 - (me.wet || 0))); parts.squeal.f.value = 650 + 320 * u + Math.random() * 25; parts.squeal.b.value = 800 + 300 * u;
      ease(parts.wind.g, m * 0.34 * Math.pow(v / 90, 2.6)); parts.wind.f.value = 300 + 9 * v; ease(parts.dirt.g, m * (me.dirt ? Math.min(0.7, v / 40) : 0)); ease(parts.kerb.g, m * (me.kerb ? 0.13 : 0)); parts.kerb.f.value = Math.max(20, v / 0.6); ease(parts.rain.g, m * 0.10 * (me.rain || 0), 0.05); ease(parts.crowd.g, m * 0.10 * (me.crowd || 0) * (0.8 + 0.4 * Math.random()), 0.04);
    },
    beep(f = 660, d = 0.12, vol = 0.12) { if (!ctx || ctx.state !== 'running') return; const g = node(ctx.createGain(), { gain: vol }, out), o = node(ctx.createOscillator(), { frequency: f, type: 'triangle' }, g); g.gain.setTargetAtTime(0, ctx.currentTime + d, 0.03); o.start(); o.stop(ctx.currentTime + d + 0.25); },
    thud(k = 1) { if (!parts || ctx.state !== 'running') return; const g = node(ctx.createGain(), { gain: Math.min(0.9, 0.2 + k * 0.05) }, out), o = node(ctx.createOscillator(), { frequency: 90, type: 'sine' }, g); o.frequency.exponentialRampToValueAtTime(32, ctx.currentTime + 0.25); g.gain.setTargetAtTime(0, ctx.currentTime + 0.05, 0.08); o.start(); o.stop(ctx.currentTime + 0.6); },
  };
}
