import { deepEqual, equal, match, notEqual, ok } from 'node:assert/strict';
import { advanceHelion, beginHelion, helionBeat, type HelionState } from '../src/game/helion';
import { FlightLog, latest, trace } from '../src/game/helionLog';
import { Rehearsal, riptide } from '../src/game/riptide';

// A destination is a preview. The rehearsal only resolves on the named
// order, and even its build button has no meaning to a campaign save.
for (const twin of [false,true]) {
  deepEqual(riptide('air',twin),{layer:'air',cover:false,locks:[10],hp:0});
  deepEqual(riptide('space',twin),{layer:'space',cover:false,locks:twin?[10,13]:[10],hp:0});
  deepEqual(riptide('land',twin),{layer:'land',cover:true,locks:[],hp:2});
  deepEqual(riptide('water',twin),{layer:'water',cover:false,locks:twin?[13]:[],hp:twin?0:2});
}
const rehearsal = new Rehearsal();
equal(rehearsal.order('commit-build'),rehearsal);
const danger=rehearsal.order('space');
equal(danger.state.hp,2);
for (const layer of ['air','space','land','water']) {
  const {choices}=rehearsal.order(layer).beat;
  equal(choices[0].id,layer==='air'||layer==='space'?'change':'move');
}
equal(danger.order('move').state.hp,0);
const saved=danger.order('change').order('water').order('move');
equal(saved.state.hp,2);
equal(saved.order('twin').order('water').order('move').state.hp,0);
equal(saved.order('twin').order('water').beat.choices[0].id,'change');
const mine=saved.order('yard').order('pad').order('plan-14');
equal(mine.step,'blueprint');
equal(mine.order('commit-build').state.hp,2,'landing a mine leaves Spearpoint intact');
equal(saved.order('yard').order('pad').order('plan-1').step,'plan','a survivor needs no replacement');
const blueprint=danger.order('move').order('yard').order('pad').order('plan-1');
equal(blueprint.state.hp,0);
equal(blueprint.order('plans').step,'plan');
equal(blueprint.order('commit-build').state.hp,6);
equal(blueprint.order('commit-build').beat.line.includes('preview a mine'),true);
deepEqual(latest(trace(['pad','plan-1','commit-build'])),beginHelion());

const stages = new Set<string>();
const chapters = new Set<string>();
function check(s: HelionState) {
  const beat = helionBeat(s);
  stages.add(s.stage);
  chapters.add(beat.chapter.split(' ')[0]);
  deepEqual(JSON.parse(JSON.stringify(beat)), beat);
  ok(beat.title.length <= 30 && beat.line.length <= 155, beat.line);
  equal(beat.choices.length === 0, !!s.ending);
  ok(beat.choices.length <= 4 && beat.facts.length <= 3);
  equal(new Set(beat.choices.map(c => c.id)).size, beat.choices.length);
  for (const c of beat.choices) ok(c.label.length <= 23 && c.hint.length <= 45, c.label + ' · ' + c.hint);
  ok(s.event && s.hp >= 0 && s.hp <= 6 && s.escortHp >= 0 && s.escortHp <= 3);
  ok(s.enemyHp >= 0 && s.enemyHp <= 6 && s.charge >= 0);
  if (s.guard) ok(s.hp && s.escortHp);
  if (s.day === 1) equal(s.minutes + s.elapsed, 56);
  // Every unit of the opening inventory stays in a named account. The fresh
  // world adds five new units underground. Crew rewards never enter this sum.
  equal(s.buried + s.ore + s.alpha + s.stolen, s.world === 'Helion' ? 8 : 13);
  if (s.stage === 'pending' || s.stage === 'clear') {
    ok(!s.visitor && s.ore && s.minutes > 0);
    equal(s.refine, 5);
  }
}
function play(orders: string, from = beginHelion()) {
  let s = from;
  check(s);
  for (const id of orders.split(' ')) {
    const before = JSON.stringify(s);
    const next = advanceHelion(Object.freeze(s), id);
    notEqual(next, s, 'No ' + id + ' at ' + s.stage + ' in ' + orders);
    equal(JSON.stringify(s), before);
    deepEqual(advanceHelion(JSON.parse(before), id), next, 'replay ' + id);
    s = next;
    check(s);
  }
  return s;
}

