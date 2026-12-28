import assert from 'node:assert/strict';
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
const tokens = (line: string) => line.replace(/\/\/.*/, '').match(/\+\+|--|\+=|\d+e-\d+|\w+|\S/g);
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
console.log('Game shaders preserve directives, interpolation, operators and non-shader templates.');
