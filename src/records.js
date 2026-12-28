// Every best lap on this computer, by circuit: which method learned it or which character drove it, and yours.
import { clockText, signed } from './words.js';

const MOST = 14, safe = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** Adds a lap { who, kind, time, seed, choices } to a list, keeping only the quickest for each name. Returns the new list, or the old one if nothing changed. */
export function addLap(list, lap) {
  const was = list.find(k => k.who === lap.who); if (!(lap.time > 0) || was && was.time <= lap.time) return list; return [...list.filter(k => k !== was), lap].sort((a, b) => a.time - b.time).slice(0, MOST);
}
const count = n => n >= 1e6 ? `${(n / 1e6).toFixed(1)}M choices` : `${Math.round(n / 1e3)}k choices`;
/** The list as table rows. top: the time everything is measured against. */
export const lapRows = (list, top) => list.map((k, i) => `<tr class="${k.kind === 'you' ? 'me' : ''}"><td>${i + 1}</td><td>${safe(k.who)}<small>${k.kind === 'you' ? 'by hand' : [k.kind === 'school' ? 'race school' : k.seed ? `seed ${k.seed}` : '', k.choices ? count(k.choices) : ''].filter(Boolean).join(', ')}</small></td><td class="n">${clockText(k.time)}</td><td class="n">${signed(k.time - top)}</td></tr>`).join('');
