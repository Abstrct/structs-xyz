/** Compare matching offline helionEndurance runs. Only emit known counters. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const phases = ['harbor', 'blockade', 'orbit', 'choice', 'defenses', 'return'];
const switches = ['home-alarm', 'raid-home', 'tab-fleet', 'raid-surface'];
const usage = 'node scripts/studio/helionCompare.mjs BEFORE AFTER [--json]';
const rate = (n, d) => d ? Math.round(100 * n / d) / 100 : null;
const map = (keys, fn) => Object.fromEntries(keys.map(k => [k, fn(k)]));
function number(n, key) {
  if (!Number.isFinite(n) || n < 0) throw Error('Invalid or missing ' + key);
  return n;
}
const fields = (row, keys) => map(keys, k => number(row?.[k], k));

function cadence(frames, taps) {
  const {samples, fps, p95Ms, worstMs, over50ms} = fields(frames, ['samples','fps','p95Ms','worstMs','over50ms']);
  if (!samples) throw Error('Missing frame samples');
  const clicks = taps && number(taps.samples, 'click samples');
  return {
    callbacks:samples, callbackHz:fps, callbackP95Ms:p95Ms, callbackWorstMs:worstMs,
    hitches:over50ms, hitchesPer1000:rate(over50ms * 1000, samples),
    clicks:clicks ?? null, clickP95Ms:clicks ? number(taps.p95Ms, 'click p95') : null,
  };
}

// The profiler counts engine draws separately from animation callbacks. Weight
// phase means by actual draws, and use the raw byte totals, not rounded rates.
function profile(rows) {
  const sum = fn => rows.reduce((total, row) => total + fn(row), 0);
  const frames = sum(r => number(r?.drawCalls?.count, 'draws'));
  const updates = sum(r => number(r.updateMs?.count, 'updates'));
  const paints = sum(r => number(r.paintMs?.count, 'paints'));
  const mean = key => rate(sum(r => r.drawCalls.count ? r.drawCalls.count * number(r[key]?.mean, key) : 0), frames);
  const work = map(['bufferBytes','subBytes','newBuffers','newPrograms','worldBuilds','storageReads','pinWrites'],
    k => sum(r => number(r[k], k)));
  return {
    frames, updates, paints, ...work,
    callsPerFrame:mean('drawCalls'), trianglesPerFrame:mean('triangles'),
    bufferBytesPerFrame:rate(work.bufferBytes, frames), subBytesPerFrame:rate(work.subBytes, frames),
    uploadBytesPerFrame:rate(work.bufferBytes + work.subBytes, frames), pinWritesPerFrame:rate(work.pinWrites, updates),
  };
}

function summarize(r) {
  // The adaptive renderer can change the canvas size without a viewport change.
  const sizes = Object.entries(r.renderSizes ?? {}).filter(([key, count]) =>
    /^[0-9]+×[0-9]+$/.test(key) && Number.isSafeInteger(count) && count >= 0);
  const controls = r.controls ? map(['before','after'], k => ({
    ...cadence(r.controls[k]?.frames), ...fields(r.controls[k], ['visibilityChanges']),
  })) : null;
  const combined = r.profile ? {
    ...profile(phases.map(k => r.profile.phases?.[k])),
    totals:fields(r.profile.totals, ['TaskDurationMs','ScriptDurationMs','LayoutDurationMs','RecalcStyleDurationMs','LayoutCount','RecalcStyleCount']),
  } : null;
  return {
    laps:r.checkpoints.length, seconds:number(r.checkpoints.at(-1)?.seconds, 'elapsed seconds'),
    ...cadence(r.frames, r.clickToSecondFrame), ...fields(r, ['contextLosses','visibilityChanges']),
    peak:fields(r.peak, ['calls','triangles','geometries','textures']), renderSizes:sizes.length ? Object.fromEntries(sizes) : null,
    controls, profile:combined,
    frontSwitches:r.frontSwitches ? map(switches, k => cadence(r.frontSwitches[k], r.frontSwitches[k]?.clickToSecondFrame)) : null,
    phases:map(phases, k => ({
      ...cadence(r.scenes?.[k], r.scenes?.[k]?.clickToSecondFrame),
      profile:r.profile ? profile([r.profile.phases[k]]) : null,
    })),
  };
}

function settings(r, profiled) {
  if (r.quick !== profiled || Boolean(r.profile) !== profiled) throw Error('Profile does not match filename');
  for (const group of profiled ? [r.scenes, r.profile.phases] : [r.scenes]) {
    if (!group || Object.keys(group).length !== phases.length || phases.some(k => !group[k]))
      throw Error('Expected all six Helion phases');
  }
  if (!Array.isArray(r.checkpoints) || !r.checkpoints.length) throw Error('Missing laps');
  if (!Array.isArray(r.viewport) || r.viewport.length !== 2 || !r.viewport.every(n => Number.isInteger(n) && n > 0))
    throw Error('Invalid viewport');
  if (!['metal','swiftshader'].includes(r.gl)) throw Error('Unknown GL backend');
  const {viewport, dpr, gl, cpuThrottle = 1, input = 'mouse'} = r;
  if (!['mouse','touch'].includes(input)) throw Error('Unknown input mode');
  if (!number(dpr, 'dpr') || number(cpuThrottle, 'cpuThrottle') < 1) throw Error('Invalid dpr or cpuThrottle');
  return {viewport, dpr, gl, cpuThrottle, input};
}

export function compare(before, after) {
  const comparisons = [];
  for (const mode of ['long','quick-profile']) for (const view of ['desktop','phone']) {
    const profiled = mode === 'quick-profile';
    const file = view + (profiled ? '-quick-profile' : '') + '.json';
    const paths = [join(before, file), join(after, file)];
    if (!paths.some(path => existsSync(path))) continue;
    const [a, b] = paths.map((path, i) => {
      try { return JSON.parse(readFileSync(path, 'utf8')); }
      catch { throw Error('Missing or unreadable ' + (i ? 'after ' : 'before ') + file); }
    });
    const left = settings(a, profiled), right = settings(b, profiled);
    for (const key of Object.keys(left)) {
      if (String(left[key]) !== String(right[key])) throw Error(file + ' mismatched ' + key);
    }
    if (profiled && a.checkpoints.length !== b.checkpoints.length) throw Error(file + ' mismatched profiled lap counts');
    comparisons.push({mode, view, ...left, before:summarize(a), after:summarize(b)});
  }
  if (!comparisons.length) throw Error('No long or quick-profile reports found');
  return {version:1, comparisons};
}

function print({mode, view, viewport, dpr, gl, cpuThrottle, input, before:a, after:b}) {
  console.log('\n' + [mode, view, input, viewport.join('×') + ' @ ' + dpr + 'x', gl, 'CPU ' + cpuThrottle + 'x'].join(' · '));
  const pair = (x, y) => (x ?? '—') + '→' + (y ?? '—');
  function counts(x, y, keys) {
    console.log(keys.map(k => k + ' ' + pair(x[k], y[k])).join('  '));
  }
  counts(a, b, ['laps','seconds','contextLosses','visibilityChanges']);
  counts(a.peak, b.peak, ['calls','triangles','geometries','textures']);
  if (a.renderSizes || b.renderSizes) {
    const sizes = r => r.renderSizes && Object.entries(r.renderSizes).map(([size,n]) => size + ' (' + n + ')').join(', ');
    console.log('Canvas size (callbacks) ' + pair(sizes(a), sizes(b)));
  }
  const rows = [['all', a, b], ...phases.map(k => [k, a.phases[k], b.phases[k]])];
  function table(names, keys, data) {
    const lines = [['phase', ...names], ...data.map(([label,x,y]) => [label, ...keys.map(k => pair(x?.[k], y?.[k]))])];
    const widths = lines[0].map((_, i) => Math.max(...lines.map(row => row[i].length)));
    for (const line of lines) console.log(line.map((v, i) => i ? v.padStart(widths[i]) : v.padEnd(widths[i])).join('  '));
  }
  const blank = a.controls || b.controls ? ['before','after'].map(k => ['blank ' + k, a.controls?.[k], b.controls?.[k]]) : [];
  const fronts = a.frontSwitches || b.frontSwitches ? switches.map(k => ['choice / ' + k, a.frontSwitches?.[k], b.frontSwitches?.[k]]) : [];
  table(['callbacks','Hz','p95 ms','worst ms','>50 ms','per 1k','clicks','click p95 ms'],
    ['callbacks','callbackHz','callbackP95Ms','callbackWorstMs','hitches','hitchesPer1000','clicks','clickP95Ms'], [...rows, ...fronts, ...blank]);
  if (a.profile) {
    counts(a.profile, b.profile, ['updates','paints','newBuffers','newPrograms','worldBuilds','storageReads','pinWrites']);
    counts(a.profile.totals, b.profile.totals, ['TaskDurationMs','ScriptDurationMs','LayoutCount','RecalcStyleCount']);
    table(['drawn frames','calls/frame','triangles/frame','data B/frame','sub B/frame','total B/frame','pins/update'],
      ['frames','callsPerFrame','trianglesPerFrame','bufferBytesPerFrame','subBytesPerFrame','uploadBytesPerFrame','pinWritesPerFrame'],
      rows.map(([k,x,y]) => [k, x.profile, y.profile]));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2), dirs = args.filter(a => a !== '--json');
  try {
    if (dirs.length !== 2 || dirs.some(d => d.startsWith('--'))) throw Error(usage);
    const result = compare(...dirs);
    if (args.includes('--json')) console.log(JSON.stringify(result));
    else {
      console.log('Before → after. Browser callbacks, click to second callback, hitches per 1,000 callbacks. Resource counts are peaks.');
      result.comparisons.forEach(print);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
