// The page: connects the circuit, the worker, the charts and the lessons.
import * as everythingElse from './core.js';

const $ = id => document.getElementById(id);
const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
const press = (el, on) => el.setAttribute('aria-pressed', String(!!on));
const secs = s => s.toFixed(1) + ' s';

// ---------------------------------------------------------------- saved things

const KEY = 'rl-racer';
const saved = { missions: [], cars: [], last: null };
try { Object.assign(saved, JSON.parse(localStorage.getItem(KEY)) || {}); } catch {}
if (!Array.isArray(saved.missions)) saved.missions = [];
if (!Array.isArray(saved.cars)) saved.cars = [];
function keep() { try { localStorage.setItem(KEY, JSON.stringify(saved)); return true; } catch { return false; } }

// ---------------------------------------------------------------- state

const S = {
  mode: 'watch',            // watch, draw or race
  track: null, roadName: 'Snake',
  rules: { ...RULES }, draft: { ...RULES }, guess: null,
  gens: [], view: null,     // view: index of an older brain being watched, or null for the newest
  practised: new Set(), stranger: false, mark: null,
  running: false, pace: 1, school: false, epoch: 0,
  crowd: null, puffs: [], schoolRoad: null, done: 0,
  sensors: true, showCrowd: true, hopes: false,
};
let book = new Notebook();
const notes = [];

const latest = () => S.gens[S.gens.length - 1] || null;
const watched = () => (S.view === null ? latest() : S.gens[S.view]) || null;
function fastest() {
  let best = null;
  for (const g of S.gens) if (g.road === S.track.id && g.exam.lapTime && !g.exam.crashed && (!best || g.exam.lapTime < best.exam.lapTime)) best = g;
  return best;
}

// ---------------------------------------------------------------- the worker

let worker = null;
try {
  worker = new Worker(URL.createObjectURL(new Blob([$('shared').textContent, $('worker').textContent], { type: 'text/javascript' })));
  worker.onmessage = ({ data: m }) => {
    if (m.epoch !== S.epoch) return;
    if (m.type === 'cars') {
      const now = performance.now();
      S.crowd = { was: S.crowd ? S.crowd.at : m.at, at: m.at, from: S.crowd ? S.crowd.time : now, time: now };
      S.done = m.done;
      if (!S.schoolRoad && S.mode === 'watch') for (let i = 0; i < m.wrecks.length; i += 2) S.puffs.push({ x: m.wrecks[i], y: m.wrecks[i + 1], t: now });
      if (S.puffs.length > 160) S.puffs.splice(0, S.puffs.length - 160);
      sayPhase();
    }
    if (m.type === 'road') { S.schoolRoad = m.school ? m : null; S.crowd = null; $('schoolBox').hidden = !S.schoolRoad; }
    if (m.type === 'study') { S.done = 1; sayPhase('studying what happened'); }
    if (m.type === 'gen') learned(m.gen);
  };
  worker.onerror = () => broken();
} catch { broken(); }
function broken() { $('phase').textContent = 'This browser blocked the learning code. Try a recent Chrome, Safari or Firefox.'; }
const tell = msg => worker && worker.postMessage(msg);

function sayPhase(what = 'practising') {
  const next = (latest() ? latest().round : 0) + 1;
  $('phase').textContent = S.running ? `Round ${next}: ${what}` : S.gens.length ? `Paused after round ${next - 1}` : 'Not started';
  $('phaseBar').style.width = `${(S.running ? S.done : 0) * 100}%`;
}

function run(on) {
  if (on && S.mode !== 'watch') return;
  S.running = on;
  if (on) {
    $('hello').hidden = true;
    if (!S.school) S.practised.add(S.track.id);
    S.stranger = false;
  } else { S.crowd = null; remember(); }
  tell({ do: 'run', on });
  $('run').textContent = on ? 'Pause' : S.gens.length ? 'Keep learning' : 'Start learning';
  sayPhase();
}

/** A blank brain, or a saved one, on the current road. */
function newCar_(car = null) {
  S.epoch++; S.gens = []; S.view = null; S.crowd = null; S.puffs = []; S.done = 0; S.mark = null;
  book = Object.assign(new Notebook(), { told: book.told });
  tell({ do: 'new', epoch: S.epoch, track: S.track, rules: S.rules, seed: Math.floor(Math.random() * 1e9), car });
  if (car) S.gens.push(genFrom(car));
  else S.practised = new Set();
  driver.gen = null; restart(); refresh();
}

function genFrom(car) {
  const actor = Float32Array.from(car.actor);
  return { round: car.round, loaded: true, road: S.track.id, roadName: S.roadName, actor, critic: Float32Array.from(car.critic), spread: car.spread,
    exam: exam(S.track, netFrom('actor', actor), S.rules), report: { decisions: car.decisions, choices: 1, crashes: 0, metresPerSec: 0, straight: 0, bend: 0, spread: car.spread.map(Math.exp) } };
}

