import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import config from '../vite.config';

// Bundle compaction must leave every mechanic, omitted label and key in
// the same position as the direct JSON import used by server-side tools.
const catalogue=config.plugins?.find((p): p is Plugin => !!p && 'name' in p && p.name==='structs-catalogue');
assert.ok(catalogue && typeof catalogue.resolveId==='function' && typeof catalogue.load==='function');
const source='./structTypes.json';
const locate=catalogue.resolveId as (source:string,importer:string)=>string|undefined;
assert.equal(locate(source,'/other/file.ts'),undefined);
const catalogueId=locate(source,'/app/src/data/catalogue.ts');
assert.ok(catalogueId);
let watched='';
const load=catalogue.load as (this:{addWatchFile:(file:string)=>void},id:string)=>string;
const built=load.call({addWatchFile:file=>{watched=file;}},catalogueId);
assert.equal(watched,fileURLToPath(new URL('../src/data/structTypes.json',import.meta.url)));
const raw=readFileSync(watched,'utf8');
const data=await import('data:text/javascript;base64,'+Buffer.from(built).toString('base64'));
assert.equal(JSON.stringify(data.default),JSON.stringify(JSON.parse(raw)));
assert.ok(built.length<raw.length/2);
console.log('Production catalogue and direct JSON match, including every optional field.');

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

// Exercise the actual Three module shipped by production. Scene assets
// never cross a JSON boundary. Math values do, including when copying
// uniforms stored in userData on a material.
const assets = config.plugins?.find((p): p is Plugin => !!p && 'name' in p && p.name === 'structs-renderer-assets');
assert.ok(assets?.apply === 'build' && typeof assets.transform === 'function' && typeof assets.generateBundle === 'function');
const trim = assets.transform as (code: string, id: string) => string | undefined;
const corePath = fileURLToPath(new URL('./three.core.js', import.meta.resolve('three')));
assert.equal(trim('class Material { toJSON() {} }', id), undefined);
const core = trim(readFileSync(corePath, 'utf8'), corePath);
assert.ok(core);
const T: typeof import('three') = await import('data:text/javascript;base64,' + Buffer.from(core).toString('base64'));
const model = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial());
for (const item of [model, model.material, model.geometry, new T.Texture()]) assert.equal(item.toJSON, undefined);
assert.equal(T.TubeGeometry.fromJSON, undefined);
model.material.userData.ink = new T.Color(0x16615c);
assert.equal(model.material.clone().userData.ink, 0x16615c);
assert.equal(model.clone().geometry, model.geometry);
assert.deepEqual(new T.Sphere().fromJSON({ center: [1, 2, 3], radius: 4 }).center.toArray(), [1, 2, 3]);
const verify = assets.generateBundle as unknown as (opt: unknown, bundle: unknown) => void;
const withCore = (...renderedExports: string[]) => ({ three: { type: 'chunk', modules: { [corePath]: { renderedExports } } } });
verify({}, withCore('TextureLoader', 'BufferGeometryLoader', 'Mesh'));
for (const loader of ['ObjectLoader', 'MaterialLoader']) assert.throws(() => verify({}, withCore(loader)), new RegExp(loader));
const src = new URL('../src/', import.meta.url);
for (const path of globSync('**/*.ts', {cwd: src})) {
  const code = readFileSync(new URL(path, src), 'utf8');
  if (/from\s*['"]three\b/.test(code))
    assert.doesNotMatch(code, /\.(?:toJSON|fromJSON)\b/, path + ' uses JSON methods. Verify they are available in the renderer.');
}
console.log('Renderer preserves model cloning and value serialization and guards against scene loaders.');

// Only skip the direct preload if the browser can start import() now.
// CSS anywhere in the module's static tree makes Vite wait first.
const imports=config.plugins?.find((p):p is Plugin=>!!p && 'name' in p && p.name==='structs-static-imports');
const generate=imports?.generateBundle;
assert.ok(generate && typeof generate==='object' && generate.order==='pre');
const preload=config.build?.modulePreload;
assert.ok(preload && typeof preload==='object' && preload.resolveDependencies);
const resolve=preload.resolveDependencies;
const chunk=(deps:string[]=[],css:string[]=[])=>({
  type:'chunk',imports:deps,dynamicImports:[],viteMetadata:{importedCss:new Set(css)},
});
const bundle={
  'host.js':{...chunk(['common.js']),dynamicImports:['raid.js','crew.js']},
  'common.js':chunk(['shared.js']),
  'shared.js':chunk(['common.js']),
  'raid.js':chunk(['common.js','effects.js']),
  'crew.js':chunk(['common.js','panel.js']),
  'effects.js':chunk(),
  'panel.js':chunk([],['panel.css']),
};
const build=generate.handler as unknown as (_:unknown,b:unknown)=>void;
build({},bundle);
const html={hostId:'index.html',hostType:'html' as const};
const js={hostId:'host.js',hostType:'js' as const};
assert.deepEqual(resolve('boot.js',['always.js'],html),['always.js']);
assert.deepEqual(resolve('raid.js',['raid.js','common.js','shared.js','always.js','effects.js'],js),['effects.js']);
assert.deepEqual(resolve('crew.js',['crew.js','shared.js','panel.js'],js),['crew.js','panel.js']);
build({}, {});
assert.deepEqual(resolve('raid.js',['raid.js','common.js','always.js'],js),['raid.js','common.js','always.js']);
console.log('Preload checks passed for common modules, cycles, nested styles and repeat builds.');
