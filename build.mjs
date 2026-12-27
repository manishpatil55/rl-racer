// Joins src/ into one page, index.html, that works by double-clicking it.
import { readFileSync, writeFileSync } from 'node:fs';
import { joined, LEARNER } from './tools/join.mjs';
const at = f => new URL(f, import.meta.url), read = f => readFileSync(at('src/' + f), 'utf8');
function page(out, shell, parts) {
  for (const [name, text] of Object.entries(parts)) if (/<\/script/i.test(text)) throw new Error(name + ' contains a closing script tag');
  const html = read(shell).replace(new RegExp(`/\\*(${Object.keys(parts).join('|')})\\*/`, 'g'), (_, k) => parts[k].trim());
  writeFileSync(at(out), html); console.log(`${out}, ${(html.length / 1024).toFixed(0)} KB`);
}
const roads = {}; for (const t of ['suzuka', 'monza', 'spa', 'silverstone', 'interlagos']) roads[t] = JSON.parse(readFileSync(at('data/' + t + '.json'), 'utf8'));
page('index.html', 'game.html', { STYLE: read('game.css'), CIRCUITS: JSON.stringify(roads), LEARNER: joined(LEARNER), RACES: readFileSync(at('data/races.json'), 'utf8'), PAGE: joined() });