function learned(gen) {
  Object.assign(gen, { road: S.track.id, roadName: S.roadName, mark: S.mark });
  S.mark = null;
  S.gens.push(gen);
  if (S.gens.length > 700) { S.gens = S.gens.filter((g, i) => i % 2 || i > 400 || g.mark); if (S.view !== null) S.view = Math.min(S.gens.length - 1, S.view >> 1); }
  if (gen.exam.laps >= 1) finishMission('lap');
  for (const n of book.watch(gen, { rules: S.rules, guess: S.guess })) {
    if (!n.silent) addNote(n);
    if (n.habit === 'park' && S.rules.progress > 0) finishMission('park');
    if (n.right && !sameRules(S.rules, RULES)) finishMission('guess');
  }
  if (gen.round % 5 === 0) remember();
  refresh();
}

function remember() {
  const g = latest();
  saved.last = { road: packRoad(S.track), roadName: S.roadName, rules: S.rules, car: g ? pack(g) : null, practised: [...S.practised] };
  keep();
}

// ---------------------------------------------------------------- roads

for (const name of Object.keys(ROADS)) $('road').append(make('option', { value: name, textContent: name }));
$('road').append(make('option', { value: '?', textContent: 'Surprise me' }), make('option', { value: 'own', textContent: 'Your road', hidden: true }));
const readyMade = name => makeTrack(roundOff(ROADS[name])).track;

function setRoad(track, name) {
  const trained = S.gens.length > 0, could = S.gens.some(g => g.exam.laps >= 1);
  if (S.running) run(false);
  S.track = track; S.roadName = name; S.crowd = null; S.puffs = []; S.schoolRoad = null; $('schoolBox').hidden = true;
  $('road').value = ROADS[name] ? name : name === 'Your road' ? 'own' : '?';
  $('road').querySelector('[value=own]').hidden = name !== 'Your road';
  ground = null;
  if (!trained) { newCar_(); remember(); return; }
  S.epoch++; S.mark = 'new road'; S.view = null;
  book.clear();
  tell({ do: 'track', epoch: S.epoch, track });
  // Same brains, new road: see what the newest one makes of it.
  const g = latest();
  g.exam = exam(track, netFrom('actor', g.actor), S.rules); g.road = track.id; g.roadName = name;
  S.stranger = could && !S.practised.has(track.id);
  $('run').textContent = 'Practise here';
  driver.gen = null; restart(); refresh(); remember();
}
$('road').onchange = e => {
  if (S.mode !== 'watch') leaveDraw();
  const name = e.target.value;
  if (name === '?') setRoad(surpriseRoad(makeRng(Date.now())), 'Surprise');
  else if (ROADS[name]) setRoad(readyMade(name), name);
};

// Drawing your own
let chalk = [];
function enterDraw() {
  if (S.mode === 'race') return;
  if (S.running) run(false);
  S.mode = 'draw'; chalk = []; ground = null;
  $('hello').hidden = true; $('sketch').hidden = false;
  $('sketchTitle').textContent = 'Draw a loop on the grass';
  $('sketchText').textContent = 'Press, drag all the way round and let go. It can cross itself like a figure eight.';
  document.querySelector('.stage').classList.add('drawing');
}
function leaveDraw() {
  S.mode = 'watch'; ground = null; $('sketch').hidden = true;
  document.querySelector('.stage').classList.remove('drawing');
}
$('draw').onclick = $('helloDraw').onclick = enterDraw;
$('sketchCancel').onclick = leaveDraw;
const canvas = $('circuit'), pen = canvas.getContext('2d');
const spot = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left - view.ox) / view.s, (e.clientY - r.top - view.oy) / view.s]; };
canvas.onpointerdown = e => { if (S.mode !== 'draw') return; canvas.setPointerCapture(e.pointerId); chalk = [spot(e)]; $('sketch').style.opacity = 0; };
canvas.onpointermove = e => { if (S.mode === 'draw' && chalk.length && canvas.hasPointerCapture(e.pointerId)) chalk.push(spot(e)); };
canvas.onpointerup = canvas.onpointercancel = e => {
  if (S.mode !== 'draw' || !chalk.length) return;
  $('sketch').style.opacity = 1;
  const r = makeTrack(chalk);
  if (r.ok && e.type === 'pointerup') { leaveDraw(); setRoad(r.track, 'Your road'); }
  else { chalk = []; $('sketchTitle').textContent = 'That one won\u2019t work'; $('sketchText').textContent = r.reason || 'The drawing was interrupted. Try again.'; }
};

// ---------------------------------------------------------------- the yellow car: newest brain, driving solo

