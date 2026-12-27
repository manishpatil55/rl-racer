// Turns the game's modules into one plain script. Each file becomes its own block, so private names may repeat
// between files and only what a file exports can be seen by the others.
import { readFileSync } from 'node:fs';

const FILES = ['core', 'ppo', 'f1', 'sim', 'life', 'race', 'tracks', 'render', 'world', 'car3d', 'sound', 'strategy', 'pitwall', 'board', 'game'];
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

export function joined() {
  return FILES.map(f => {
    const src = read(f + '.js'), body = src.replace(/^import .*$/gm, '').replace(/^export /gm, '');
    return `const $${f} = (() => { ${importsOf(src)}\n${body}\nreturn { ${exportsOf(src).join(', ')} }; })();`;
  }).join('\n');
}
