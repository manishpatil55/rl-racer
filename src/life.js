// Everything that goes wrong with a real car: tyres heat up and wear out, fuel is heavy, the battery runs flat,
// the engine and brakes overheat, wind pushes, rain falls and wings break. You and the agent get exactly the same.
// Numbers follow docs/research.md; the shapes are simplified and several constants are estimates.

const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
export const TYRES = { // best temperature, grip, first-lap bonus, life in race laps, how easily it heats
  soft: { name: 'Soft', best: 98, grip: 1.012, fresh: 0.012, laps: 18, heat: 1.05, colour: '#f0453a' },
  medium: { name: 'Medium', best: 102, grip: 1, fresh: 0.008, laps: 28, heat: 1, colour: '#ffcf26' },
  hard: { name: 'Hard', best: 105, grip: 0.988, fresh: 0.004, laps: 40, heat: 0.96, colour: '#f3f4f1' },
  inter: { name: 'Intermediate', best: 70, grip: 0.86, fresh: 0, laps: 30, heat: 1, colour: '#3fd16b' },
  wet: { name: 'Full wet', best: 58, grip: 0.78, fresh: 0, laps: 30, heat: 0.9, colour: '#4d9dff' },
};
/** Share of grip left on a road this wet (0 dry .. 1 standing water). */
export const wetGrip = (kind, W) => kind === 'wet' ? 1 - 0.15 * W : kind === 'inter' ? 1 - 0.3 * W - 0.35 * Math.max(0, W - 0.5) : Math.max(0.35, 1 - 0.78 * W - 1.5 * Math.max(0, W - 0.25) ** 2);

/** The tyre for this much water, or null while slicks will do. Rain on the way counts: it takes a lap to reach the pits. */
export const rainTyre = day => day.wet > 0.55 || day.rain > 0.7 && day.wet > 0.4 ? 'wet' : day.wet > 0.12 || day.rain > 0.1 ? 'inter' : null;

export const WEATHER = {
  clear: { name: 'Clear', air: 22, road: 36, wind: 3, wet: 0, rain: 0, clouds: 0.15 },
  windy: { name: 'Windy', air: 19, road: 28, wind: 9, wet: 0, rain: 0, clouds: 0.45 },
  hot: { name: 'Heatwave', air: 37, road: 56, wind: 2, wet: 0, rain: 0, clouds: 0.05 },
  changeable: { name: 'Rain on the way', air: 18, road: 24, wind: 6, wet: 0, rain: 0, clouds: 0.8, turns: true },
  rain: { name: 'Heavy rain', air: 15, road: 18, wind: 6, wet: 0.7, rain: 0.8, clouds: 1 },
};
/** The day: rain comes and goes, the road soaks and dries, the wind gusts. */
export function makeDay(kind = 'clear', rnd = Math.random) { const w = WEATHER[kind]; return { kind, ...w, t: 0, from: rnd() * Math.PI * 2, arrives: w.turns ? 50 + rnd() * 70 : 1e9, gust: 0, rnd }; }
export function stepDay(d, dt) {
  d.t += dt;
  if (d.t > d.arrives) d.rain = Math.min(0.75, d.rain + dt / 90);
  const soaked = 0.15 + d.rain * 0.85; // the most water this much rain can keep on a draining road
  if (d.rain < 0.05) d.wet = Math.max(0, d.wet - dt * (0.0016 + d.road * 0.00004)); else if (d.wet < soaked) d.wet = Math.min(soaked, d.wet + dt * d.rain * 0.011);
  d.gust += (-d.gust * 0.6 + (d.rnd() - 0.5) * 9) * dt; d.gust = clamp(d.gust, -0.6, 0.6); return d;
}
/** Wind along the car's nose (m/s, against it is positive). heading in the track's x, y axes. */
export const headwind = (d, heading) => d.wind * (1 + d.gust) * Math.cos(heading - d.from);

export function makeLife(tyre = 'medium', { fuel = 12, warm = 0.75, rate = 1, luck = 1, quali = false } = {}) {
  const T = TYRES[tyre], at = tyre === 'wet' ? 30 : tyre === 'inter' ? 55 : lerp(70, T.best, warm);
  return { tyre, rate, fuel, quali, front: { skin: at, core: at, wear: 0, flat: 0 }, rear: { skin: at, core: at, wear: 0, flat: 0 }, battery: 4, spent: 0, deploy: 0, engine: 104, oil: 5, discs: [480, 420], wing: 0, floor: 0, trouble: luck < 0.03 ? 'battery' : null,
    gripF: 1, gripR: 1, grip: 1, power: 1, aero: 1, drag: 1, brakes: 1, pulse: 70, tired: 0, said: {}, t: 0 };
}
export function fitTyres(l, tyre) { const fresh = makeLife(tyre, { warm: 0.2 }); l.tyre = tyre; l.front = fresh.front; l.rear = fresh.rear; return l; }

