/** Synthetic, offline comparisons. No captures or browser required. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compare, compareCombat } from './studio/helionCompare.mjs';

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

function combatFixture(laps = 2) {
  const timed = keys => Object.fromEntries(keys.split(' ').map(k => [k,{n:laps,total:[10,20,20]}]));
  return {
    chrome:'159.0.8154.113',gl:'metal',view:{w:390,h:844,mobile:true,dpr:3},deviceScaleFactor:3,cpu:4,laps,warmup:1,
    dist:'omit-this',safety:{localGetOnly:true,blocked:0,orders:0,jobs:0,audio:false},
    overall:{n:7*laps,total:[10,20,20]},byTouch:timed('rejoin surface orbit select lock compare home omit-this'),
    fixtureToFrame:timed('alarm counter incoming'),frames:{n:500,gap:[16,17,80],over50:1},
    rejoinReads:{rttMs:0,freshBeforeControls:true,span:[2,3,3],releaseToAlarm:[6,8,8],
      laps:Array.from({length:laps},(_,i)=>({counts:{planet:1,fleet:1,player:1,struct:2},
        count:5,peak:i+2,duplicates:[{path:'omit-this',ms:1}]}))},
  };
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

  write(b,next);
  const opening='phone-opening-profile.json';
  const visit=fixture(true);
  visit.input='touch';
  visit.viewport=[390,844];
  visit.profile.arrival={firstDrawMs:64,targetsMs:111,lockMs:29,path:'omit-this'};
  visit.minutes=[{frames:105,late:3},{frames:101,late:12}];
  visit.lateCallbacks=Array.from({length:8},(_,i)=>({gapMs:57-i,marker:'omit-this'}));
  write(a,visit,opening);
  assert.throws(()=>compare(a,b),/Missing or unreadable after phone-opening/);
  visit.profile.arrival.targetsMs=61;
  write(b,visit,opening);
  assert.throws(()=>compare(a,b),/first approach/);
  visit.profile.arrival.targetsMs=91;
  write(b,{...visit,minutes:[{frames:206,late:2}]},opening);
  assert.throws(()=>compare(a,b),/callback delays/);
  write(b,{...visit,minutes:[{frames:206,late:0}],lateCallbacks:[]},opening);
  const first=JSON.parse(cli('--json')).comparisons.at(-1);
  assert.equal(first.mode,'opening-profile');
  assert.deepEqual(first.before.delivery,{late:15,afterFirstMinute:12,worstLateMs:57});
  assert.equal(first.after.delivery.worstLateMs,null);
  assert.equal(first.after.profile.arrival.targetsMs,91);
  assert.doesNotMatch(JSON.stringify(first),/omit-this/);
  assert.match(cli(),/Callback arrivals >50 ms 15→0 .*12→0/);
  assert.match(cli(),/first orbit +64→64 +111→91 +29→29/);

  const files=[a,b].map(d=>join(d,'combat.json'));
  const combatCli = (...args) => execFileSync(process.execPath,
    [fileURLToPath(new URL('./studio/helionCompare.mjs', import.meta.url)), ...files, '--combat', ...args], {encoding:'utf8'});
  const report=combatFixture();
  write(a,report,'combat.json');
  report.byTouch.rejoin.total=[9,14,14];
  for (const scan of report.rejoinReads.laps) {scan.counts.substation=1;scan.count++;}
  write(b,report,'combat.json');
  const [combat]=JSON.parse(combatCli('--json')).comparisons;
  assert.deepEqual(combat.after.byTouch.rejoin,[9,14,14]);
  assert.deepEqual(combat.after.fixtureToFrame.incoming,[10,20,20]);
  assert.deepEqual(combat.before.rejoinReads,{count:10,peak:3,duplicates:2,span:[2,3,3],releaseToAlarm:[6,8,8]});
  assert.equal(combat.after.rejoinReads.count,12,'both station reads count alongside the original four kinds');
  assert.equal(combat.after.frames.over50,1);
  assert.equal(combat.visitors,1,'earlier timing reports used one visiting fleet');
  const text=combatCli();
  assert.match(text,/CPU submission[\s\S]*home alarm +6→6[\s\S]*fresh targets +10→9/);
  assert.doesNotMatch(text+JSON.stringify(combat),/omit-this|combat\.json/);
  for (const update of [
    r=>r.chrome='158.0.8154.113',r=>r.chrome='omit-this',r=>r.gl='swiftshader',r=>r.cpu=2,r=>r.view.w++,
    r=>r.view.dpr=2,r=>r.deviceScaleFactor=2,r=>r.rejoinReads.rttMs=80,r=>r.warmup=0,r=>r.diagnostics={},
    r=>r.rejoinReads.visitors=2,r=>r.rejoinReads.visitors=0,
    r=>r.safety.localGetOnly=false,r=>r.safety.blocked++,r=>r.safety.audio=true,r=>r.safety.jobs++,r=>r.safety.orders++,
    r=>r.rejoinReads.freshBeforeControls=false,r=>r.byTouch.home.n++,r=>delete r.fixtureToFrame.alarm,
    r=>r.frames.over50=-1,r=>r.overall.total=[2,1,3],r=>r.byTouch.lock.total[1]=null,
    r=>r.rejoinReads.laps[0].peak=0,r=>r.rejoinReads.laps[1].counts.struct=0,r=>r.rejoinReads.releaseToAlarm.pop(),
    r=>r.rejoinReads.laps[1].counts.substation=1,r=>r.rejoinReads.laps[1].counts.diversity=0,
    r=>Object.assign(r,combatFixture(3)),
  ]) {
    const changed=combatFixture();
    update(changed);
    write(b,changed,'combat.json');
    assert.throws(()=>compareCombat(...files),/Invalid|Expected|mismatched|diagnostics/);
  }
  writeFileSync(files[1],'omit-this');
  assert.throws(()=>compareCombat(...files),/^Error: Missing or unreadable after combat report$/);
  console.log('Helion report comparison passed');
} finally {
  rmSync(root, {recursive:true, force:true});
}