const racer = () => ({ car: null, px: 0, py: 0, ph: 0, net: null, gen: null, act: [0, 0], n: 0, still: 0, wait: 0, obs: new Float32Array(OBS_SIZE) });
const driver = racer();

function mount(d, gen) { d.gen = gen; d.net = gen ? netFrom('actor', gen.actor) : null; if (d === driver) stale.hopes = true; }
function snap(d) { d.px = d.car.x; d.py = d.car.y; d.ph = d.car.h; }
function think(d) {
  if (d.net && d.n++ % DECIDE_EVERY === 0) { const o = d.net.forward(sense(S.track, d.car, d.obs)); d.act = [o[0], o[1]]; }
}
function restart() {
  driver.car = newCar(S.track); snap(driver);
  Object.assign(driver, { n: 0, still: 0, wait: 0, act: [0, 0] });
  if (watched() !== driver.gen) mount(driver, watched());
}

function soloStep() {
  const d = driver;
  if (!d.gen) { if (watched()) restart(); return; }
  if (d.wait > 0) { d.wait -= PHYS_DT; if (d.wait <= 0) restart(); return; }
  snap(d); think(d); stepCar(S.track, d.car, d.act[0], d.act[1]);
  d.still = d.car.v < 8 ? d.still + PHYS_DT : 0;
  if (d.car.crashed) {
    S.puffs.push({ x: d.car.x, y: d.car.y, t: performance.now(), big: true });
    d.wait = 0.9;
    if (S.stranger) verdict(false);
  } else if (d.car.dist >= S.track.length) {
    d.car.dist -= S.track.length;
    if (S.stranger) verdict(true);
    if (watched() !== d.gen) mount(d, watched());      // swap in the newest brain at the line
  } else if (d.still > 2 && watched() !== d.gen) restart();
}
function verdict(done) {
  S.stranger = false;
  addNote(book.stranger(done, driver.car.dist));
  if (done) finishMission('stranger');
}

// ---------------------------------------------------------------- racing

