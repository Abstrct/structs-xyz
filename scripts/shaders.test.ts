import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import config from '../vite.config';

const preloads=config.plugins?.find((p):p is Plugin=>!!p && 'name' in p && p.name==='structs-short-preloads');
assert.ok(preloads?.generateBundle && typeof preloads.generateBundle==='object');
const lists=preloads.generateBundle.handler as (output:{sourcemap:boolean;format:string},bundle:Record<string,unknown>)=>void;
const header='const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["a.css","a.js"])))=>i.map(i=>d[i]);\n';
const rewrite=(code:string,sourcemap=false)=>{
  const chunk={type:'chunk',code};
  lists({sourcemap,format:'es'},{chunk,'a.css':{},'a.js':{}});
  return chunk.code;
};
const calls='show(__vite__mapDeps([1,0]));open(__vite__mapDeps([0,0]));';
assert.equal(rewrite(header+calls),'show(["a.js","a.css"]);open(["a.css","a.css"]);');
assert.equal(rewrite(header+'const text="Nova 🌕";'+calls),'const text="Nova 🌕";show(["a.js","a.css"]);open(["a.css","a.css"]);');
for (const input of [header+calls+'__vite__mapDeps([2])',header+calls+'__vite__mapDeps(list)',
  ...['"__vite__mapDeps([1])"','`__vite__mapDeps([0])`','obj.__vite__mapDeps([1])',
    '((__vite__mapDeps)=>__vite__mapDeps([0]))','__vite__mapDeps([0],[])','__vite__mapDeps([,1])']
    .map(text=>header+calls+'show('+text+');'),
  header.replace('a.css','missing.css')+calls,header.replace('a.js"','a.js')+calls,
  header+'show(__vite__mapDeps(['+'1,'.repeat(50)+'0]));',calls]) assert.equal(rewrite(input),input);
assert.equal(rewrite(header+calls,true),header+calls);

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
for (const path of [id, '/app/node_modules/three/examples/jsm/objects/Glass.js']) {
  for (const source of ['new MeshPhysicalMaterial({transmission:.4})','material.iridescence=1',
    'Object.assign(m,{ "transmissionMap": tex })', 'm["dispersion"]=.25', 'let m={iridescenceThicknessMap}',
    'm[`thicknessMap`]=texture', 'm.defines={USE_TRANSMISSION:1}', 'const frag=`#define USE_IRIDESCENCE`'])
    assert.throws(()=>trim(source,path),/Restore transmission/,source);
  assert.equal(trim('new MeshPhysicalMaterial({clearcoat:.4})',path),undefined);
  assert.equal(trim('/* transmission */say("Incoming transmission")',path),undefined);
}
const flat=trim(result,threePath)!;
assert.equal(trim(result,'/src/project/node_modules/three/build/three.module.js'),flat);
assert.ok(flat && !flat.includes('new WebXRManager('));
const expression=/const xr = (Object\.assign\(new EventDispatcher\(\), \{[^;]+?\}\));/.exec(flat)?.[1];
assert.ok(expression);
const {xr}=await import('data:text/javascript;base64,'+Buffer.from(
  'import {EventDispatcher} from '+JSON.stringify(import.meta.resolve('three'))+';export const xr='+expression
).toString('base64'));
assert.equal(xr.isPresenting,false);
assert.equal(xr.enabled,false);
assert.equal(xr.getEnvironmentBlendMode(),undefined);
assert.equal(xr.setAnimationLoop(()=>assert.fail('Session must not run the canvas animation loop')),undefined);
xr.dispose();
for (const [,member] of flat.matchAll(/\bxr\.(\w+)/g))
  assert.ok(member in xr || ['cameraAutoUpdate','updateCamera','getCamera','getDepthSensingMesh','hasDepthSensing'].includes(member),
    'Check the renderer’s new headset dependency before shipping '+member);