const HEAT = 0.092; // tyre work into slip power, set by running real pole-lap telemetry through the model (test/life.test.mjs)
function axle(a, T, P, load, v, day, dt, rate) {
  const g = T.heat * (day.wet < 0.1 && T.best < 80 ? 1.4 : 1), core = 110 * (a.skin - a.core);
  a.skin += dt * (0.6 * P * g - core - (15 + 1.2 * v) * (a.skin - day.air) - (0.9 + 1.1 * day.wet) * v * (a.skin - day.road)) / 1500;
  a.core += dt * (0.008 * load * v * g + core - 10 * (a.core - day.air)) / 11000;
  a.skin = clamp(a.skin, day.air, 190); a.core = clamp(a.core, day.air, 170);
  const hot = Math.max(0, a.skin - T.best - 20) / 25; a.wear = Math.min(1.2, a.wear + dt * rate * 0.85 * P * (1 + hot * hot) / (T.laps * 905000));
  const x = 0.35 * a.skin + 0.65 * a.core - T.best, temp = (1 - 0.3 * x * x / (x * x + 2025)) * (1 - 0.1 * clamp((a.skin - T.best - 25) / 40, 0, 1)), cliff = Math.max(0, a.wear - 0.85) / 0.15;
  return T.grip * (1 + T.fresh * Math.exp(-a.wear / 0.06)) * temp * Math.max(0.55, 1 - 0.07 * a.wear - 0.12 * cliff * cliff) * (1 - 0.05 * a.flat);
}
/**
 * One moment in the life of a car. use: v m/s, ax and ay from the tyres (m/s^2), slideF/slideR (1 = at best slip), gas, brake,
 * heading, boost, tow 0..1, dirty 0..1 (share of the worst turbulence), hit (m/s into a wall), locked (front wheel stopped).
 */
export function stepLife(l, day, use, dt) {
  const T = TYRES[l.tyre], v = use.v, m = 800 + l.fuel, down = 0.0039 * 812 * v * v * l.aero, brakeForce = Math.max(0, -use.ax), pull = Math.max(0, use.ax); l.t += dt;
  const work = (a, slide) => HEAT * m * a * v / 4 * Math.min(4, 0.35 + 0.65 * slide * slide) * (1 - 0.2 * day.wet), side = Math.abs(use.ay);
  l.gripF = axle(l.front, T, work(Math.hypot(side, brakeForce * 1.15), use.slideF), m * 9.81 * 0.23 + down * 0.11, v, day, dt, l.rate);
  l.gripR = axle(l.rear, T, work(Math.hypot(side, brakeForce * 0.8 + pull * 1.7), use.slideR), m * 9.81 * 0.27 + down * 0.14, v, day, dt, l.rate);
  if (use.locked && v > 12) l.front.flat = Math.min(1, l.front.flat + dt * 0.8);
  // Fuel, battery and engine.
  l.fuel = Math.max(0, l.fuel - dt * use.gas * 0.031 * l.rate);
  const want = use.gas > 0.85 && v > 25 ? (use.boost ? 1 : v < 72 ? 0.65 : 0.25) : 0, have = l.trouble === 'battery' ? 0 : clamp(l.battery / 0.15, 0, 1);
  l.deploy = l.quali ? 1 : want * have; if (!l.quali) l.battery = clamp(l.battery - dt * 0.12 * l.deploy + dt * (0.12 * use.brake * (v > 20 ? 1 : 0) + 0.03 * use.gas * (1 - l.deploy)), 0, 4);
  const cool = (l.engine - day.air) / 90 * (0.35 + 0.65 * v / 70) * (1 - 0.4 * (use.dirty || 0)) * 0.766; l.engine += dt * 2.2 * (0.1 + 0.8 * use.gas * (0.3 + 0.7 * Math.min(1, v / 40)) + 0.12 * l.deploy - cool);
  const target = 5.4 - 0.022 * Math.max(0, l.engine - 100) - (side > 35 ? 0.7 : 0) - (v < 15 ? 1.6 : 0); l.oil += (target - l.oil) * Math.min(1, dt * 3);
  const hot = Math.max(0, l.engine - 125), dry = l.fuel <= 0 ? 0.25 : 1;
  // Brakes: carbon needs heat to bite, and fades when it has too much.
  const into = m * brakeForce * v * use.brake; l.discs = l.discs.map((t, i) => clamp(t + dt * (into * (i ? 0.46 : 0.62) - (t - day.air) * (45 + 1.9 * v + t * 0.06)) / 1900, day.air, 1400));
  const bite = t => t < 350 ? lerp(0.78, 1, clamp((t - 100) / 250, 0, 1)) : t > 1000 ? 1 - 0.35 * clamp((t - 1000) / 250, 0, 1) : 1; l.brakes = bite(l.discs[0]) * 0.57 + bite(l.discs[1]) * 0.43;
  // Damage.
  if (use.hit > 7) { l.wing = Math.min(1, l.wing + (use.hit - 5) * 0.03); l.floor = Math.min(1, l.floor + (use.hit - 5) * 0.015); }
  // Air: wind, turbulence and broken wings change downforce and drag; weight changes everything.
  const wind = headwind(day, use.heading), air = v > 15 ? clamp((v + wind) / v, 0.7, 1.3) ** 2 : 1, light = 812 / m;
  l.wind = wind; l.aero = air * light * (1 - 0.3 * (use.dirty || 0) - 0.18 * l.wing - 0.15 * l.floor); l.drag = air * light * (1 - 0.16 * (use.tow || 0));
  l.power = light * (0.81 + 0.19 * l.deploy) * (1 - 0.012 * Math.min(40, hot)) * dry * (1 - 0.003 * Math.max(0, day.air - 25));
  const W = wetGrip(l.tyre, day.wet); l.gripF *= W * (1 - 0.1 * l.wing); l.gripR *= W; l.grip = 0.5 * Math.min(l.gripF, l.gripR) + 0.25 * (l.gripF + l.gripR);
  // The driver: heart rate climbs with g and stress, and tired hands get less exact.
  const g = Math.hypot(use.ax, use.ay) / 9.81; l.pulse += (118 + g * 16 + use.brake * 12 + day.wet * 14 - l.pulse) * dt / 14; l.tired = Math.min(1, l.tired + dt * g / 9000 * Math.sqrt(l.rate));
  return l;
}