const LAPS = 2, keys = { left: false, right: false, up: false, down: false };
let R = null;
const KEYS = { ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right', ArrowUp: 'up', w: 'up', W: 'up', ArrowDown: 'down', s: 'down', S: 'down', ' ': 'down' };

function startRace() {
  const rival = S.view !== null ? watched() : fastest() || latest();
  if (!rival) return;
  const was = R ? R.wasRunning : S.running;
  if (S.running) run(false);
  S.mode = 'race'; S.puffs = []; S.stranger = false;
  R = { t: 0, clock: -2.6, you: racer(), it: racer(), rival, wasRunning: was, steer: 0 };
  R.you.car = newCar(S.track, 0, -13); R.it.car = newCar(S.track, 0, 13);
  mount(R.it, rival); snap(R.you); snap(R.it);
  for (const k in keys) keys[k] = false;
  $('hud').hidden = false; $('result').hidden = true; $('hello').hidden = true; $('lights').hidden = false; $('lights').className = 'lights';
  document.querySelector('.switches').hidden = true; $('hopesKey').hidden = true;
  $('pads').hidden = !matchMedia('(pointer: coarse)').matches;
  if (document.activeElement) document.activeElement.blur();
}
function stopRace() {
  const again = R && R.wasRunning;
  S.mode = 'watch'; R = null;
  $('hud').hidden = $('result').hidden = $('pads').hidden = true;
  document.querySelector('.switches').hidden = false; $('hopesKey').hidden = !S.hopes;
  restart();
  if (again) run(true);
}
function raceStep() {
  R.clock += PHYS_DT;
  const lit = Math.min(3, Math.floor((R.clock + 2.6) / 0.65));
  if (R.clock < 0) { [...$('lights').children].forEach((el, i) => el.classList.toggle('on', i < lit)); return; }
  if (!$('lights').hidden) { $('lights').className = 'lights green'; if (R.clock > 0.7) $('lights').hidden = true; }
  const want = (keys.right ? 1 : 0) - (keys.left ? 1 : 0), most = 5 * PHYS_DT;
  R.steer += Math.max(-most, Math.min(most, want - R.steer));
  R.you.act = [R.steer, keys.down ? -1 : keys.up ? 1 : 0];
  for (const d of [R.you, R.it]) {
    snap(d);
    if (d.wait > 0) {
      d.wait -= PHYS_DT;
      if (d.wait <= 0) { const { dist, at } = d.car; placeCar(S.track, d.car, at); d.car.dist = dist; snap(d); d.n = 0; }
      continue;
    }
    think(d);
    if (d.end) { d.act = [d.act[0], Math.min(d.act[1], -0.1)]; }
    stepCar(S.track, d.car, d.act[0], d.act[1]);
    if (d.car.crashed) { S.puffs.push({ x: d.car.x, y: d.car.y, t: performance.now(), big: true }); d.wait = 1.2; d.crashes = (d.crashes || 0) + 1; }
    if (!d.end && d.car.dist >= S.track.length * LAPS) d.end = R.clock - (d.car.dist - S.track.length * LAPS) / Math.max(d.car.v, 1);
  }
  const place = d => d.end ? secs(d.end) : `Lap ${Math.max(1, Math.min(LAPS, Math.floor(d.car.dist / S.track.length) + 1))} of ${LAPS}`;
  $('hudYou').textContent = place(R.you); $('hudIt').textContent = place(R.it); $('hudTime').textContent = secs(R.you.end || R.clock);
  if (!R.over && R.you.end && (R.it.end || R.clock > R.you.end + 6)) finishRace();
}
function finishRace() {
  R.over = true;
  const { you, it, rival } = R, won = !it.end || you.end < it.end, gap = it.end ? Math.abs(you.end - it.end) : 0;
  $('resultTitle').textContent = won ? it.end ? `You won by ${secs(gap)}` : 'You won easily' : `It won by ${secs(gap)}`;
  const who = `You raced the brain from round ${rival.round}.`, went = you.crashes ? ` You went off ${you.crashes === 1 ? 'once' : you.crashes + ' times'}.` : '';
  $('resultText').textContent = `${who} Your time was ${secs(you.end)}${it.end ? `, its time was ${secs(it.end)}` : ''}.${went} ` +
    (won ? 'Let it practise more, or race it on a road it knows better.' : 'Too quick? Drag the time machine back and race its younger self.');
  $('result').hidden = false; $('pads').hidden = true; $('again').focus();
  if (won && rival.exam.laps >= 1) finishMission('beat');
}
$('race').onclick = $('again').onclick = startRace;
$('quit').onclick = $('back').onclick = stopRace;
addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (S.mode === 'race') stopRace(); else if (S.mode === 'draw') leaveDraw(); return; }
  if (S.mode !== 'race' || (R && R.over)) return;
  const k = KEYS[e.key]; if (k) { keys[k] = true; e.preventDefault(); }
});
addEventListener('keyup', e => { const k = KEYS[e.key]; if (k) keys[k] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
for (const b of document.querySelectorAll('#pads button')) {
  b.onpointerdown = e => { e.preventDefault(); keys[b.dataset.key] = true; };
  b.onpointerup = b.onpointerleave = b.onpointercancel = () => { keys[b.dataset.key] = false; };
}

// ---------------------------------------------------------------- painting

let view = fitView(canvas), ground = null, trails = null, hopes = null, hopesAt = 0, ink = '#000', soft = '#888';
const stale = { trails: true, hopes: true, charts: true };
const nightQuery = matchMedia('(prefers-color-scheme: dark)');
const night = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : nightQuery.matches; };
const colourOf = name => { const p = make('i'); p.style.color = `var(${name})`; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; };
function retheme() { ground = null; stale.charts = true; ink = colourOf('--ink'); soft = colourOf('--soft'); }
nightQuery.addEventListener('change', retheme);
new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
new ResizeObserver(() => { ground = null; stale.trails = stale.hopes = stale.charts = true; }).observe(canvas);

function paint(blend, now) {
  if (!ground) { view = fitView(canvas); ground = paintGround(view, S.mode === 'draw' ? null : S.track, night() ? NIGHT : DAY); stale.trails = stale.hopes = true; }
  const flat = img => { pen.setTransform(1, 0, 0, 1, 0, 0); pen.drawImage(img, 0, 0); useView(pen, view); };
  flat(ground);
  if (S.mode === 'draw') {
    if (chalk.length > 1) {
      pen.beginPath(); chalk.forEach(([x, y], i) => i ? pen.lineTo(x, y) : pen.moveTo(x, y));
      pen.lineCap = pen.lineJoin = 'round'; pen.strokeStyle = 'rgba(255,255,255,.35)'; pen.lineWidth = HALF_ROAD * 2; pen.stroke();
      pen.strokeStyle = '#fff'; pen.lineWidth = 4; pen.stroke();
    }
    return;
  }
  const racing = S.mode === 'race';
  if (S.hopes && !racing && driver.gen) {
    if (stale.hopes && now - hopesAt > 350) { hopes = paintHopes(view, S.track, netFrom('critic', driver.gen.critic), 170); hopesAt = now; stale.hopes = false; }
    if (hopes) flat(hopes);
  }
  if (!racing) {
    if (stale.trails) { trails = paintTrails(view, S.gens.slice(0, S.view === null ? undefined : S.view + 1).filter(g => g.road === S.track.id)); stale.trails = false; }
    flat(trails);
  }
  S.puffs = S.puffs.filter(p => now - p.t < 900);
  for (const p of S.puffs) {
    const a = (now - p.t) / 900, r = (p.big ? 9 : 5) + a * (p.big ? 22 : 12);
    pen.fillStyle = `rgba(214,190,140,${(1 - a) * 0.75})`;
    for (let k = 0; k < 3; k++) { pen.beginPath(); pen.arc(p.x + Math.cos(k * 2.1 + p.x) * r * 0.5, p.y + Math.sin(k * 2.1 + p.x) * r * 0.5, r * 0.6, 0, 7); pen.fill(); }
  }
  const where = d => [d.px + (d.car.x - d.px) * blend, d.py + (d.car.y - d.py) * blend, d.ph + (d.car.h - d.ph) * blend];
  if (racing) {
    drawCar(pen, ...where(R.it), MACHINE, R.it.car.steer); drawCar(pen, ...where(R.you), YOURS, R.you.car.steer);
    return;
  }
  if (S.crowd && S.showCrowd && !S.schoolRoad) eachPractice(now, (x, y, h) => drawPractice(pen, x, y, h));
  if (S.schoolRoad) paintSchool(now);
  const [x, y, h] = where(driver);
  if (S.sensors && driver.gen && !driver.car.crashed) drawSensors(pen, S.track, { x, y, h });
  drawCar(pen, x, y, h, MACHINE, driver.car.steer, 1.12);
}

function eachPractice(now, draw) {
  const { was, at, from, time } = S.crowd, u = Math.min(1, (now - time) / Math.max(16, time - from));
  for (let i = 0; i < at.length; i += 3) {
    const near = Math.hypot(at[i] - was[i], at[i + 1] - was[i + 1]) < 60, f = near ? u : 1;
    draw(was[i] + (at[i] - was[i]) * f, was[i + 1] + (at[i + 1] - was[i + 1]) * f, was[i + 2] + (at[i + 2] - was[i + 2]) * f);
  }
}
function paintSchool(now) {
  const c = $('schoolRoad'), v = fitView(c), g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); useView(g, v);
  loopPath(g, S.schoolRoad.x, S.schoolRoad.y); g.lineJoin = 'round'; g.strokeStyle = '#f4f4ef'; g.lineWidth = 74; g.stroke(); g.strokeStyle = '#41454c'; g.lineWidth = 60; g.stroke();
  g.fillStyle = '#fff';
  if (S.crowd) eachPractice(now, (x, y) => { g.beginPath(); g.arc(x, y, 13, 0, 7); g.fill(); });
}

