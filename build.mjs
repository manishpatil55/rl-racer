// Joins src/ into two pages that work by double-clicking them:
//   index.html     the F1 game
//   practice.html  draw your own road and watch a car learn it live
import { readFileSync, writeFileSync } from 'node:fs';
import { joined } from './tools/join.mjs';
const at = f => new URL(f, import.meta.url), read = f => readFileSync(at('src/' + f), 'utf8');
const plain = f => read(f).replace(/^import .*\n/gm, '').replace(/^export /gm, '');
function page(out, shell, parts) {
  for (const [name, text] of Object.entries(parts)) if (/<\/script/i.test(text)) throw new Error(name + ' contains a closing script tag');
  const html = read(shell).replace(new RegExp(`/\\*(${Object.keys(parts).join('|')})\\*/`, 'g'), (_, k) => parts[k].trim());
  writeFileSync(at(out), html); console.log(`${out}, ${(html.length / 1024).toFixed(0)} KB`);
}
page('practice.html', 'page.html', { STYLE: read('style.css'), SHARED: plain('core.js') + plain('ppo.js'), WORKER: read('worker.js'), PAGE: plain('lessons.js') + plain('draw.js') + plain('ui.js') });
const brains = JSON.parse(readFileSync(at('data/brains.json'), 'utf8')), roads = {};
for (const t of Object.keys(brains)) roads[t] = JSON.parse(readFileSync(at('data/' + t + '.json'), 'utf8'));
page('index.html', 'game.html', { STYLE: read('game.css'), CIRCUITS: JSON.stringify(roads), BRAINS: JSON.stringify(brains), RACES: readFileSync(at('data/races.json'), 'utf8'), PAGE: joined() });
