import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, parseSync, Visitor, type Plugin } from 'vite';

// The game needs no CORS from its own server (Vite's default would answer every localhost origin),
// and no other site may frame it, where a click could land on something it can't see.
const headers = { 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'" };

/** Where the site is published: canonical links, Open Graph URLs, the sitemap. */
export const SITE_URL = (process.env.VITE_SITE_URL || 'https://structs.xyz').replace(/\/+$/, '');
/** The path it lives under: '/' on its own domain, '/<repo>/' as a GitHub project page. Follows
 * SITE_URL's path (scripts/prerender.ts reads it the same way); VITE_BASE overrides. */
export const BASE = ('/' + (process.env.VITE_BASE ?? new URL(SITE_URL).pathname).replace(/^\/+|\/+$/g, '') + '/').replace(/^\/\/$/, '/');
/** The chain endpoint the page talks to first: a preconnect hint in the shell saves it a round trip. */
const LCD_ORIGIN = new URL(process.env.VITE_LCD_URL || 'https://public.testnet.structs.network').origin;

/** Keep the deploy stamp in HTML. A rebuild with identical JS should
 * leave the content hashes of the bridge and all of its imports intact. */
function siteEnvPlugin(): Plugin {
  const buildId = Date.now().toString(36);
  return {
    name: 'structs-site-env',
    transformIndexHtml: (html) => html.replace('%BUILD_ID%', buildId)
      .replaceAll('%SITE_URL%', SITE_URL).replaceAll('%LCD_ORIGIN%', LCD_ORIGIN),
  };
}

/** The installed game can open from a deep link even if the browser
 * never visited the site root. Use a static shell without any page data. */
function offlineShell(): Plugin {
  const worker = fileURLToPath(new URL('./scripts/shell-worker.js', import.meta.url));
  return {
    name:'structs-offline-shell', apply:'build',
    generateBundle: {
      order:'post',
      handler(_,bundle) {
        const index=bundle['index.html'];
        if (index?.type!=='asset') return;
        this.addWatchFile(worker);
        const html=String(index.source).replace(/<!--seo:start-->[\s\S]*?<!--seo:end-->/,'');
        this.emitFile({ type:'asset', fileName:'sw.js',
          source:'const SHELL='+JSON.stringify(html)+';\n'+readFileSync(worker,'utf8') });
      },
    },
  };
}

/** The catalogue arrives with the first frame. Ship the common field
 * names once, preserving optional labels, omitted fields and key order.
 * Leave the source JSON untouched for tools, development and prerender. */
function catalogue(): Plugin {
  const data = fileURLToPath(new URL('./src/data/structTypes.json', import.meta.url));
  const virtual = '\0structs:catalogue';
  return {
    name: 'structs-catalogue', apply: 'build', enforce: 'pre',
    resolveId(source, importer) {
      if (source === './structTypes.json' && importer?.endsWith('/src/data/catalogue.ts')) return virtual;
    },
    load(id) {
      if (id !== virtual) return;
      this.addWatchFile(data);
      const { types, ...meta } = JSON.parse(readFileSync(data, 'utf8')) as { types: Record<string,unknown>[] };
      const keys = types.map(row => Object.keys(row));
      const common: string[] = [];
      for (const key of keys[0] ?? []) {
        if (!keys.every(row => row[common.length] === key)) break;
        common.push(key);
      }
      const rows = types.map(row => common.map(k => row[k]));
      const rest = types.map(row => Object.fromEntries(Object.entries(row).slice(common.length)));
      return `const keys=${JSON.stringify(common)}, labels=${JSON.stringify(rest)};
        export default {...${JSON.stringify(meta)}, types:${JSON.stringify(rows)}.map((row,i)=>
          ({...Object.fromEntries(keys.map((key,j)=>[key,row[j]])),...labels[i]}))}`;
    },
  };
}

/** JS minifiers leave comments and indentation inside our shader strings.
 * Keep directives on their own lines and skip complex JS interpolations. */
function gameShaders(): Plugin {
  const shader = /((?:\/\* glsl \*\/|(?:vertex|fragment)Shader\s*:)\s*`)((?:[^`\\]|\\.)+)`/g;
  const compact = (body: string) => body.split('\n').map(line => {
      if (/^\s*for\s*\(/.test(line) || line.includes('${') || line.trimStart().startsWith('#')) return line;
      // Never join two operators. In particular, preserve x - -y.
      return line.replace(/\/\/.*/, '').trim().replace(/[ \t]+/g, ' ')
        .replace(/ ?([,;(){}?:]) ?/g, '$1')
        .replace(/(?<=[\w.]) (?=[+*/=<>-])|(?<=[+*/=<>-]) (?=[\w.])/g, '');
    }).join('\n');
  return {
    name: 'structs-game-shaders',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      // Three exports its shader registry as named string literals. Only
      // compact known GLSL entries, leaving directives and loop headers
      // intact for the renderer's include expansion and loop unrolling.
      if (id.endsWith('/three/build/three.module.js')) {
        const registry = /const ShaderChunk = \{([^}]+)\}/.exec(code)?.[1];
        if (!registry) return;
        const names = new Set([...registry.matchAll(/:\s*([\w$]+)/g)].map(m => m[1]));
        return code.replace(/^(var|const) ([\w$]+) = ("(?:[^"\\\r\n]|\\[tn])+");$/gm, (source, kind: string, name: string, quoted: string) => {
          if (!names.has(name)) return source;
          const body: string = JSON.parse(quoted);
          return body.includes('/*') ? source : kind + ' ' + name + ' = ' + JSON.stringify(compact(body)) + ';';
        });
      }
      if (!/\/src\/(core|screens|gfx)\/.+\.ts$/.test(id) || id.includes('/node_modules/')) return;
      return code.replace(shader, (source, prefix: string, body: string) => {
        // Allow simple, single-line expressions such as ${radius.toFixed(1)}.
        // Leave their entire lines as authored, including the expressions.
        if (/\\[^`]|\/\*/.test(body) || body.replace(/\$\{[\w.()[\] +*\-]+\}/g, '').includes('${')) return source;
        return prefix + compact(body) + '`';
      });
    },
  };
}