let lastFrame = performance.now(), owedTime = 0;
function frame(now) {
  owedTime = Math.min(0.12, owedTime + Math.max(0, now - lastFrame) / 1000); lastFrame = now;
  while (owedTime >= PHYS_DT) { owedTime -= PHYS_DT; if (S.mode === 'watch') soloStep(); else if (S.mode === 'race') raceStep(); }
  if (canvas.clientWidth) paint(owedTime / PHYS_DT, now);
  const d = S.mode === 'race' && R ? R.it : driver, spread = d.gen ? d.gen.report.spread : [0.61, 0.61];
  drawIntent($('steer'), d.act[0], spread[0], ink, soft, 'rgba(47,125,225,.55)');
  drawIntent($('pedal'), d.act[1], spread[1], ink, soft, 'rgba(47,125,225,.55)');
  $('kmh').textContent = Math.round(d.car.v * 0.72);
  if (stale.charts) { stale.charts = false; charts(); }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- charts and the time machine

const CHARTS = [
  { el: $('chartPoints'), colour: '#a9d8ff', get: g => g.exam.score, say: v => v.toFixed(Math.abs(v) < 10 ? 1 : 0) },
  { el: $('chartDist'), colour: '#ffcf26', get: g => g.exam.dist / METRE, say: v => Math.round(v) + ' m' },
];
let hover = null;
function charts() {
  const dpr = Math.min(2, window.devicePixelRatio || 1), n = S.gens.length;
  for (const c of CHARTS) {
    const w = c.el.clientWidth, h = c.el.clientHeight, g = c.el.getContext('2d');
    c.el.width = Math.round(w * dpr); c.el.height = Math.round(h * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.font = '13px Rubik, sans-serif'; g.textBaseline = 'middle';
    const right = w - 58, top = 12, bottom = h - 10, vals = S.gens.map(c.get);
    let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals); if (hi - lo < 1) hi = lo + 1;
    const X = i => n > 1 ? 4 + i / (n - 1) * (right - 8) : 4, Y = v => bottom - (v - lo) / (hi - lo) * (bottom - top);
    c.X = X; c.right = right;
    g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, Y(0)); g.lineTo(right, Y(0)); g.stroke();
    if (!n) { g.fillStyle = 'rgba(255,255,255,.7)'; g.fillText('Fills in as it learns', 4, h / 2); continue; }
    let lastLabel = -99;
    S.gens.forEach((q, i) => { if (!q.mark) return; g.strokeStyle = 'rgba(255,255,255,.45)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(X(i), 0); g.lineTo(X(i), bottom); g.stroke(); g.setLineDash([]);
      if (X(i) - lastLabel > 74 && X(i) < right - 64) { g.fillStyle = 'rgba(255,255,255,.8)'; g.fillText(q.mark, X(i) + 4, 7); lastLabel = X(i); } });
    g.beginPath(); vals.forEach((v, i) => i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)));
    g.strokeStyle = c.colour; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke();
    const at = hover !== null ? Math.min(hover, n - 1) : S.view !== null ? S.view : n - 1;
    if (at !== n - 1) { g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(X(at), 4); g.lineTo(X(at), bottom); g.stroke(); }
    g.fillStyle = c.colour; g.strokeStyle = '#14532f'; g.lineWidth = 2; g.beginPath(); g.arc(X(at), Y(vals[at]), 5, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.fillText(c.say(vals[at]), right + 6, Math.max(9, Math.min(h - 9, Y(vals[at]))));
  }
  describe(hover !== null && n ? Math.min(hover, n - 1) : S.view !== null ? S.view : n - 1);
}
function describe(i) {
  const g = S.gens[i], out = $('whenText');
  if (!g) { out.textContent = 'Every brain is kept here once it starts learning.'; return; }
  const e = g.exam, how = e.lapTime ? `lap in ${secs(e.lapTime)}` : e.crashed ? `crashed after ${Math.max(0, Math.round(e.dist / METRE))} m` : `${Math.max(0, Math.round(e.dist / METRE))} m, no crash`;
  out.textContent = `${i === S.gens.length - 1 ? 'Newest brain, round' : 'Round'} ${g.round}: ${how}`;
}
function lookAt(i) {
  const n = S.gens.length;
  S.view = i === null || i >= n - 1 ? null : Math.max(0, i);
  stale.trails = true; restart(); refresh();
}
for (const c of CHARTS) {
  const at = e => { const n = S.gens.length, x = e.clientX - c.el.getBoundingClientRect().left; return n > 1 ? Math.max(0, Math.min(n - 1, Math.round((x - 4) / (c.right - 8) * (n - 1)))) : null; };
  c.el.onpointermove = e => { hover = at(e); stale.charts = true; };
  c.el.onpointerleave = () => { hover = null; stale.charts = true; };
  c.el.onclick = e => { const i = at(e); if (i !== null && S.mode === 'watch') lookAt(i); };
  new ResizeObserver(() => { stale.charts = true; }).observe(c.el);
}
$('when').oninput = e => { if (S.mode === 'watch') lookAt(+e.target.value - 1); };
$('latest').onclick = () => lookAt(null);

