// Adds each circuit's real history to data/<slug>.json: the full qualifying order of 2023, 2024 and 2025, race winners and
// fastest race laps (OpenF1, CC BY-NC-SA 4.0). Run after every circuit.mjs run, which writes the file afresh. node tools/history.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const at = f => new URL('../data/' + f, import.meta.url), J = f => JSON.parse(readFileSync(at(f))), tidy = s => (s || '').split(' ').map(w => w[0] + w.slice(1).toLowerCase()).join(' ');
const KEYS = { suzuka: { 2023: [9169, 9173], 2024: [9492, 9496], 2025: [10002, 10006] }, monza: { 2023: [9153, 9157], 2024: [9586, 9590], 2025: [9908, 9912] }, spa: { 2023: [9135, 9141], 2024: [9570, 9574], 2025: [9935, 9939] }, silverstone: { 2023: [9122, 9126], 2024: [9554, 9558], 2025: [9943, 9947] }, interlagos: { 2023: [9304, 9205], 2024: [9627, 9636], 2025: [9865, 9869] } };
for (const [slug, years] of Object.entries(KEYS)) { const d = J(slug + '.json'); d.history = {};
  for (const [year, [q, r]] of Object.entries(years)) { const who = Object.fromEntries(J(`raw/history/${q}-drivers.json`).concat(J(`raw/race-${r}/drivers.json`)).map(k => [k.driver_number, tidy(k.last_name)]));
    const order = J(`raw/history/${q}-session_result.json`).sort((a, b) => (a.position || 99) - (b.position || 99)).map(k => { const t = Array.isArray(k.duration) ? k.duration.filter(Boolean) : [k.duration].filter(Boolean); return [who[k.driver_number], t.length ? t[t.length - 1] : 0, t.length ? Math.min(...t) : 0]; }).filter(k => k[1]);
    const res = J(`raw/race-${r}/session_result.json`).find(k => k.position === 1), laps = J(`raw/race-${r}/laps.json`).filter(l => l.lap_duration > 40).sort((a, b) => a.lap_duration - b.lap_duration)[0];
    d.history[year] = { quali: order.map(k => k.slice(0, 2)), winner: who[res.driver_number], fastest: [who[laps.driver_number], laps.lap_duration] }; }
  const dry = d.history[2025].quali[0][1]; for (const h of Object.values(d.history)) h.wet = h.quali[0][1] > dry * 1.035; d.grid = d.history[2025].quali; writeFileSync(at(slug + '.json'), JSON.stringify(d));
  console.log(slug, Object.entries(d.history).map(([y, h]) => `${y}: ${h.quali.length} cars, ${h.quali[0].join(' ')}${h.wet ? ' (wet)' : ''}, won by ${h.winner}, fastest race lap ${h.fastest.join(' ')}`).join(' | ')); }
