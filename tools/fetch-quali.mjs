// Downloads the final qualifying order for each session into data/raw/history/ (OpenF1, CC BY-NC-SA 4.0). node tools/fetch-quali.mjs <key> [...]
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
const dir = new URL('../data/raw/history/', import.meta.url); mkdirSync(dir, { recursive: true });
for (const key of process.argv.slice(2)) for (const what of ['session_result', 'drivers']) { const f = new URL(`${key}-${what}.json`, dir); if (existsSync(f)) continue; for (let i = 0; i < 5; i++) { const r = await fetch(`https://api.openf1.org/v1/${what}?session_key=${key}`); if (r.ok) { writeFileSync(f, await r.text()); break; } await new Promise(q => setTimeout(q, 6000 * (i + 1))); } await new Promise(q => setTimeout(q, 2300)); }
console.log('done');