function refresh() {
  const n = S.gens.length, when = $('when');
  when.max = Math.max(1, n); when.disabled = n < 2; when.value = S.view === null ? Math.max(1, n) : S.view + 1;
  when.setAttribute('aria-valuetext', n ? `Round ${watched().round}` : 'No brains yet');
  $('latest').hidden = S.view === null;
  $('race').disabled = !n;
  if (!S.running && !n) $('run').textContent = 'Start learning';
  stale.charts = true; if (S.mode === 'watch') stale.trails = true;
  sayPhase();
}

// ---------------------------------------------------------------- side panel

const TABS = ['notes', 'rules', 'missions', 'garage'];
function openTab(id, focus) {
  for (const t of TABS) { const b = $('tab-' + t), on = t === id; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $(t).hidden = !on; if (on && focus) b.focus(); }
}
for (const t of TABS) {
  $('tab-' + t).onclick = () => openTab(t);
  $('tab-' + t).onkeydown = e => { const o = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (o && S.mode !== 'race') { e.preventDefault(); openTab(TABS[(TABS.indexOf(t) + o + TABS.length) % TABS.length], true); } };
}

function addNote(n) {
  notes.unshift(n); if (notes.length > 40) notes.pop();
  const word = make('p', { className: 'word' }, 'The textbook word: ', make('b', { textContent: n.word }));
  $('notes').prepend(make('article', {}, make('h3', { textContent: n.title }), make('p', { textContent: n.text }), ...(n.word ? [word] : [])));
  while ($('notes').children.length > 40) $('notes').lastChild.remove();
}