const start = beginHelion();
equal(advanceHelion(start, 'confirm'), start);
deepEqual([start.world, start.visitor, start.ore, start.refine, start.minutes], ['Helion', true, 6, 5, 56]);
const loadout = play('trace free auto ana');
const tank = play('test-tank', loadout);
const sam = play('test-sam', loadout);
match(tank.event, /Out of range/);
match(sam.event, /5 charge/);
const dive = play('dive', sam);
deepEqual(helionBeat(dive).facts, [['Target', 'Land'], ['Longshot', 'Out of range'], ['Breakaway', '3 charge · 2 damage']]);
const closed = play('count link auto ana test-sam dive report');
equal(advanceHelion(closed, 'sail'), closed);
ok(!play('stand', closed).launched);

// Telling Ana about the dive can save her gun without earning any ore.
const approach = play('report sail', dive);
const defended = play('guard', approach);
deepEqual(defended.volley.map(hit=>[hit.from,hit.to,hit.damage]),[
  ['wing','rival',1], ['rival','wing',2], ['ship','rival',2],
]);
equal(play('fire',approach).volley.at(-1)?.destroyed,true);
deepEqual([defended.hp, defended.escortHp, defended.enemyHp], [2, 1, 3]);
equal(defended.charge, 3);
const descent = play('hold', defended);
deepEqual(descent.volley,[]);
equal(descent.enemyLayer, 'Land');
equal(descent.charge, 6);
equal(advanceHelion(descent, 'fire'), descent);
const relief = play('hold', descent);
equal(relief.stage, 'relief');
ok(relief.visitor && relief.auto && !relief.loot);
match(relief.crewReport, /got away/);
equal(advanceHelion(relief, 'confirm'), relief);
const sent = play('follow', relief);
deepEqual([sent.stage, sent.visitor, sent.ore, sent.alpha], ['pending', false, 6, 1]);
const stamped = play('confirm', sent);
deepEqual([stamped.stage, stamped.paid, stamped.auto, stamped.refine, stamped.ore, stamped.alpha],
  ['receipt', true, false, 0, 5, 2]);
equal(advanceHelion(stamped, 'confirm'), stamped);
const untested = play('report sail move wing hold', sam);
deepEqual([untested.layer, untested.hp, untested.guard, untested.escortHp], ['Air', 2, false, 1]);
match(untested.crewReport, /without Longshot/);

// Held positions are exploitable. Alone, the rival learns to shoot the escort.
const solo = play('report stand guard hold hold', sam);
match(helionBeat(solo).line, /switched targets/);
const hunted = play('hold', solo);
deepEqual([hunted.escortHp, hunted.guard, hunted.enemyHp], [0, false, 3]);
equal(play('hold', hunted).stage, 'breach');
const flank = play('wing', solo);
deepEqual([flank.escortHp, flank.hp, flank.enemyHp], [0, 2, 1]);
const soloWin = play('fire follow confirm', flank);
ok(soloWin.paid && !soloWin.enemyHp && !soloWin.loot);

// Counterfire can kill the flagship. Rebuilding command alone does not
// lift the blockade, and the replacement does not inherit guard links.
const down = play('report sail fire', sam);
deepEqual([down.stage, down.hp, down.enemyHp, down.ore], ['breach', 0, 4, 6]);
const theft = play('replace', down);
deepEqual([theft.effect, theft.stolen, theft.ore, theft.alpha, theft.hp], ['theft', 6, 0, 1, 6]);
const robbed = play('resume later', theft);
deepEqual([robbed.ore, robbed.buried, robbed.mine, robbed.alpha, robbed.stolen], [1, 0, 0, 1, 6]);
const newShip = play('count free auto sol test-tank switch sail fire press resume');
ok(newShip.visitor && !newShip.guard && newShip.hp === 6 && newShip.ore === 6);
const rescue = play('move fire follow confirm', newShip);
ok(rescue.paid && rescue.hp === 2 && !rescue.stolen);
const savedByWing = play('count link auto sol test-tank report sail hold hold hold fire last-shot resume follow');
ok(!savedByWing.stolen && !savedByWing.paid && savedByWing.ore === 6);

