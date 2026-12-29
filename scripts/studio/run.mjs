/* The studio pipeline: every gate a build passes before it ships, in order, with one report.
 *
 *   lint      typecheck the game and the tools (tsc)
 *   unit      the rules, wallet, chain, economy and learning suites (pnpm test)
 *   parity    the combat port against the original simulator (pnpm test:parity)
 *   soak      hundreds of seeded AI-vs-AI battles: invariants, determinism, balance
 *   build     a production build, with the bundle measured against studio/budgets.json
 *   helion    six player journeys on an isolated production build with captured orders
 *   cert      every screen at TV, desktop and phone: words, text size, targets, frame rate, GPU cost
 *   playtest  a bot with a virtual controller plays from the title to a finished battle
 *   padtour   the same bot reaches every hub tile with the d-pad, A and Back only
 *   smoke     (--smoke) the full online/offline/recovery check against the live testnet
 *   personas  (--personas) twenty player profiles score stability, playability, fun, accessibility, beauty
 *
 * usage: pnpm studio                full run (smoke excluded: it needs the testnet and ~4 min)
 *        pnpm studio --quick        lint, unit, a short soak, a desktop-only cert, playtest
 *        pnpm studio --only=cert,playtest
 *        pnpm studio --smoke        include the smoke test
 * Writes studio/reports/index.html (and the stage reports beside it); exits 1 if any gate fails. */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

const ROOT = new URL('../../', import.meta.url).pathname;
const REPORTS = join(ROOT, 'studio/reports');
mkdirSync(REPORTS, { recursive: true });
const args = process.argv.slice(2);
const quick = args.includes('--quick');
const only = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const BUDGETS = JSON.parse(readFileSync(join(ROOT, 'studio/budgets.json'), 'utf8'));
const dist = mkdtempSync(join(tmpdir(), 'structs-studio-build-'));

/** Run a command, streaming its last lines; resolves with its exit code and output tail. */
function sh(cmd, argv, env = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, argv, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const take = (d) => { out += d; process.stdout.write(d.toString().split('\n').filter(Boolean).map((l) => '    ' + l).join('\n') + '\n'); };
    p.stdout.on('data', take); p.stderr.on('data', take);
    p.on('close', (code) => resolve({ code: code ?? 1, tail: out.split('\n').filter(Boolean).slice(-8).join('\n') }));
  });
}