// Three selects built-in programs by a material's runtime name, so the
// bundler cannot see which ones are unreachable. Remove only these entries
// from the two registries. Keep standard, physical and clearcoat shading.
// RoomEnvironment in the lobby also needs Lambert shading.
const unusedMaterials = new Set(['MeshPhongMaterial', 'MeshToonMaterial',
  'MeshMatcapMaterial', 'MeshNormalMaterial', 'MeshDepthMaterial', 'MeshDistanceMaterial', 'ShadowMaterial']);
// The codex pedestal uses clearcoat. No material uses thin-film colors
// or refracts the scene. These three includes are entirely inside the
// corresponding feature guards. Three resolves includes before GLSL
// checks the guards, so keep their keys and supply empty strings.
const unusedOptics = new Set(['iridescence_fragment', 'transmission_fragment', 'transmission_pars_fragment']);
function checkOptics(code: string, id: string) {
  if (!/\.(?:[jt]sx?|mjs)$/.test(id)) return;
  if (id.includes('/node_modules/') ? !id.includes('/three/examples/') : !id.includes('/src/')) return;
  const flag = /\bUSE_(?:IRIDESCENCE\w*|TRANSMISSION\w*|THICKNESSMAP|DISPERSION)\b/;
  const option = /\b(?:iridescence\w*|transmission(?:Map)?|dispersion|thicknessMap)\b/;
  const fail = () => { throw new Error('Restore transmission and iridescence in gameMaterials() before using them in ' + id); };
  if (flag.test(code)) fail();
  if (!option.test(code)) return;
  // Keep chat copy such as "Incoming transmission" and comments intact.
  const check = (name:unknown) => {
    if (typeof name==='string' && /^\w+$/.test(name) && option.test(name)) fail();
  };
  new Visitor({
    Identifier(node) { check(node.name); },
    Literal(node) { check(node.value); },
    TemplateElement(node) { check(node.value.cooked); },
  }).visit(parseSync(id, code).program);
}
function gameMaterials(code: string, id: string) {
  const programs = new Set([...unusedMaterials].map(name => name.replace(/^Mesh|Material$/g,'').toLowerCase()));
  const chunks = /^(?:(?:meshphong|meshtoon|meshmatcap|meshnormal|depth|distance|shadow)_(?:frag|vert)|lights_(?:toon|phong)_(?:pars_)?fragment|gradientmap_pars_fragment|shadowmask_pars_fragment)$/;
  const parts: string[] = [];
  let start = 0;
  for (const node of parseSync(id, code).program.body) {
    if (node.type !== 'VariableDeclaration') continue;
    for (const { id, init } of node.declarations) {
      if (id.type !== 'Identifier' || !['ShaderLib','ShaderChunk'].includes(id.name) || init?.type !== 'ObjectExpression') continue;
      parts.push(code.slice(start, init.start), '{');
      const fields = init.properties.filter(p => p.type !== 'Property' || p.computed || p.key.type !== 'Identifier' ||
        !(id.name === 'ShaderLib' ? programs.has(p.key.name) : chunks.test(p.key.name)));
      parts.push(fields.map(p => id.name==='ShaderChunk' && p.type==='Property' && !p.computed &&
        p.key.type==='Identifier' && unusedOptics.has(p.key.name) ? p.key.name+':""' :
        code.slice(p.start, p.end)).join(',\n'), '}');
      start = init.end;
    }
  }
  return parts.join('') + code.slice(start);
}