// One timed watch, two different relay orders. Two minutes pays only when
// the helper has already submitted. A manual relay at reset is too late.
const late = 'ana test-tank report sail hold hold hold hold follow';
const manual = play('count link manual ' + late);
deepEqual([manual.minutes, manual.stage], [2, 'clear']);
const expired = play('send', manual);
deepEqual([expired.paid, expired.ore, expired.refine, expired.minutes], [false, 6, 0, 0]);
const automated = play('count link auto ' + late + ' confirm');
ok(automated.paid && automated.loot === 4 && automated.ore === 5);
const sol = play('trace link manual sol test-tank report sail hold hold hold hold follow');
match(sol.crewReport, /Sol lost one/);
equal(play('skip', sol).ore, 6);
ok(play('send confirm', sol).paid);
equal(play('wait', relief).minutes, 0);

// One month later only destroyed hulls can have fresh replacements.
const rematch = play('later', stamped);
deepEqual([rematch.day, rematch.ore, rematch.buried, rematch.alpha, rematch.refine], [31, 2, 0, 6, 5]);
deepEqual([rematch.hp, rematch.escortHp, rematch.enemyHp], [2, 1, 3]);
equal(play('later', soloWin).enemyHp, 6);
const again = play('rematch hold hold hold hold send confirm', rematch);
ok(again.lastPaid && again.paid && again.ore === 1 && again.alpha === 7);
const stay = play('stay', again);
ok(stay.ending && stay.world === 'Helion' && stay.cannon);
const waited = play('stay send confirm', rematch);
equal(waited.alpha, again.alpha);
ok(!play('stay', robbed).lastPaid);

const preview = play('preview', rematch);
ok(preview.visitor && preview.refine && preview.cannon);
equal(play('cancel', preview).stage, 'horizon');
const landing = play('explore', preview);
deepEqual([landing.world, landing.buried, landing.ore, landing.alpha, landing.refine, landing.mine,
  landing.visitor, landing.cannon, landing.hp], ['Rill', 5, 2, 6, 0, 0, false, false, 2]);
equal(play('greybox', landing).refine, 1);
equal(play('extractor', landing).mine, 1);
const lastStand = play('later rematch hold hold hold hold', soloWin);
equal(play('escape cancel', lastStand).stage, 'breach');
const rescued = play('escape explore flagship greybox', lastStand);
deepEqual([rescued.hp, rescued.ore, rescued.refine], [6, 2, 1]);
const carriedNothing = play('replace resume preview explore', lastStand);
equal(carriedNothing.ore, 0);
equal(advanceHelion(carriedNothing, 'greybox'), carriedNothing);
equal(play('extractor', carriedNothing).mine, 1);
deepEqual([...chapters].sort(), ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII']);
equal(stages.size, 18);

// A saved tape can be resumed while its proof is pending. An invalid suffix
// cannot create a payout. Replaying a branch keeps the original ending.
const path = 'trace free auto ana test-sam dive report sail guard hold hold follow'.split(' ');
equal(latest(trace([...path, 'explore', 'confirm'])).stage, 'pending');
deepEqual(latest(trace(null)), beginHelion());
const prior = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
try {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  } });
  const log = new FlightLog();
  for (const id of path) ok(log.order(id));
  const loaded = new FlightLog();
  deepEqual(latest(loaded.current), sent);
  for (const id of ['confirm', 'later', 'preview', 'explore', 'extractor']) ok(loaded.order(id));
  equal(loaded.order('confirm'), false);
  loaded.start(path);
  const branched = new FlightLog();
  deepEqual(latest(branched.current), sent);
  equal(latest(branched.archive[0]).mine, 1);
} finally {
  if (prior) Object.defineProperty(globalThis, 'localStorage', prior);
  else Reflect.deleteProperty(globalThis, 'localStorage');
}
console.log('Helion · all eight chapters, fleet combat, crew, production, departure and saved replays passed.');