// The six-role run takes many minutes. Capture its fixtures alongside the
// build so editing a later scenario cannot test tomorrow’s screen today.
// A sibling of studio keeps the existing project-relative imports intact.
let playable;
async function bundle() {
  if (!playable && (only.includes('helion') || (!only.length && !quick))) {
    playable = mkdtempSync(join(ROOT,'scripts/.helion-studio-'));
    process.once('exit',()=>rmSync(playable,{recursive:true,force:true}));
    cpSync(join(ROOT,'scripts/studio'),playable,{recursive:true});
  }
  const r = await sh('npx', ['vite', 'build', '--outDir', dist, '--emptyOutDir', '--manifest', '--logLevel', 'warn']);
  if (r.code) return r;
  // Count each shared asset once per path. Include the chosen screen, excluding later dynamic imports.
  const assets = join(dist, 'assets');
  const files = readdirSync(assets).map((f) => ({ f, bytes: statSync(join(assets, f)).size, gz: gzipSync(readFileSync(join(assets, f))).length }));
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const entry = files.filter((x) => html.includes(x.f));
  const kb = (n) => Math.round(n / 1024);
  const entryGz = entry.reduce((a, x) => a + x.gz, 0), totalGz = files.reduce((a, x) => a + x.gz, 0);
  const manifest = JSON.parse(readFileSync(join(dist, '.vite/manifest.json'), 'utf8'));
  const routeBytes = (route, ...extras) => {
    const seen = new Set(), paths = new Set(entry.map(x => 'assets/' + x.f));
    const visit = (id) => {
      if (seen.has(id)) return;
      seen.add(id);
      // Rolldown can reuse a named shared chunk as a lazy import when
      // multiple screens import the same controls. Count that chunk too.
      const name = id.split('/').pop().replace(/\.ts$/, '');
      const shared = manifest[id] ? [] : Object.values(manifest).filter(c => c.name === name);
      const chunk = manifest[id] || (shared.length === 1 && shared[0]);
      if (!chunk) throw Error('Cannot identify bundle for ' + id);
      paths.add(chunk.file);
      for (const css of chunk.css || []) paths.add(css);
      for (const dep of chunk.imports || []) visit(dep);
    };
    visit('index.html');
    visit('src/screens/' + route + '.ts');
    for (const extra of extras) visit(extra);
    return files.reduce((sum, x) => sum + (paths.has('assets/' + x.f) ? x.gz : 0), 0);
  };
  const art = ['first-light.webp', 'structs-xyz.svg'].reduce((sum, f) => sum + statSync(join(dist, 'img', f)).size, 0);
  const watchArt = ['watch', 'watch-landfall', 'watch-shipyard', 'watch-sortie'].reduce(
    (sum, f) => sum + statSync(join(dist, 'img', f + '.webp')).size, 0);
  const b = BUDGETS.bundle;
  const drills = ['src/game/mastery/drills.ts', 'src/ui/mastery/rig.ts'];
  const stationArt = Array.from({length:9},(_, i) => statSync(join(dist,'img/mastery/',(i+1)+'.webp')).size);
  const measures = [
    ['largest drill', Math.max(...drills.map(path => routeBytes('mastery', path))), b.masteryGzKB],
    ['station art', Math.max(...stationArt), b.sceneKB],
    ['entry', entryGz, b.entryGzKB], ['galaxy', routeBytes('galaxy'), b.galaxyGzKB],
    ['helion route', routeBytes('helion'), b.helionGzKB], ['live bridge', routeBytes('voyage'), b.liveGzKB],
    ['bridge with return', routeBytes('voyage','src/game/helionReturn.ts'), b.liveGzKB],
    ['homeworld naming', routeBytes('voyage','src/screens/homeName.ts'), b.liveGzKB],
    ['pilot reports', routeBytes('voyage','src/screens/helionDirectory.ts'), b.directoryGzKB],
    ['support and orders drawers', routeBytes('voyage','src/screens/helionSupply.ts'), b.supportGzKB],
    ['guild invitations', routeBytes('voyage','src/screens/helionGuilds.ts','src/ui/economy/depotData.ts'), b.crewGzKB],
    // The crew drawer includes joining, shift reports, escort and scout responses.
    ['crew drawer', routeBytes('voyage','src/screens/helionCrew.ts'), b.crewGzKB],
    ['escort response', routeBytes('voyage','src/screens/helionCrew.ts'), b.crewGzKB],
    ['membership decision', routeBytes('voyage','src/screens/helionCrew.ts','src/screens/helionAdmissions.ts',
      'src/ui/economy/depotData.ts','src/ui/economy/crewPower.ts'), b.admissionsGzKB],
    ['scout response', routeBytes('voyage','src/screens/helionCrew.ts'), b.crewScoutGzKB],
    ['power response', routeBytes('voyage','src/screens/helionCrew.ts','src/screens/helionCrewPower.ts'), b.crewPowerGzKB],
    ['helper drawer', routeBytes('voyage','src/screens/helionHelpers.ts'), b.helpersGzKB],
    ['bridge market', routeBytes('voyage','src/screens/helionTrade.ts','src/ui/economy/market.ts',
      'src/ui/economy/depotData.ts'), b.liveMarketGzKB],
    ['provider', routeBytes('voyage','src/screens/helionTrade.ts','src/ui/economy/market.ts',
      'src/ui/economy/bridgeProvider.ts'), b.liveMarketGzKB],
    ['bridge depot', routeBytes('voyage','src/screens/helionTrade.ts','src/ui/economy/depot.ts'), b.liveDepotGzKB],
    ['shipyard handover', routeBytes('voyage','src/screens/helionTrade.ts','src/ui/economy/depot.ts','src/ui/economy/handover.ts'), b.liveDepotGzKB],
    ['replicants', routeBytes('ops'), b.replicantsGzKB],
    ['live operations', routeBytes('voyage','src/screens/helionOrders.ts'), b.operationsGzKB],
    ['interactive field', routeBytes('voyage','src/screens/helionField.ts',
      'src/gfx/voyageTactics.ts','src/gfx/helionWatch.ts'), b.fieldGzKB],
    ['guard preview', routeBytes('voyage','src/screens/helionField.ts','src/screens/helionCover.ts',
      'src/gfx/voyageTactics.ts','src/gfx/helionWatch.ts'), b.fieldGzKB],
    ['guard depot', routeBytes('voyage','src/screens/helionField.ts','src/screens/helionCover.ts',
      'src/gfx/voyageTactics.ts','src/gfx/helionWatch.ts','src/screens/helionTrade.ts','src/ui/economy/depot.ts'), b.guardDepotGzKB],
    ['scout chart', routeBytes('voyage','src/screens/helionOrders.ts','src/screens/helionScout.ts'), b.operationsGzKB],
    ['raid in orbit', routeBytes('voyage','src/screens/helionRaid.ts','src/gfx/voyageTactics.ts',
      'src/gfx/helionWatch.ts','src/gfx/harborBattle.ts'), b.raidGzKB],
    ['harbor combat', routeBytes('voyage','src/gfx/helionWatch.ts','src/gfx/harborBattle.ts'), b.fieldGzKB],
    ['training', routeBytes('battle/battle'), b.trainingGzKB], ['turn', routeBytes('battle/turn'), b.turnGzKB],
    ['sunrise route', routeBytes('sunrise'), b.sunriseGzKB], ['all', totalGz, b.totalGzKB],
    ['lobby', routeBytes('lobby/lobby'), b.lobbyGzKB], ['command', routeBytes('command'), b.commandGzKB],
    ['trade', routeBytes('economy'), b.tradeGzKB], ['watch route', routeBytes('watch'), b.watchGzKB], ['war', routeBytes('war'), b.warGzKB],
    ['depot', routeBytes('economy', 'src/ui/economy/depot.ts'), b.depotGzKB], ['cover', art, b.coverKB], ['watch art', watchArt, b.watchArtKB],
    ...['homeworld', 'shift', 'sunrise', 'observatory', 'last-light', 'landfall', 'sortie', 'shipyard', 'watch'].map(id => [id, statSync(join(dist, 'img', id + '.webp')).size, b.sceneKB]),
  ];
  const results = measures.map(([id, bytes]) => id + ' ' + kb(bytes) + (['cover', 'station art', 'watch art', 'homeworld', 'shift', 'sunrise', 'observatory', 'last-light', 'landfall', 'sortie', 'shipyard', 'watch'].includes(id) ? ' KB' : ' KB gz'));
  const over = measures.flatMap(([, bytes, limit], i) => bytes > limit * 1024 ? [results[i] + ' > ' + limit] : []);
  const biggest = files.sort((a, z) => z.gz - a.gz).slice(0, 5).map((x) => x.f + ' ' + kb(x.gz) + ' KB').join(', ');
  return { code: over.length ? 1 : 0, tail: results.join(' · ') + ' · biggest: ' + biggest + (over.length ? '\nover budget: ' + over.join('; ') : '') };
}

