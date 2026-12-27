// Downloads what the pit wall needs for one race into data/raw/race-<key>/ (OpenF1, CC BY-NC-SA 4.0). node tools/fetch-race.mjs <key> [...]
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
for (const key of process.argv.slice(2)) { const dir = new URL(`../data/raw/race-${key}/`, import.meta.url); mkdirSync(dir, { recursive: true });
  for (const what of ['laps', 'stints', 'pit', 'race_control', 'position', 'weather', 'drivers', 'session_result']) { const f = new URL(what + '.json', dir); if (existsSync(f)) continue;
    for (let i = 0; i < 5; i++) { const r = await fetch(`https://api.openf1.org/v1/${what}?session_key=${key}`); if (r.ok) { writeFileSync(f, await r.text()); break; } await new Promise(q => setTimeout(q, 6000 * (i + 1))); } await new Promise(q => setTimeout(q, 2300)); }
  console.log(key, 'done'); }