/** Worlds are made from recipes. We never read or write Three's scene
 * file format. Its serializers keep the geometry and curve registries
 * reachable even when no loader is imported. Keep math types intact:
 * Three uses JSON.stringify to copy userData, including colors. */
function rendererAssets(): Plugin {
  const isCore = (id: string) => id.endsWith('/node_modules/three/build/three.core.js');
  return {
    name: 'structs-renderer-assets', apply: 'build', enforce: 'pre',
    transform(code, id) {
      checkOptics(code, id);
      // Helion renders to a canvas. The normal animation loop belongs to
      // WebGLRenderer itself. Skip the unused headset session, controller
      // and depth-camera code, keeping its off-session interface for the
      // background, reflections, loop setup and renderer disposal.
      if (id.endsWith('/node_modules/three/build/three.module.js')) {
        // Contact shadows are drawn by the game. Three's shadow pass is
        // disabled on every scene. Keep its defaults for context restore,
        // mirror passes and shader selection without creating unused maps.
        return gameMaterials(code,id).replace(/^(var|const) (shadowmap_pars_(?:fragment|vertex)) = ("[^"\r\n]+");$/gm,
          (source, kind, name, quoted) => {
            // Skip the disabled shadow samplers in every physical material.
            // These chunks end with one guard, verified by shaders.test.
            // Nested #endif lines can be indented or flush left.
            const shader: string = JSON.parse(quoted);
            const start = shader.indexOf('\n#ifdef USE_SHADOWMAP\n'), end = shader.trimEnd();
            if (start<0 || !end.endsWith('\n#endif')) return source;
            return kind + ' ' + name + ' = ' + JSON.stringify(shader.slice(0,start+1)+shader.slice(end.length)) + ';';
          }).replace('new WebXRManager( _this, _gl )',`Object.assign(new EventDispatcher(), {
          enabled:false, isPresenting:false, getEnvironmentBlendMode(){}, setAnimationLoop(){}, dispose(){}
        })`).replace('new WebGLShadowMap( _this, objects, capabilities )',
          '{enabled:false,autoUpdate:true,needsUpdate:false,type:PCFShadowMap,render(){}}');
      }
      if (!isCore(id)) return;
      const assets = new Set(['Object3D', 'Material', 'Texture', 'TextureSource', 'LightShadow',
        'Skeleton', 'BufferGeometry', 'BufferAttribute', 'InterleavedBuffer', 'InterleavedBufferAttribute']);
      const parts: string[] = [];
      let start = 0;
      for (const node of parseSync(id, code).program.body) {
        if (node.type !== 'ClassDeclaration' || !node.id) continue;
        const parent = node.superClass;
        if (parent?.type === 'Identifier' && assets.has(parent.name)) assets.add(node.id.name);
        if (!assets.has(node.id.name)) continue;
        for (const method of node.body.body) {
          if (method.type !== 'MethodDefinition' || method.computed || method.key.type !== 'Identifier') continue;
          if (method.key.name !== 'toJSON' && method.key.name !== 'fromJSON') continue;
          parts.push(code.slice(start, method.start));
          start = method.end;
        }
      }
      return parts.join('') + code.slice(start);
    },
    generateBundle(_, bundle) {
      // Catch loaders brought in indirectly, including by a new addon.
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue;
        for (const [id, mod] of Object.entries(chunk.modules)) {
          if (!isCore(id)) continue;
          const loader = mod.renderedExports.find(name => name === 'ObjectLoader' || name === 'MaterialLoader');
          if (loader) throw new Error('Remove rendererAssets() before using Three’s ' + loader);
          const material = mod.renderedExports.find(name => unusedMaterials.has(name));
          if (material) throw new Error('Restore the built-in shader for ' + material + ' in gameMaterials()');
        }
      }
    },
  };
}