/** Play each fixture once, even when two perspectives share a journey. Keep a
 * partial report if CI times out. No user-provided dev server or width filter
 * may substitute for this build and its full set of viewports. */
async function helionGate() {
  const profiles = {
    'New commander': ['helion', 'hangar', 'landfall', 'helionIdentity', 'helionOffline'],
    'Returning pilot': ['voyage', 'helionShift', 'helionField', 'harborBattle', 'helionRaid', 'helionLife', 'helionRecovery', 'helionOffline', 'frontierPreviewCheck', 'helionOrders', 'helionMove', 'helionReviewPad', 'helionCrossing', 'helionInterrupt', 'helionAftermath', 'helionWatchRaid', 'rememberRig'],
    'Guild leader': ['helionShift', 'helionOperators', 'helionReviewPad', 'helionRelay', 'helionGuilds', 'helionWatchRaid'],
    'Replicant builder': ['helionOperators', 'helionHelpers'],
    'Energy trader': ['helionShift', 'delivery', 'helionRelay'],
    'Shipbuilder': ['helionField', 'helionAftermath', 'shipment', 'helionRelay'],
  };
  const suites = [...new Set(Object.values(profiles).flat())];
  // Only these five local fixture families supply the observer sheet. Use
  // an empty capture folder inside the frozen run, never yesterday's shots.
  const frames = args.includes('--moments') && mkdtempSync(join(process.env.STUDIO_MOMENTS_DIR || playable, 'frames-'));
  const capture = frames ? Object.fromEntries(['HELION','RIG','FIELD','OPERATOR','TRADE']
    .map(k=>['STUDIO_'+k+'_SHOTS',frames])) : {};
  const checks = {};
  const started = new Date().toISOString();
  function report() {
    const roles = Object.entries(profiles).map(([role, tests]) => ({
      role, tests, status: tests.some(id => checks[id]?.ok === false) ? 'failed' :
        tests.every(id => checks[id]?.ok) ? 'passed' : 'pending',
    }));
    writeFileSync(join(REPORTS, 'helion.json'), JSON.stringify({
      started, scope: 'Automated Chrome fixtures with local data and intercepted orders.',
      outstanding: 'Human playtests, real devices, real-calendar cohort and release approval.',
      roles, checks,
    }, null, 2) + '\n');
    return roles;
  }
  report();
  for (const id of suites) {
    console.log('  ▸ ' + id);
    const start = Date.now();
    const options=id==='helionWatchRaid'?['--delayed']:id==='helionRelay'?['--power','--escort']:[];
    const r = await sh(process.execPath, [join(playable || join(ROOT,'scripts/studio'),id+'.mjs'), ...options], {
      ...capture, STUDIO_DIST: dist, STUDIO_ALT_DIST: '', STUDIO_URL: '', STUDIO_HARBOR_WIDTH: '',
    });
    checks[id] = { ok: r.code === 0, seconds: Math.round((Date.now() - start) / 1000), evidence: r.tail };
    report();
  }
  const failed = suites.filter(id => !checks[id].ok);
  const lines = report().map(r => r.role + ' · ' + r.status);
  if (failed.length) lines.push('Failed fixtures · ' + failed.join(', '));
  else if (frames) {
    const { makeMoments } = await import(pathToFileURL(join(playable, 'moments.mjs')).href);
    makeMoments(frames, join(REPORTS,'first-move'), started);
    lines.push('First move · studio/reports/first-move/index.html');
  }
  return { code: failed.length ? 1 : 0, tail: lines.join('\n') };
}

