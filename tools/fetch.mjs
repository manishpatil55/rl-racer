// Downloads what one circuit needs into data/raw/<slug>/: the measured track (TUMFTM) and the three best qualifying laps (OpenF1).
// node tools/fetch.mjs <slug> <TUM file> <OpenF1 qualifying session>
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
const [slug, tum, key] = process.argv.slice(2), dir = new URL(`../data/raw/${slug}/`, import.meta.url); mkdirSync(dir, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms)), api = 'https://api.openf1.org/v1/';
async function get(url, name, text = false) {
  if (existsSync(new URL(name, dir))) return null;
  for (let i = 0; i < 6; i++) { const r = await fetch(url); if (r.ok) { const b = await r.text(); if (name) writeFileSync(new URL(name, dir), b); await wait(2300); return text ? b : JSON.parse(b); } await wait(5000 * (i + 1)); }
  throw new Error('failed ' + url);
}
await get(`https://raw.githubusercontent.com/TUMFTM/racetrack-database/master/tracks/${tum}.csv`, 'track.csv', true);
const res = await get(`${api}session_result?session_key=${key}`, 'result.json'), laps = await get(`${api}laps?session_key=${key}`, 'laps.json');
if (res) {
  const top = res.filter(r => r.position <= 3).sort((a, b) => a.position - b.position), pick = [];
  for (const r of top) { const want = [].concat(r.duration).filter(Boolean).at(-1), lap = laps.filter(l => l.driver_number === r.driver_number && l.lap_duration).sort((a, b) => Math.abs(a.lap_duration - want) - Math.abs(b.lap_duration - want))[0]; pick.push({ driver: r.driver_number, official: want, lap }); }
  writeFileSync(new URL('pick.json', dir), JSON.stringify(pick));
  for (const p of pick) { const t = Date.parse(p.lap.date_start), iso = ms => new Date(ms).toISOString().slice(0, 23), a = iso(t - 4000), b = iso(t + p.lap.lap_duration * 1000 + 4000);
    for (const what of ['location', 'car_data']) await get(`${api}${what}?session_key=${key}&driver_number=${p.driver}&date>${a}&date<${b}`, `${what}_${p.driver}.json`); }
  console.log(slug, pick.map(p => `#${p.driver} ${p.official} (lap ${p.lap.lap_number}: ${p.lap.lap_duration})`).join(', '));
}