// The caller and its static imports are loaded by the time it can open
// another view. Don't emit the same URLs in every lazy import table.
// Vite handles CSS separately, and the initial HTML keeps all its preloads.
const initial = new Set<string>();
const loaded = new Map<string,Set<string>>();
const scriptsOnly = new Set<string>();
function staticImports(): Plugin {
  return {
    name: 'structs-static-imports',
    apply: 'build',
    generateBundle: {
      order: 'pre',
      handler(_, bundle) {
        loaded.clear();
        scriptsOnly.clear();
        initial.clear();
        for (const [name, chunk] of Object.entries(bundle)) {
          if (chunk.type !== 'chunk') continue;
          let css = false;
          const seen = new Set<string>();
          function visit(id: string) {
            if (seen.has(id)) return;
            seen.add(id);
            const dep = bundle[id];
            if (dep?.type === 'chunk') {
              if (dep.viteMetadata?.importedCss.size) css = true;
              dep.imports.forEach(visit);
            }
          }
          visit(name);
          if (!css) scriptsOnly.add(name);
          if (chunk.dynamicImports.length) loaded.set(name, seen);
        }
      },
    },
  };
}

// Most optional views have just one or two lazy imports. Vite gives
// each view its own index and lookup function. Inline those small lists
// in place, retaining every JS and CSS preload in exactly the same order.
function shortPreloads(): Plugin {
  const header = /^const __vite__mapDeps=\(i,m=__vite__mapDeps,d=\(m\.f\|\|\(m\.f=(\[[^\]]*\])\)\)\)=>i\.map\(i=>d\[i\]\);\n?/;
  return {
    name: 'structs-short-preloads', apply: 'build', enforce: 'post',
    augmentChunkHash(chunk) { return chunk.dynamicImports.length ? 'short-preloads-1' : ''; },
    generateBundle: {
      order:'post',
      handler(output,bundle) {
        if (output.sourcemap || output.format!=='es') return;
        for (const chunk of Object.values(bundle)) {
          if (chunk.type!=='chunk') continue;
          const match=header.exec(chunk.code);
          if (!match) continue;
          try {
            const deps:unknown[]=JSON.parse(match[1]);
            if (!deps.every(file=>typeof file==='string' && Object.hasOwn(bundle,file))) continue;
            const body=chunk.code.slice(match[0].length);
            const parsed=parseSync('preloads.js',body);
            if (parsed.errors.length) continue;
            // An identical string in a message, regular expression or
            // member call is not a reference to Vite's list helper.
            let code='', start=0;
            new Visitor({CallExpression(node) {
              if (node.callee.type!=='Identifier' || node.callee.name!=='__vite__mapDeps' ||
                  node.optional || node.arguments.length!==1) return;
              const list=node.arguments[0];
              if (list.type!=='ArrayExpression') return;
              const paths=[];
              for (const id of list.elements) {
                if (id?.type!=='Literal' || typeof id.value!=='number' ||
                    !Number.isInteger(id.value) || id.value<0 || id.value>=deps.length) return;
                paths.push(deps[id.value]);
              }
              code+=body.slice(start,node.start)+JSON.stringify(paths);
              start=node.end;
            }}).visit(parsed.program);
            code+=body.slice(start);
            // Repeated paths compress well in transit. Keep the index for
            // long lists that would noticeably increase parsing work.
            if (code.length<=chunk.code.length*1.02 && !code.includes('__vite__mapDeps')) chunk.code=code;
          } catch { /* Keep Vite's original output if the helper format changes. */ }
        }
      },
    },
  };
}