const STAGES = [
  { id: 'lint', run: () => sh('npx', ['tsc', '--noEmit']).then(async (r) => r.code ? r : sh('npx', ['tsc', '--noEmit', '-p', 'scripts'])) },
  { id: 'unit', run: () => sh('pnpm', ['-s', 'test']) },
  { id: 'parity', skipQuick: true, run: () => sh('pnpm', ['-s', 'test:parity']) },
  { id: 'soak', run: () => sh('npx', ['tsx', 'scripts/studio/soak.test.ts'], quick ? { SOAK_N: '100' } : {}) },
  { id: 'build', run: bundle },
  { id: 'helion', skipQuick: true, run: helionGate },
  { id: 'cert', run: () => sh('node', ['scripts/studio/cert.mjs'], { STUDIO_DIST: dist, ...(quick ? { STUDIO_VIEWS: 'desktop' } : {}) }) },
  // The golden path at every size a player brings: the desktop, the console's 640×480, a phone.
  { id: 'playtest', run: async () => {
    const views = quick ? ['desktop'] : ['desktop', 'tv', 'phone'];
    const runs = [];
    for (const v of views) runs.push(await sh('node', ['scripts/studio/playtest.mjs'], { STUDIO_DIST: dist, STUDIO_VIEW: v }));
    return { code: runs.some((r) => r.code) ? 1 : 0, tail: runs.map((r) => r.tail.split('\n').pop()).join('\n') };
  } },
  // A controller reaches every screen: d-pad, A and Back only, from the title to each hub tile.
  { id: 'padtour', skipQuick: true, run: () => sh('node', ['scripts/studio/padtour.mjs'], { STUDIO_DIST: dist }) },
  { id: 'smoke', optIn: true, run: () => sh('node', ['scripts/smoke.mjs']) },
  // Opt-in (--personas): twenty players put the five pillars to the test (scripts/studio/personas, docs/PERSONAS.md).
  // Six with --quick. Fails on a blocker or a pillar fallen below the saved baseline.
  { id: 'personas', optIn: true, run: () => sh('node', ['scripts/studio/personas/run.mjs', ...(quick ? ['--quick'] : [])], { STUDIO_DIST: dist }) },
  // Opt-in, local: the desktop and TV frames haven't moved since the saved baseline (layout.mjs --save).
  // Not in CI: a Linux runner's fonts measure differently from the machine that saved it.
  { id: 'layout', optIn: true, run: async () => {
    const d = await sh('node', ['scripts/studio/layout.mjs'], { STUDIO_DIST: dist, STUDIO_VIEW: 'desktop' });
    return d.code ? d : sh('node', ['scripts/studio/layout.mjs'], { STUDIO_DIST: dist, STUDIO_VIEW: 'tv' });
  } },
];

const results = [];
const t0 = Date.now();
for (const st of STAGES) {
  if (only.length ? !only.includes(st.id) : (st.optIn && !args.includes('--' + st.id)) || (quick && st.skipQuick)) continue;
  // Stages that serve the build need it, even when --only skips the build stage itself.
  if (['helion', 'cert', 'playtest', 'padtour', 'personas'].includes(st.id) && !existsSync(join(dist, 'index.html'))) {
    console.log('▸ build (needed by ' + st.id + ')');
    const b = await bundle();
    if (b.code) { results.push({ id: 'build', ok: false, s: 0, tail: b.tail }); break; }
  }
  console.log(`▸ ${st.id}`);
  const s0 = Date.now();
  const r = await st.run();
  const res = { id: st.id, ok: r.code === 0, s: Math.round((Date.now() - s0) / 1000), tail: r.tail };
  results.push(res);
  console.log(`${res.ok ? '✓' : '✗'} ${st.id} (${res.s} s)` + (st.id === 'build' || !res.ok ? '\n    ' + res.tail.split('\n').join('\n    ') : ''));
}
rmSync(dist, { recursive: true, force: true });

