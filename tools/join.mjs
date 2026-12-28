// Turns the game's modules into one plain script. Each file becomes its own block, so private names may repeat
// between files and only what a file exports can be seen by the others.
import { readFileSync } from 'node:fs';

const FILES = ['core', 'words', 'ppo', 'f1', 'fast', 'live', 'senses', 'rivals', 'school', 'league', 'record', 'judge', 'perfect', 'sketch', 'drivers', 'sim', 'life', 'race', 'tracks', 'render', 'meter', 'bake', 'mesh', 'woods', 'world', 'car3d', 'sound', 'strategy', 'pitwall', 'records', 'board', 'easel', 'student', 'stage', 'charts', 'report', 'lab', 'paddock', 'game'];
/** What the learner needs in its own thread. */
export const LEARNER = ['core', 'words', 'ppo', 'f1', 'fast', 'live', 'senses', 'rivals', 'school', 'league', 'record', 'judge', 'perfect', 'sketch', 'academy', 'trial', 'learn'];
const read = f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');

function exportsOf(src) {
  const names = [];
  for (const line of src.split('\n')) {
    const one = /^export (?:async )?(?:function\*?|class|const|let) (\w+)/.exec(line);
    if (one) names.push(one[1]);
    if (one && /^export const /.test(line)) for (const m of line.matchAll(/, ([A-Z][A-Z0-9_]*) = /g)) names.push(m[1]);
  }
  return [...new Set(names)];
}

function importsOf(src) {
  const out = [];
  for (const m of src.matchAll(/^import \{([^}]*)\} from '\.\/(\w+)\.js';/gm)) out.push('const {' + m[1].replace(/ as /g, ': ') + '} = $' + m[2] + ';');
  return out.join(' ');
}

/** Cut a file into its top-level pieces. Every declaration starts at the left edge, so that is where to cut. */
function pieces(src) {
  const out = []; let now = { names: [], fn: false, lines: [] };
  for (const line of src.split('\n')) {
    const m = /^(?:export )?(?:async )?(function\*?|class|const|let) (\w+)?/.exec(line);
    // Indented lines and closing brackets belong to what came before.
    if (/^[A-Za-z_$({[/]/.test(line)) { out.push(now); now = { names: [], fn: false, lines: [] }; }
    if (m && m[2]) { now.names.push(m[2]); now.fn = m[1] === 'class' || m[1].startsWith('function') || /^(?:export )?const \w+ = (?:async )?(?:\([^()]*\)|\w+) => /.test(line); }
    now.lines.push(line);
  }
  out.push(now); return out.map(p => { const text = p.lines.join('\n'); return { text, fn: p.fn, names: /^(?:export )?(?:const|let)/.test(text) ? [...p.names, ...[...text.matchAll(/, (\w+) = /g)].map(m => m[1])] : p.names }; }); // one const may declare several things
}
/** Tree shaking: leave out functions and classes that nothing on the page can reach. Only those go, because leaving out a function nobody calls changes nothing. */
function shake(files) {
  const all = files.flatMap(f => pieces(read(f + '.js')).map(p => ({ ...p, f, uses: new Set(p.text.replace(/^import .*$|^\s*\/\/.*$|^\/\*\*.*\*\/$/gm, '').match(/[A-Za-z_$][\w$]*/g) || []) }))), kept = new Set(all.filter(p => !p.fn)), open = [...kept];
  const from = Object.fromEntries(files.map(f => [f, Object.fromEntries([...read(f + '.js').matchAll(/^import \{([^}]*)\} from '\.\/(\w+)\.js';/gm)].flatMap(m => m[1].split(',').map(q => q.trim().split(' as ')).filter(q => q[0]).map(([name, alias = name]) => [alias, [m[2], name]])))])), reach = (q, p) => p.names.some(n => p.f === q.f ? q.uses.has(n) : Object.entries(from[q.f]).some(([alias, [file, name]]) => file === p.f && name === n && q.uses.has(alias)));
  while (open.length) { const q = open.pop(); for (const p of all) if (!kept.has(p) && reach(q, p)) { kept.add(p); open.push(p); } }
  return Object.fromEntries(files.map(f => [f, all.filter(p => p.f === f && kept.has(p)).map(p => p.text).join('\n')]));
}

export function joined(files = FILES) {
  const kept = shake(files); return files.map(f => {
    const src = kept[f], body = src.replace(/^import .*$/gm, '').replace(/^export /gm, '');
    return `const $${f} = (() => { ${importsOf(src)}\n${body}\nreturn { ${exportsOf(src).join(', ')} }; })();`;
  }).join('\n');
}