assert.ok(!flat.includes('new WebGLShadowMap('));
// Remove exactly one disabled top-level branch. Preserve spot lighting
// and fail on a renderer upgrade that changes conditional scope.
const optics=['iridescence_fragment','transmission_fragment','transmission_pars_fragment'];
for (const name of ['shadowmap_pars_fragment','shadowmap_pars_vertex',...optics]) {
  const body=(source:string)=>JSON.parse([...source.matchAll(literal)].find(m=>m[2]===name)![3]) as string;
  const guard='#ifdef USE_'+name.split('_')[0].toUpperCase();
  const shader=body(result), start=shader.indexOf(guard);
  assert.ok(start>=0);
  let depth=0;
  for (const line of shader.slice(start).split('\n')) {
    if (!line.trim()) continue;
    if (/^\s*#if/.test(line)) {
      if (!depth) assert.equal(line,guard);
      depth++;
    }
    else if (/^\s*#endif/.test(line)) assert.ok(depth-- > 0);
    else {
      assert.ok(depth>0);
      if (depth===1) assert.doesNotMatch(line,/^\s*#el/);
    }
  }
  assert.equal(depth,0);
  if (optics.includes(name)) {
    assert.equal(start,0);
    continue;
  }
  const active=shader.slice(0,start);
  assert.match(active,/vSpotLightCoord/);
  const expected=active+shader.slice(shader.trimEnd().length);
  assert.equal(body(flat),expected);
  const unindented=shader.replace(/^\s+#endif$/gm,'#endif');
  const source='const '+name+' = '+JSON.stringify(unindented)+';';
  assert.equal(body(trim(source,threePath)!),expected);
}
const defaults=/shadowMap = (\{enabled:false,[^;]+?\});/.exec(flat)?.[1];
assert.ok(defaults);
const {pass,PCFShadowMap}=await import('data:text/javascript;base64,'+Buffer.from(
  'import {PCFShadowMap} from '+JSON.stringify(import.meta.resolve('three'))+';export {PCFShadowMap};export const pass='+defaults
).toString('base64'));
assert.equal(pass.enabled,false);
assert.equal(pass.autoUpdate,true);
assert.equal(pass.needsUpdate,false);
assert.equal(pass.type,PCFShadowMap);
assert.equal(pass.render([],null,null),undefined);
for (const [,member] of flat.matchAll(/\bshadowMap\.(\w+)/g))
  assert.ok(member in pass,'Check shadow map usage before shipping '+member);
const corePath = fileURLToPath(new URL('./three.core.js', import.meta.resolve('three')));
// Run the compacted module itself. Each retained program needs both
// stages and every nested include, even outside the main Helion view.
const browserModule=flat.replaceAll("'./three.core.js'", JSON.stringify(new URL('./three.core.js',import.meta.resolve('three')).href));
const renderer: typeof import('three') & {resolveIncludes:(s:string)=>string}=await import('data:text/javascript;base64,'+
  Buffer.from(browserModule+'\nexport {resolveIncludes};').toString('base64'));
const omitted=['phong','toon','normal','matcap','depth','distance','shadow'];
const vanilla=await import('three');
assert.deepEqual(Object.keys(renderer.ShaderLib),Object.keys(vanilla.ShaderLib).filter(name=>!omitted.includes(name)));
assert.ok(renderer.ShaderLib.lambert,'RoomEnvironment in the lobby uses Lambert lighting');
for (const [name,program] of Object.entries(renderer.ShaderLib)) {
  assert.ok(program.vertexShader && program.fragmentShader,name);
  assert.deepEqual(Object.keys(program.uniforms),Object.keys(vanilla.ShaderLib[name].uniforms),name);
}
const allChunks=renderer.ShaderChunk;
assert.deepEqual(Object.entries(allChunks).filter(([,value])=>value==='').map(([key])=>key).sort(),optics);
// Execute Three's include resolver. Empty strings are valid, missing keys
// must still fail, and clearcoat on the physical material must survive.
const resolveShader=renderer.resolveIncludes;
assert.throws(()=>resolveShader('#include <missing>'),/resolve #include/);
for (const name of optics) assert.equal(resolveShader('#include <'+name+'>'),'');
assert.match(resolveShader(renderer.ShaderLib.physical.fragmentShader),/USE_CLEARCOAT/);
function includes(text:string,path:string) {
  for (const [,key] of text.matchAll(/#include\s+<([\w./-]+)>/g))
    assert.ok(Object.hasOwn(allChunks,key),path+' includes '+key);
}
for (const [name,chunk] of Object.entries(allChunks)) includes(chunk,name);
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
for (const material of ['MeshDepthMaterial','MeshDistanceMaterial','MeshNormalMaterial','MeshPhongMaterial',
    'MeshToonMaterial','MeshMatcapMaterial','ShadowMaterial'])
  assert.throws(()=>verify({},withCore(material)),new RegExp(material));
verify({},withCore('MeshLambertMaterial','MeshStandardMaterial','MeshPhysicalMaterial'));
const src = new URL('../src/', import.meta.url);
for (const path of globSync('**/*.ts', {cwd: src})) {
  const code = readFileSync(new URL(path, src), 'utf8');
  trim(code,'/app/src/'+path);
  if (path.startsWith('gfx/')) includes(code,path);
  assert.doesNotMatch(code,/\b(?:ShaderLib|ShaderChunk)\b/,path+' accesses the shader registry directly. Review gameMaterials before use.');
  assert.doesNotMatch(code,/\.xr\.(?!(?:enabled|isPresenting)\b)|\.xr\.enabled\s*=\s*true|\bWebXRManager\b/,
    path+' needs the full WebXR manager. Restore it in rendererAssets before adding headset support.');
  assert.doesNotMatch(code,/\.shadowMap\b(?!\.autoUpdate\b)|\.(?:castShadow|receiveShadow)\b|\b(?:WebGLShadowMap|USE_SHADOWMAP)\b/,
    path+' uses Three shadow maps. Restore the shadow pass in rendererAssets before enabling them.');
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
