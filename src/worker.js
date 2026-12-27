// Runs the learning away from the page, so drawing stays smooth.
let learner = null, home = null, epoch = 0, running = false, pace = 1, school = false;
let timer = 0, last = 0, owed = 0, posted = 0, lessons = 0;

onmessage = ({ data: m }) => {
  if (m.epoch) epoch = m.epoch;
  if (m.do === 'new') { home = m.track; learner = new Learner(m.track, m.rules, m.seed); if (m.car) learner.load(m.car); }
  if (m.do === 'rules') learner.setRules(m.rules);
  if (m.do === 'track') { home = m.track; learner.setTrack(m.track); }
  if (m.do === 'school') school = m.on;
  if (m.do === 'pace') { pace = m.pace; owed = 0; }
  if (m.do === 'run') { running = m.on; last = performance.now(); owed = 0; if (running && !timer) timer = setTimeout(tick, 0); }
};

function tick() {
  timer = 0;
  if (!running || !learner) return;
  if (learner.t === 0) pickRoad();
  const now = performance.now();
  let full = false;
  if (pace > 50) {
    do full = learner.collect(4); while (!full && performance.now() - now < 14);
  } else {
    owed = Math.min(owed + (now - last) / 1000 * pace / DECIDE_DT, 6 * pace);
    const n = Math.floor(owed);
    owed -= n;
    if (n) full = learner.collect(n);
  }
  last = now;
  if (full || now - posted > 30) { posted = now; showCars(); }
  if (full) study();
  timer = setTimeout(tick, pace > 50 ? 0 : 14);
}

// Driving school: a different road every round. Otherwise practise on the one on screen.
function pickRoad() {
  if (school) learner.changeRoad(surpriseRoad(makeRng(7919 * ++lessons + 13)));
  else if (learner.track !== home) learner.changeRoad(home);
  else return;
  postMessage({ type: 'road', epoch, school, x: learner.track.x, y: learner.track.y });
}

function showCars() {
  const { cars } = learner, at = new Float32Array(cars.length * 3);
  cars.forEach((c, i) => { at[i * 3] = c.x; at[i * 3 + 1] = c.y; at[i * 3 + 2] = c.h; });
  postMessage({ type: 'cars', epoch, at, wrecks: learner.wrecks.splice(0), done: learner.t / learner.s.steps });
}

function study() {
  postMessage({ type: 'study', epoch });
  const report = learner.improve();
  postMessage({ type: 'gen', epoch, gen: {
    round: report.round, report, exam: exam(home, learner.actor, learner.rules),
    actor: Float32Array.from(learner.actor.p), critic: Float32Array.from(learner.critic.p), spread: Array.from(learner.spread),
  } });
  last = performance.now();
}