/** What the race engineer would say now, or null. Each message waits a while before it can return. */
export function radio(l, day) {
  const hotF = l.front.skin - TYRES[l.tyre].best, hotR = l.rear.skin - TYRES[l.tyre].best, worn = Math.max(l.front.wear, l.rear.wear), slick = TYRES[l.tyre].best > 80;
  const lines = [
    [l.trouble === 'battery', 'ers', 'We\u2019ve lost the battery. You\u2019ll have less power on the straights.', 1e9], [l.engine > 136, 'engine2', 'Engine is critical. Lift early for the corners.', 25], [l.engine > 126, 'engine', 'Engine temperature is climbing. Get out of the dirty air.', 45],
    [l.tyre === 'inter' && day.wet > 0.6, 'flood', 'Too much water for intermediates. Box for full wets.', 45],
    [slick && day.wet > 0.22, 'crossover', 'Track is too wet for slicks. Box for intermediates.', 30], [!slick && day.wet < 0.1, 'drying', 'Track is drying. Look for wet patches to cool the tyres.', 45], [day.arrives - day.t < 40 && day.rain === 0, 'forecast', 'Rain expected in about half a minute.', 1e9], [day.rain > 0 && slick && day.wet < 0.2, 'drops', 'Light rain now. Grip will drop.', 60],
    [worn > 0.9, 'cliff', 'Tyres are finished. Bring it home gently.', 40], [worn > 0.65, 'worn', 'Tyres are getting old. Smooth hands.', 90], [l.front.flat > 0.25, 'flat', 'Flat spot on the front. Expect vibration.', 90], [hotR > 32, 'hotR', 'Rears are overheating. Easy on the throttle.', 40], [hotF > 32, 'hotF', 'Fronts are overheating. Don\u2019t lean on them.', 40],
    [l.discs[0] > 1050, 'brakes', 'Brakes are too hot. Brake a little earlier.', 40], [l.wing > 0.2, 'wing', 'Front wing damage. You\u2019ll have understeer.', 1e9], [l.battery < 0.25 && !l.trouble, 'flatb', 'Battery is empty. Harvest under braking.', 60], [l.t > 4 && 0.35 * l.front.skin + 0.65 * l.front.core < TYRES[l.tyre].best - 28, 'cold', 'Tyres are cold. Build them up.', 60],
  ];
  for (const [yes, id, text, gap] of lines) if (yes && !(l.t - l.said[id] < gap)) { l.said[id] = l.t; return text; }
  return null;
}
/** Hand the state of a life to the agent's simple car. */
export function wearIt(car, l) { car.grip = l.grip * (1 - 0.3 * (1 - l.brakes)); car.power = l.power; car.aero = l.aero; }
