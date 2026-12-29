/** Synthetic, offline comparisons. No captures or browser required. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compare } from './studio/helionCompare.mjs';

const frames = (samples, over50ms = 0) => ({samples, over50ms, fps:60, p95Ms:17, worstMs:over50ms ? 82 : 18});
const taps = samples => samples ? {samples, p95Ms:34} : {samples};
function fixture(quick, laps = 1) {
  const scenes = {}, phases = {};
  for (const [name, clicks] of Object.entries({harbor:3, blockade:1, orbit:3, choice:6, defenses:1, return:0})) {
    const harbor = name === 'harbor', count = harbor ? 100 : 20;
    scenes[name] = {...frames((count + 1) * laps, harbor ? 1 : 0), clickToSecondFrame:taps(clicks * laps)};
    phases[name] = {
      drawCalls:{count, mean:harbor ? 20 : 4}, triangles:{count, mean:500}, updateMs:{count}, paintMs:{count:1},
      bufferBytes:100, subBytes:harbor ? 400 : 0, newBuffers:1, newPrograms:1, worldBuilds:1, storageReads:1, pinWrites:1,
    };
  }
  const totals = {TaskDurationMs:50, ScriptDurationMs:30, LayoutDurationMs:5, RecalcStyleDurationMs:2, LayoutCount:3, RecalcStyleCount:4};
  const blank = {frames:frames(900), visibilityChanges:0};
  return {
    quick, viewport:[1360,820], dpr:1, gl:'metal', checkpoints:Array.from({length:laps}, (_, i) => ({lap:i+1, seconds:(i+1)*12})),
    frames:frames(206 * laps, 1), clickToSecondFrame:taps(14 * laps), contextLosses:0, visibilityChanges:0,
    peak:{calls:22, triangles:600, geometries:2, textures:4, extra:'omit-this'}, scenes,
    controls:{before:blank, after:blank}, profile:quick ? {phases, totals} : undefined,
  };
}

const root = mkdtempSync(join(tmpdir(), 'helion-compare-'));
const a = join(root, 'before'), b = join(root, 'after');
function write(dir, report, name = 'desktop-quick-profile.json') {
  writeFileSync(join(dir, name), JSON.stringify(report));
}
try {
  mkdirSync(a); mkdirSync(b);
  write(a, fixture(false), 'desktop.json');
  write(b, fixture(false, 2), 'desktop.json');
  write(a, fixture(true));
  assert.throws(() => compare(a, b), /Missing/);
  const next = {...fixture(true), cpuThrottle:1, input:'mouse', controls:undefined,
    renderSizes:{'1360×820':201, '1088×656':5, 'omit-this':1, '22×10':'omit-this', '22×11':-1}};
  write(b, next);
  const result = compare(a, b), [long, quick] = result.comparisons;
  assert.deepEqual(result.comparisons.map(r => r.mode), ['long', 'quick-profile']);
  assert.equal(long.after.laps, 2);
  assert.equal(long.after.profile, null);
  assert.equal(quick.before.controls.after.callbacks, 900);
  assert.equal(quick.after.controls, null);
  assert.equal(quick.before.renderSizes, null);
  assert.deepEqual(quick.after.renderSizes, {'1360×820':201, '1088×656':5});
  assert.equal(quick.after.phases.return.clickP95Ms, null);
  assert.equal(quick.after.callbacks, 206);
  assert.equal(quick.after.profile.frames, 200);
  assert.equal(quick.after.profile.callsPerFrame, 12);
  assert.equal(quick.after.profile.subBytesPerFrame, 2);
  assert.equal(quick.after.profile.uploadBytesPerFrame, 5);
  assert.equal(quick.input, 'mouse');
  assert.doesNotMatch(JSON.stringify(result), /omit-this/);
  assert.equal(quick.after.frontSwitches, null);
  const keys = ['home-alarm', 'raid-home', 'tab-fleet', 'raid-surface'];
  const frontSwitches = Object.fromEntries(keys.map((k, i) => [k, {
    ...frames(4 + i, k === 'tab-fleet' ? 1 : 0), clickToSecondFrame:taps(1), extra:'omit-this',
  }]));
  write(b, {...next, frontSwitches:{...frontSwitches, 'omit-this':frames(4)}});
  const cli = (...args) => execFileSync(process.execPath,
    [fileURLToPath(new URL('./studio/helionCompare.mjs', import.meta.url)), a, b, ...args], {encoding:'utf8'});
  const mixed = JSON.parse(cli('--json')).comparisons[1];
  assert.equal(mixed.before.frontSwitches, null);
  assert.deepEqual(Object.keys(mixed.after.frontSwitches), keys);
  assert.equal(mixed.after.frontSwitches['tab-fleet'].hitches, 1);
  assert.equal(mixed.after.frontSwitches['raid-surface'].clickP95Ms, 34);
  assert.doesNotMatch(JSON.stringify(mixed), /omit-this/);
  const table = cli();
  for (const [i, key] of keys.entries()) assert.match(table, new RegExp('choice / ' + key + ' +—→' + (4 + i)));
  write(a, {...fixture(true), frontSwitches:{...frontSwitches, 'tab-fleet':{...frames(6), clickToSecondFrame:taps(1)}}});
  assert.match(cli(), /choice \/ tab-fleet .*18→82/);
  for (const [change, error] of [
    [{input:'touch'}, /mismatched input/], [{input:'omit-this'}, /Unknown input/],
    [{cpuThrottle:4}, /cpuThrottle/], [{dpr:2}, /dpr/], [{viewport:[390,844]}, /viewport/],
    [{gl:'swiftshader'}, /gl/], [{profile:null}, /Profile/], [{checkpoints:[{},{}]}, /lap counts/],
  ]) {
    write(b, {...next, ...change});
    assert.throws(() => compare(a, b), error);
  }
  console.log('Helion report comparison passed');
} finally {
  rmSync(root, {recursive:true, force:true});
}
