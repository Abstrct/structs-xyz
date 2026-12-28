import { defineConfig, type Plugin } from 'vite';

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

/** %SITE_URL% and %LCD_ORIGIN% in index.html come from the build environment. */
function siteEnvPlugin(): Plugin {
  return {
    name: 'structs-site-env',
    transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', SITE_URL).replaceAll('%LCD_ORIGIN%', LCD_ORIGIN),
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

// The entry and its static imports are already loaded when a screen
// requests an optional feature. Avoid repeating those URLs on every
// route. Leave Vite's initial preload tags and all CSS in place.
const initial = new Set<string>();

export default defineConfig({
  // Absolute: screens live at real paths (/codex/5), so asset URLs must not be relative to them.
  // Under a base path the app adds it itself (src/core/base.ts).
  base: BASE,
  plugins: [siteEnvPlugin(), gameShaders()],
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
  build: {
    modulePreload: {
      resolveDependencies(file, deps, { hostType }) {
        if (hostType === 'html') {
          initial.clear();
          initial.add(file);
          deps.forEach(dep => initial.add(dep));
          return deps;
        }
        return deps.filter(dep => !initial.has(dep));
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
        assetFileNames: 'assets/[hash][extname]',
        // Group session and transaction code with the tiny ID and keyboard
        // helpers shared by the bridge and more than ten other chunks.
        // Three stays separate and screens load on demand.
        codeSplitting: { groups: [
          { name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/, priority: 2 },
          // Keep the homeworld checks with the shared colony and slot data.
          { name: 'colony', test: /\/src\/game\/(homeworld|landfall)\.ts$/, includeDependenciesRecursively: false },
          // Field controls share the bridge's slot rules. The pilot log
          // also reads the same reports used by Guild Watch.
          { name: 'bridge', test: /\/src\/game\/(bridge|bridgeYard|voyage|fieldSlots)\.ts$/, includeDependenciesRecursively: false },
          { name: 'feeds', test: /\/src\/ui\/economy\/(crewShare|deliveryReview)\.ts$/, includeDependenciesRecursively: false },
          { name: 'reports', test: /\/src\/game\/watch\/(scout|brief|store)\.ts$/, includeDependenciesRecursively: false },
          { name: 'client', test: /\/src\/(game\/(empire|economy|record|actions|depotId)|chain\/(commander|vault)|chat\/matrix|guild\/session|ui\/(icons|vault|keepFocus)|core\/(nav|touch)|pow\/pow)\.ts$/, priority: 1 },
        ] },
      },
    },
  },
  worker: { format: 'es' },
  server: { port: 5173, host: true, cors: false, headers },
  preview: { cors: false, headers },
});
