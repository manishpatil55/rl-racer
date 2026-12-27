// The page is made by joining the files and leaving out what nothing uses. Check that nothing needed is left out.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { joined, LEARNER } from '../tools/join.mjs';
const src = f => readFileSync(new URL(`../src/${f}.js`, import.meta.url), 'utf8');
for (const [name, files] of [['the page', undefined], ['the learner', LEARNER]]) test(`${name} parses, and every name a file brings in and uses is there`, () => {
  const text = joined(files); new Function(text);
  const parts = Object.fromEntries(text.split(/\n(?=const \$\w+ = \(\(\) => \{)/).map(p => [/const \$(\w+)/.exec(p)[1], p])), gives = f => new Set(/return \{ (.*) \}; \}\)\(\);\s*$/.exec(parts[f])[1].split(', '));
  for (const f of Object.keys(parts)) { const body = parts[f].slice(parts[f].indexOf('\n')); for (const m of src(f).matchAll(/^import \{([^}]*)\} from '\.\/(\w+)\.js';/gm)) for (const q of m[1].split(',').map(x => x.trim().split(' as '))) if (q[0] && new RegExp(`(?<![.\\w$'])${q[q.length - 1]}(?![\\w$'])`).test(body.replace(/\/\/.*$|\/\*\*.*?\*\//gm, ''))) assert.ok(gives(m[2]).has(q[0]), `${f} uses ${q[0]} from ${m[2]}`); }
});