const read = (f) => { try { return JSON.parse(readFileSync(join(REPORTS, f), 'utf8')); } catch { return null; } };
// Only this run's stages speak: a report left by an earlier run is not today's result.
const ran = new Set(results.filter((r) => r.ok || r.id !== 'build').map((r) => r.id));
const cert = ran.has('cert') ? read(process.env.STUDIO_OFFLINE==='1'?'cert-local/report.json':'cert/report.json') : null, soak = ran.has('soak') ? read('soak.json') : null, play = ran.has('playtest') ? read('playtest.json') : null;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const failed = results.filter((r) => !r.ok);
writeFileSync(join(REPORTS, 'index.html'), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Studio pipeline</title>
<style>
:root{--bg:#0B1240;--card:#16297F;--ink:#fff;--dim:#C9D6FF;--ok:#2DB34A;--fail:#FF3D5A;--accent:#FF6A13}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,sans-serif;padding:24px;max-width:1100px}
h1{font:italic 900 40px/1 system-ui;margin:0 0 4px}.dim{color:var(--dim)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px;margin:20px 0}
.card{background:var(--card);border-radius:18px;padding:14px 16px;border:3px solid transparent}.card.ok{border-color:var(--ok)}.card.fail{border-color:var(--fail)}
.card b{font:italic 900 22px system-ui;display:block}pre{white-space:pre-wrap;font-size:12px;color:var(--dim);margin:8px 0 0;max-height:160px;overflow:auto}
.big{font:italic 900 48px/1 system-ui}.row{display:flex;gap:28px;flex-wrap:wrap;margin:16px 0}a{color:#FFB27A}
</style>
<h1>STUDIO</h1>
<div class="dim">${failed.length ? `${failed.length} gate${failed.length > 1 ? 's' : ''} failed` : 'All gates passed'} · ${Math.round((Date.now() - t0) / 1000)} s · ${new Date().toISOString()}${quick ? ' · quick' : ''}</div>
<div class="row">
${cert ? `<div><div class="big">${cert.summary.words}</div><div class="dim">words on desktop screens${cert.summary.wordsBefore != null ? ` (was ${cert.summary.wordsBefore})` : ''}</div></div>` : ''}
${soak ? `<div><div class="big">${soak.totals.battles}</div><div class="dim">soak battles · ${soak.totals.failures} failures</div></div>` : ''}
${play ? `<div><div class="big">${play.firstShotSeconds ?? '–'} s</div><div class="dim">to the first shot · ${play.inputsToStart ?? '–'} inputs to start · ${esc(play.result || 'no result')}</div></div>` : ''}
</div>
<div class="grid">${results.map((r) => `<div class="card ${r.ok ? 'ok' : 'fail'}"><b>${r.ok ? '✓' : '✗'} ${r.id}</b><span class="dim">${r.s} s</span><pre>${esc(r.tail)}</pre></div>`).join('')}</div>
${play ? `<div class="grid">${['', '-tv', '-phone'].flatMap((t) => [`playtest-battle${t}.jpg`, `playtest-debrief${t}.jpg`]).filter((f) => existsSync(join(REPORTS, f))).map((f) => `<img src="${f}" alt="${f}" style="width:100%;border-radius:14px">`).join('')}</div>` : ''}
<p>${[
  ['helion', 'helion.json', 'Six automated Helion profiles'], ['personas', 'personas/index.html', 'Persona lab'],
  ['cert', process.env.STUDIO_OFFLINE==='1'?'cert-local/index.html':'cert/index.html', 'Cert contact sheet'], ['soak', 'soak.json', 'soak.json'], ['playtest', 'playtest.json', 'playtest.json'],
].filter(([id]) => ran.has(id)).map(([,path,title]) => `<a href="${path}">${title}</a>`).join(' · ')}</p>`);
console.log(`\nstudio: ${failed.length ? '✗ ' + failed.map((r) => r.id).join(', ') + ' failed' : '✓ all gates passed'} · ${Math.round((Date.now() - t0) / 1000)} s · studio/reports/index.html`);
process.exit(failed.length ? 1 : 0);