function drawMissions() {
  const tick = on => `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="${on ? '#ffcf26' : 'none'}" stroke="currentColor" stroke-width="1.5"/>${on ? '<path d="M7 12.5l3.4 3.4L17 9" fill="none" stroke="#1c1a05" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' : ''}</svg>`;
  $('missions').innerHTML = '<ul>' + MISSIONS.map(m => { const on = saved.missions.includes(m.id); return `<li>${tick(on)}<h3>${m.name}${on ? ', done' : ''}</h3><p>${m.text}</p><p class="hint">${on || m.id === 'beat' ? m.lesson : ''}</p></li>`; }).join('') + '</ul>';
  $('tab-missions').textContent = `Missions ${MISSIONS.filter(m => saved.missions.includes(m.id)).length}/${MISSIONS.length}`;
}
function finishMission(id) {
  if (saved.missions.includes(id)) return;
  saved.missions.push(id); keep(); drawMissions();
  const m = MISSIONS.find(q => q.id === id), next = MISSIONS.find(q => !saved.missions.includes(q.id));
  addNote({ title: `Mission done: ${m.name}`, text: `${m.lesson} ${next ? `Next up: ${next.name}. ${next.text}` : 'That was the last one. You now know more about reinforcement learning than most people who talk about it.'}` });
}

// Points: recipes and sliders edit a draft; nothing changes until it is applied.
const signed = v => (v < 0 ? '\u2212' : '') + Math.abs(v);
for (const s of SLIDERS) {
  const input = make('input', { type: 'range', id: 's-' + s.key, min: s.min, max: s.max, step: s.step }), out = make('output', { id: 'o-' + s.key });
  const label = make('label', { textContent: s.name }); label.htmlFor = input.id;
  input.oninput = () => { S.draft[s.key] = +input.value; drawRules(); };
  $('sliders').append(make('div', { className: 'slider' }, label, out, input, make('small', { textContent: s.unit })));
}
for (const r of RECIPES) {
  const b = make('button', { id: 'r-' + r.id }, r.name, make('small', { textContent: r.line }));
  b.onclick = () => { S.draft = { ...r.rules }; drawRules(); if (!$('apply').hidden) $('apply').scrollIntoView({ block: 'nearest' }); };
  $('recipes').append(b);
}
let guess = null;
for (const [id, text] of Object.entries(HABITS)) {
  const b = make('button', { id: 'g-' + id, textContent: text[0].toUpperCase() + text.slice(1) });
  b.onclick = () => { guess = guess === id ? null : id; drawRules(); };
  $('guesses').append(b);
}
function drawRules() {
  for (const s of SLIDERS) { $('s-' + s.key).value = S.draft[s.key]; $('o-' + s.key).textContent = signed(S.draft[s.key]); }
  for (const r of RECIPES) press($('r-' + r.id), sameRules(r.rules, S.draft));
  for (const id in HABITS) press($('g-' + id), guess === id);
  $('apply').hidden = sameRules(S.draft, S.rules);
  $('applyKeep').hidden = !S.gens.length;
}
$('applyUndo').onclick = () => { S.draft = { ...S.rules }; guess = null; drawRules(); };
$('applyNew').onclick = () => {
  if (S.mode !== 'watch') return;
  if (S.gens.length >= 5) park(fastest() || latest(), `Car parked at round ${latest().round}`);
  if (S.running) run(false);
  S.rules = { ...S.draft }; S.guess = guess; guess = null;
  newCar_(); drawRules(); openTab('notes');
  addNote({ title: 'A new car, with new rules', word: 'reward function', text: (S.guess ? `Your guess: it will ${HABITS[S.guess]}. ` : '') + 'It starts from nothing again. Give it twenty rounds or so to make up its mind.' });
  run(true);
};
$('applyKeep').onclick = () => {
  if (S.mode !== 'watch') return;
  const on = S.running;
  S.rules = { ...S.draft }; S.guess = guess = null; S.mark = 'new rules'; S.epoch++; book.clear();
  tell({ do: 'rules', epoch: S.epoch, rules: S.rules });
  addNote({ title: 'Same car, new rules', word: 'fine-tuning', text: 'It keeps everything it learned, and its curiosity is turned back up so it can find a better habit. Old habits may be hard to shake.' });
  drawRules(); openTab('notes'); if (!on) run(true);
};

// ---------------------------------------------------------------- garage

