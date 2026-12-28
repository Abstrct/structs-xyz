import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import config from '../vite.config';

const plugin = config.plugins?.find((p): p is Plugin => !!p && 'name' in p && p.name === 'structs-game-shaders');
assert.equal(plugin?.apply, 'build');
assert.equal(typeof plugin?.transform, 'function');
const transform = plugin!.transform as (code: string, id: string) => string | undefined;
const id = '/app/src/gfx/fixture.ts';

// These strings are also spliced into Three shaders, so newlines around
// directives and expressions matter as much as the tokens between them.
const body = [
  '', '  #define N 3', '  #include <common>', '  float r = ${radius.toFixed(1)};',
  '  float d = x - -y + +z; // test the sign',
  '  for (int i = 0; i < N; i++) d += 1e-5;', '',
];
const tokens = (line: string) => line.replace(/\/\/.*/, '').match(/\+\+|--|[+\-*/!<>=]=|&&|\|\||<<|>>|\d+e-\d+|\w+|\S/g);
for (const prefix of ['const v = /* glsl */ ', 'vertexShader: ', 'fragmentShader: ']) {
  const source = prefix + '`' + body.join('\n') + '`';
  const result = transform(source, id)!;
  assert.ok(result.length < source.length);
  const lines = result.slice(prefix.length + 1, -1).split('\n');
  assert.deepEqual(lines.slice(0, 4), body.slice(0, 4));
  assert.deepEqual(lines.map(tokens), body.map(tokens));
}
for (const untouched of [
  'const text = `https://example.com/test  // keep`',
  'fragmentShader: `float x = ${flag ? a : b}; // complex expression`',
  'vertexShader: `/* block */ float x = 1.;`',
]) assert.equal(transform(untouched, id), untouched);
for (const other of ['/app/src/game/ui.ts', '/app/node_modules/pkg/src/gfx/lib.ts'])
  assert.equal(transform('vertexShader: `float x = 1.;`', other), undefined);

// Compare the actual shipped registry, including every unroll marker. Keep
// line numbers stable for diagnostics and everything outside GLSL byte-exact.
const threePath = fileURLToPath(import.meta.resolve('three'));
const original = readFileSync(threePath, 'utf8');
const result = transform(original, threePath)!;
assert.ok(original.length - result.length > 5000);
const literal = /^(var|const) ([\w$]+) = ("(?:[^"\\\r\n]|\\[tn])+");$/gm;
const registry = /const ShaderChunk = \{([^}]+)\}/.exec(original)![1];
const entries = new Set([...registry.matchAll(/:\s*([\w$]+)/g)].map(m => m[1]));
const lines = new Map<string, string[]>();
const strip = (source: string, verify: boolean) => source.replace(literal, (decl, kind, name, quoted) => {
  if (!entries.has(name)) return decl;
  const shader: string[] = JSON.parse(quoted).split('\n');
  if (verify) {
    const before = lines.get(name)!;
    assert.deepEqual(shader.map(tokens), before.map(tokens), name);
    before.forEach((line, i) => {
      if (/^\s*(?:#|for\s*\()/.test(line)) assert.equal(shader[i], line, name);
    });
  } else lines.set(name, shader);
  return kind + ' ' + name;
});
assert.equal(strip(original, false), strip(result, true));
assert.equal(lines.size, entries.size);
console.log('Game shaders and', lines.size, 'renderer chunks preserve directives, loops, operators and non-shader code.');