export default defineConfig({
  // Absolute: screens live at real paths (/codex/5), so asset URLs must not be relative to them.
  // Under a base path the app adds it itself (src/core/base.ts).
  base: BASE,
  plugins: [siteEnvPlugin(), catalogue(), gameShaders(), rendererAssets(), staticImports(), shortPreloads(), offlineShell()],
  build: {
    modulePreload: {
      resolveDependencies(file, deps, { hostType, hostId }) {
        if (hostType === 'html') {
          initial.clear();
          initial.add(file);
          deps.forEach(dep => initial.add(dep));
          return deps;
        }
        const have = loaded.get(hostId);
        // Without styles, Vite invokes import() immediately. Preload its
        // dependencies in parallel and let the import fetch the module.
        // With styles, keep the module preload while Vite waits for CSS.
        return deps.filter(dep => !initial.has(dep) && !have?.has(dep) && !(dep === file && scriptsOnly.has(file)));
      },
    },
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      optimization: { inlineConst: true },
      output: {
        // Keep screen names in traces. Use just the content hash for
        // shared chunks, optional helpers and their style imports.
        chunkFileNames: chunk => chunk.isDynamicEntry && chunk.facadeModuleId?.includes('/src/screens/')
          ? 'assets/[name]-[hash].js' : 'assets/[hash].js',
        assetFileNames: asset => asset.names.includes('helion.css') ? 'assets/helion-[hash].css' : 'assets/[hash][extname]',
        // Group session and transaction code with the tiny ID and keyboard
        // helpers shared by the bridge and more than ten other chunks.
        // Three stays separate and screens load on demand.
        codeSplitting: { groups: [
          // Only the shared renderer, shaders and post stack belong at
          // startup. Camera controls and environment tools follow their views.
          { name: 'three', test: /\/three\/(build\/|examples\/jsm\/(postprocessing|shaders)\/)|\/src\/gfx\/stream\.ts$/, priority: 2, includeDependenciesRecursively: false },
          // A flight link or yard return does not need the battle simulator.
          { name: 'sim', test: /\/src\/sim\/(turning|escortTurn|fleets)\.ts$/, includeDependenciesRecursively: false },
          { name: 'range', test: /\/src\/(sim\/(battleLink|trials)|game\/(practice|watch\/return))\.ts$/, includeDependenciesRecursively: false },
          // Share one request for movement, target selection and attack
          // when entering the field, scouting or preparing a launch.
          { name: 'aim', test: /\/src\/(game\/(bridgeOrders|bridgeReadiness|bridgeFight|helionMove)|screens\/helion(Targeting|Controls))\.ts$/, includeDependenciesRecursively: false },
          // Ship the naming checks on the same request as the naming form.
          { name: 'homeName', test: /\/src\/(game|screens)\/homeName\.ts$/, includeDependenciesRecursively: false },
          // Both battle views need the receipt decoder and the same weapon effects.
          { name: 'combat', test: /\/src\/(game\/harborBattle|gfx\/harborFire)\.ts$/, includeDependenciesRecursively: false },
          // Both fronts share targeting. Crew, orders and supplies share a
          // second, on-demand sheet so crossing panels needs only their JS.
          { name: 'combatStyles', test: /\/src\/styles\/helion(Raid|Field)\.css$/, includeDependenciesRecursively: false },
          { name: 'dockStyles', test: /\/src\/styles\/helion(Crew|Guilds|Helpers|Work|Supply|Trade|Directory|Orders)\.css$/, includeDependenciesRecursively: false },
          // Reuse the same review on both sides of a guild invitation and
          // keep helper previews with the rules they actually execute.
          { name: 'membership', test: /\/src\/game\/(guildMove|helionAdmission)\.ts$/, includeDependenciesRecursively: false },
          { name: 'planning', test: /\/src\/(game\/replicantPlan|ui\/replicantReview)\.ts$/, includeDependenciesRecursively: false },
          { name: 'bridge', test: /\/src\/(game\/(bridge|bridgeYard|voyage|fieldSlots|homeworld|landfall|helionMemory|helionLife)|wallet\/productionReview)\.ts$/, includeDependenciesRecursively: false },
          { name: 'lexicon', test: /\/src\/(ui|data)\/glossary\.ts$/, includeDependenciesRecursively: false },
          { name: 'feeds', test: /\/src\/ui\/economy\/(crewShare|deliveryReview|depotRisk|rentalExit|data)\.ts$/, includeDependenciesRecursively: false },
          { name: 'reports', test: /\/src\/game\/watch\/(scout|brief|store)\.ts$/, includeDependenciesRecursively: false },
          // A live crew dispatch always reads the calls. Keep the two
          // together so the first signal costs one request.
          { name: 'calls', test: /\/src\/game\/helion(Crew|Dispatch)\.ts$/, includeDependenciesRecursively: false },
          { name: 'client', test: /\/src\/(game\/(empire|economy|record|actions|depotId)|chain\/(commander|vault)|chat\/matrix|guild\/session|ui\/(icons|vault|keepFocus)|core\/(nav|touch)|pow\/pow)\.ts$/, priority: 1 },
        ] },
      },
    },
  },
  worker: { format: 'es' },
  server: { port: 5173, host: true, cors: false, headers },
  preview: { cors: false, headers },
});