const trim = a => Array.from(a, v => +v.toFixed(4));
const pack = g => ({ kind: 'rl-racer-car', version: 1, round: g.round, decisions: g.report.decisions, rules: S.rules, actor: trim(g.actor), critic: trim(g.critic), spread: trim(g.spread) });
const cleanName = s => String(s || '').trim().slice(0, 30);
function park(g, name) {
  saved.cars.unshift({ name, road: S.roadName, lap: g.exam.lapTime || 0, practised: [...S.practised], car: pack(g) });
  saved.cars.length = Math.min(saved.cars.length, 20);
  const ok = keep(); drawGarage(); return ok;
}
function say(text) { $('garageSay').textContent = text; }
$('saveForm').onsubmit = e => {
  e.preventDefault();
  const g = watched(); if (!g) return say('There\u2019s no brain to save yet. Let it learn for a round first.');
  const name = cleanName($('carName').value) || `Round ${g.round} on ${S.roadName}`;
  const ok = park(g, name); $('carName').value = '';
  say(ok ? `Saved \u201c${name}\u201d in this browser.` : `\u201c${name}\u201d is here until you close the page. This browser won\u2019t store it, so copy its text to keep it.`);
};
function useCar(rec) {
  const car = readCar(rec.car); if (!car) return say('That car is damaged and can\u2019t be loaded. Your current car is unchanged.');
  if (S.mode !== 'watch') return say('Finish racing or drawing first.');
  if (S.running) run(false);
  S.rules = readRules(rec.car.rules); S.draft = { ...S.rules }; S.guess = null; $('hello').hidden = true;
  S.practised = new Set(Array.isArray(rec.practised) ? rec.practised.map(String) : []);
  newCar_(car);
  S.stranger = !S.practised.has(S.track.id) && rec.lap > 0;
  $('run').textContent = 'Keep learning'; drawRules(); say(`\u201c${rec.name}\u201d is on the road.`);
}
function drawGarage() {
  $('cars').replaceChildren(...saved.cars.map((rec, i) => {
    const load = make('button', { textContent: 'Load' }), copy = make('button', { textContent: 'Copy as text' }), del = make('button', { textContent: 'Delete' });
    load.onclick = () => useCar(rec);
    copy.onclick = async () => { try { await navigator.clipboard.writeText(JSON.stringify(rec)); say(`Copied \u201c${rec.name}\u201d. Paste it into a message and a friend can load it.`); } catch { say('The browser blocked copying. Click the button again.'); } };
    del.onclick = () => { if (del.dataset.sure) { saved.cars.splice(i, 1); keep(); drawGarage(); say(`Deleted \u201c${rec.name}\u201d.`); } else { del.dataset.sure = 1; del.textContent = 'Delete for good?'; } };
    const facts = `Learned on ${rec.road || 'an unknown road'}, ${rec.car && rec.car.round || 0} rounds${rec.lap ? `, lap in ${secs(+rec.lap)}` : ', no full lap yet'}`;
    return make('li', {}, make('h3', { textContent: rec.name }), make('p', { textContent: facts }), make('div', { className: 'row' }, load, copy, del));
  }));
}
$('carIn').onclick = () => {
  let rec = null; try { rec = JSON.parse($('carText').value); } catch {}
  if (!rec || !readCar(rec.car)) return say('That text isn\u2019t a complete car. Copy the whole thing and try again.');
  const name = cleanName(rec.name) || 'Visiting car';
  saved.cars.unshift({ name, road: cleanName(rec.road), lap: Number.isFinite(rec.lap) ? rec.lap : 0, practised: Array.isArray(rec.practised) ? rec.practised.slice(0, 50).map(String) : [], car: { ...readCar(rec.car), rules: readRules(rec.car.rules) } });
  keep(); drawGarage(); $('carText').value = ''; say(`\u201c${name}\u201d is in your garage.`);
};

// ---------------------------------------------------------------- controls

$('run').onclick = () => { if (S.mode === 'draw') leaveDraw(); run(!S.running); };
$('helloGo').onclick = () => run(true);
for (const r of document.querySelectorAll('[name=pace]')) r.onchange = () => { S.pace = +r.value; tell({ do: 'pace', pace: S.pace }); };
$('school').onchange = e => { S.school = e.target.checked; tell({ do: 'school', on: S.school }); };
for (const [id, key] of [['showSensors', 'sensors'], ['showCrowd', 'showCrowd'], ['showHopes', 'hopes']])
  $(id).onclick = () => { S[key] = !S[key]; press($(id), S[key]); if (key === 'hopes') { $('hopesKey').hidden = !S.hopes; stale.hopes = true; } };

function begin(kept) {
  const last = kept && kept.last || saved.last, road = last && unpackRoad(last.road), car = road && readCar(last.car);
  S.track = road || readyMade('Snake'); S.roadName = road ? String(last.roadName) : 'Snake';
  if (road) { S.rules = readRules(last.rules); S.draft = { ...S.rules }; }
  $('road').value = ROADS[S.roadName] ? S.roadName : 'own'; $('road').querySelector('[value=own]').hidden = !!ROADS[S.roadName];
  retheme();
  addNote({ title: 'What you\u2019re looking at', word: 'agent and environment', text: 'The yellow car is the newest brain, driving alone from the start line. Once learning starts, 24 white cars practise with the same brain plus some random nudges. After each round it studies what paid off, and the yellow car gets an upgrade.' });
  if (car) {
    newCar_(car); S.practised = new Set(Array.isArray(last.practised) ? last.practised.map(String) : []);
    $('hello').hidden = true; $('run').textContent = 'Keep learning';
    addNote({ title: 'Welcome back', text: `Your car remembers everything up to round ${car.round}.` });
  } else newCar_();
  drawRules(); drawMissions(); drawGarage();
  requestAnimationFrame(frame);
}
begin(null);
