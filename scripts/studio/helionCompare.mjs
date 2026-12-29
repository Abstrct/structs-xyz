/** Compare matching offline endurance runs or combat timing files. Only emit known counters. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const phases = ['harbor', 'blockade', 'orbit', 'choice', 'defenses', 'return'];
const switches = ['home-alarm', 'raid-home', 'tab-fleet', 'raid-surface'];
const usage = 'node scripts/studio/helionCompare.mjs BEFORE AFTER [--combat] [--json]';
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

// rAF passes the timestamp of a frame, even when the callback runs
// much later. The diagnostic list keeps only the eight longest delays.
// Count *all* late callbacks, including those after the first minute.
function delivery(r) {
  if (!r.lateCallbacks) return null; // older captures
  if (!Array.isArray(r.lateCallbacks) || !Array.isArray(r.minutes) || !r.minutes.length ||
      !r.minutes.every(m=>integer(m?.frames,0) && integer(m.late,0,m.frames)) ||
      r.minutes.reduce((n,m)=>n+m.frames,0)!==r.frames.samples)
    throw Error('Incomplete callback counts');
  const late=r.minutes.reduce((n,m)=>n+m.late,0);
  if (r.lateCallbacks.length!==Math.min(8,late) ||
      !r.lateCallbacks.every(s=>integer(s?.gapMs,50))) throw Error('Incomplete callback delays');
  return {late, afterFirstMinute:late-r.minutes[0].late,
    worstLateMs:late?Math.max(...r.lateCallbacks.map(s=>s.gapMs)):null};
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
    arrival:r.profile.arrival ? fields(r.profile.arrival,['firstDrawMs','targetsMs','lockMs']) : null,
    totals:fields(r.profile.totals, ['TaskDurationMs','ScriptDurationMs','LayoutDurationMs','RecalcStyleDurationMs','LayoutCount','RecalcStyleCount']),
  } : null;
  return {
    laps:r.checkpoints.length, seconds:number(r.checkpoints.at(-1)?.seconds, 'elapsed seconds'),
    ...cadence(r.frames, r.clickToSecondFrame), ...fields(r, ['contextLosses','visibilityChanges']),
    peak:fields(r.peak, ['calls','triangles','geometries','textures']), renderSizes:sizes.length ? Object.fromEntries(sizes) : null,
    controls, profile:combined, delivery:delivery(r),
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
  for (const mode of ['long','quick-profile','opening-profile']) for (const view of ['desktop','phone']) {
    const profiled = mode !== 'long';
    const file = view + (profiled ? '-'+mode : '') + '.json';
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
    if (mode==='opening-profile' && [a,b].some(r=>r.checkpoints.length!==1 ||
        !(r.profile.arrival?.firstDrawMs>0 && r.profile.arrival.targetsMs>=r.profile.arrival.firstDrawMs && r.profile.arrival.lockMs>0)))
      throw Error('Missing first approach or lock in '+file);
    comparisons.push({mode, view, ...left, before:summarize(a), after:summarize(b)});
  }
  if (!comparisons.length) throw Error('No long, quick-profile or opening-profile reports found');
  return {version:1, comparisons};
}

const actions = ['rejoin','surface','orbit','select','lock','compare','home'];
const signals = ['alarm','counter','incoming'];
const integer = (n, min, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(n) && n >= min && n <= max;
function quantiles(values, label) {
  if (!Array.isArray(values) || values.length !== 3 || !values.every((n,i) =>
    Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER && (!i || n >= values[i-1])))
    throw Error('Invalid or missing ' + label + ' percentiles');
  return values;
}

function combat(path, side) {
  let r;
  try { r = JSON.parse(readFileSync(path, 'utf8')); }
  catch { throw Error('Missing or unreadable ' + side + ' combat report'); }
  if (!r || typeof r !== 'object') throw Error('Invalid combat report');
  if ('diagnostics' in r) throw Error('Use combat reports without diagnostics');
  const {chrome, gl, view, deviceScaleFactor:dpr, cpu, laps, warmup, safety:s, rejoinReads:q, frames:f} = r;
  if (s?.localGetOnly !== true || s.blocked !== 0 || s.orders !== 0 || s.jobs !== 0 || s.audio !== false ||
      q?.freshBeforeControls !== true) throw Error('Expected isolated, silent combat with fresh targets and no orders');
  if (typeof chrome !== 'string' || !/^\d{1,4}(?:\.\d{1,6}){3}$/.test(chrome)) throw Error('Invalid Chrome version');
  if (!['metal','swiftshader'].includes(gl)) throw Error('Unknown GL backend');
  if (view?.mobile !== true || !integer(view.w,1) || !integer(view.h,1)) throw Error('Invalid mobile viewport');
  if (view.dpr !== dpr || ![1,2,3].includes(dpr)) throw Error('Invalid dpr');
  if (!Number.isFinite(cpu) || cpu < 1 || cpu > 20 || !integer(q.rttMs,0,500)) throw Error('Invalid CPU throttle or delay');
  if (warmup !== 1 || !integer(laps,1,30) || !Array.isArray(q.laps) || q.laps.length !== laps)
    throw Error('Invalid combat laps or warmup');
  const visitors=q.visitors ?? 1;
  if (![1,2].includes(visitors)) throw Error('Invalid visitor count');
  const settings = {chrome, gl, viewport:[view.w,view.h], dpr, cpuThrottle:cpu, rttMs:q.rttMs, visitors, laps, warmup};
  const total = (row, key, n = laps) => {
    if (row?.n !== n) throw Error('Invalid ' + key + ' samples');
    return quantiles(row.total,key);
  };
  if (!integer(f?.n,1) || !integer(f.over50,0,f.n)) throw Error('Invalid frame counts');
  let count = 0, peak = 0, duplicates = 0;
  for (const scan of q.laps) {
    const counts = ['planet','player','fleet','struct'].map(k => scan?.counts?.[k]);
    for (const k of ['substation','diversity']) if (scan?.counts?.[k] !== undefined) counts.push(scan.counts[k]);
    if (!counts.every(n => integer(n,1)) || !integer(scan.count,1) || scan.count !== counts.reduce((a,b) => a+b) ||
        !integer(scan.peak,1,scan.count) || !Array.isArray(scan.duplicates) || scan.duplicates.length > scan.count - counts.length ||
        !Number.isSafeInteger(count + scan.count)) throw Error('Invalid rejoin reads');
    count += scan.count;
    peak = Math.max(peak,scan.peak);
    duplicates += scan.duplicates.length;
  }
  return {settings, summary:{
    overall:total(r.overall,'overall',actions.length*laps),
    byTouch:map(actions,k => total(r.byTouch?.[k],k)),
    fixtureToFrame:map(signals,k => total(r.fixtureToFrame?.[k],k)),
    frames:{n:f.n, gap:quantiles(f.gap,'frame gap'), over50:f.over50},
    rejoinReads:{count, peak, duplicates, span:quantiles(q.span,'read span'), releaseToAlarm:quantiles(q.releaseToAlarm,'release to alarm')},
  }};
}

export function compareCombat(before, after) {
  const a = combat(before,'before'), b = combat(after,'after');
  for (const key of Object.keys(a.settings))
    if (String(a.settings[key]) !== String(b.settings[key])) throw Error('Combat reports mismatched ' + key);
  return {version:1, comparisons:[{mode:'combat', view:'phone', input:'touch', ...a.settings, before:a.summary, after:b.summary}]};
}

const pair = (x, y) => (x ?? '—') + '→' + (y ?? '—');
function table(names, keys, data) {
  const lines = [['phase', ...names], ...data.map(([label,x,y]) => [label, ...keys.map(k => pair(x?.[k], y?.[k]))])];
  const widths = lines[0].map((_, i) => Math.max(...lines.map(row => row[i].length)));
  for (const line of lines) console.log(line.map((v, i) => i ? v.padStart(widths[i]) : v.padEnd(widths[i])).join('  '));
}

function printCombat({chrome, gl, viewport, dpr, cpuThrottle, rttMs, visitors, laps, warmup, before:a, after:b}) {
  console.log('Before → after. Touch and fixture times end at CPU submission, before presentation.');
  console.log(['Chrome '+chrome, gl, viewport.join('×')+' @ '+dpr+'x', 'CPU '+cpuThrottle+'x', 'detail delay '+rttMs+' ms',
    visitors+' visiting fleet'+(visitors===1?'':'s'),laps+' measured laps', warmup+' warmup'].join(' · '));
  table(['p50 ms','p95 ms','max ms'],[0,1,2],[
    ['Touch release / all',a.overall,b.overall],
    ['Rejoin / home alarm',a.rejoinReads.releaseToAlarm,b.rejoinReads.releaseToAlarm],
    ['Rejoin / fresh targets',a.byTouch.rejoin,b.byTouch.rejoin],
    ['Rejoin / detail read span',a.rejoinReads.span,b.rejoinReads.span],
    ...actions.slice(1).map(k => ['Touch / '+k,a.byTouch[k],b.byTouch[k]]),
    ...signals.map(k => ['Fixture / '+k,a.fixtureToFrame[k],b.fixtureToFrame[k]]),
    ['Frame gap',a.frames.gap,b.frames.gap],
  ]);
  console.log('Gaps >50 ms',pair(a.frames.over50,b.frames.over50),'of',pair(a.frames.n,b.frames.n),'gaps');
  console.log('Rejoin GETs across laps',pair(a.rejoinReads.count,b.rejoinReads.count),
    '· peak concurrent',pair(a.rejoinReads.peak,b.rejoinReads.peak),'· duplicates',pair(a.rejoinReads.duplicates,b.rejoinReads.duplicates));
}

function print({mode, view, viewport, dpr, gl, cpuThrottle, input, before:a, after:b}) {
  console.log('\n' + [mode, view, input, viewport.join('×') + ' @ ' + dpr + 'x', gl, 'CPU ' + cpuThrottle + 'x'].join(' · '));
  function counts(x, y, keys) {
    console.log(keys.map(k => k + ' ' + pair(x[k], y[k])).join('  '));
  }
  counts(a, b, ['laps','seconds','contextLosses','visibilityChanges']);
  counts(a.peak, b.peak, ['calls','triangles','geometries','textures']);
  if (a.delivery || b.delivery) {
    const metric=k=>pair(a.delivery?.[k], b.delivery?.[k]);
    console.log('Callback arrivals >50 ms',metric('late'),'· after minute one',metric('afterFirstMinute'),
      '· longest late gap in ms',metric('worstLateMs'));
  }
  if (a.renderSizes || b.renderSizes) {
    const sizes = r => r.renderSizes && Object.entries(r.renderSizes).map(([size,n]) => size + ' (' + n + ')').join(', ');
    console.log('Canvas size (callbacks) ' + pair(sizes(a), sizes(b)));
  }
  const rows = [['all', a, b], ...phases.map(k => [k, a.phases[k], b.phases[k]])];
  const blank = a.controls || b.controls ? ['before','after'].map(k => ['blank ' + k, a.controls?.[k], b.controls?.[k]]) : [];
  const fronts = a.frontSwitches || b.frontSwitches ? switches.map(k => ['choice / ' + k, a.frontSwitches?.[k], b.frontSwitches?.[k]]) : [];
  table(['callbacks','Hz','p95 ms','worst ms','>50 ms','per 1k','clicks','click p95 ms'],
    ['callbacks','callbackHz','callbackP95Ms','callbackWorstMs','hitches','hitchesPer1000','clicks','clickP95Ms'], [...rows, ...fronts, ...blank]);
  if (a.profile) {
    if (a.profile.arrival || b.profile.arrival)
      table(['first draw ms','targets ms','lock ms'],['firstDrawMs','targetsMs','lockMs'],[
        ['first orbit',a.profile.arrival,b.profile.arrival],
      ]);
    counts(a.profile, b.profile, ['updates','paints','newBuffers','newPrograms','worldBuilds','storageReads','pinWrites']);
    counts(a.profile.totals, b.profile.totals, ['TaskDurationMs','ScriptDurationMs','LayoutCount','RecalcStyleCount']);
    table(['drawn frames','calls/frame','triangles/frame','data B/frame','sub B/frame','total B/frame','pins/update'],
      ['frames','callsPerFrame','trianglesPerFrame','bufferBytesPerFrame','subBytesPerFrame','uploadBytesPerFrame','pinWritesPerFrame'],
      rows.map(([k,x,y]) => [k, x.profile, y.profile]));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2), paths = args.filter(a => a !== '--json' && a !== '--combat');
  const combatMode = args.includes('--combat');
  try {
    if (paths.length !== 2 || paths.some(d => d.startsWith('--'))) throw Error(usage);
    const result = combatMode ? compareCombat(...paths) : compare(...paths);
    if (args.includes('--json')) console.log(JSON.stringify(result));
    else if (combatMode) printCombat(result.comparisons[0]);
    else {
      console.log('Before → after. Frame timestamps, click to second callback, hitches per 1,000 callbacks. Resource counts are peaks.');
      result.comparisons.forEach(print);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
