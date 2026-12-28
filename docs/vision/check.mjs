// Offline from the repository root: node --import tsx docs/vision/check.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { MSGS, PROTO_REF } from '../../src/wallet/schema.gen.ts';
import { AMBITS, ambitsOf, typeOf } from '../../src/data/catalogue.ts';
import { canHit } from '../../src/game/practice.ts';
import { connectionShare, parsePower, substationUsable } from '../../src/game/economy.ts';
import { openTurn, playTurn } from '../../src/sim/turning.ts';

const local = path => new URL(path, import.meta.url);
const read = path => readFileSync(local(path), 'utf8');
const exists = path => assert(statSync(local(path)).isFile(), path);
const context = createContext({document:{addEventListener(){}}});
for (const filename of ['messages.js', 'decisions.js', 'scenes.js', 'week.js']) {
  runInContext(read(filename), context, {filename, timeout: 1000});
}
const {messages, decisions, relatedMessages, chapters, boards} =
  runInContext('({messages, decisions, relatedMessages, chapters, boards})', context);
const unique = (rows, name) => assert.equal(new Set(rows).size, rows.length, 'Duplicate ' + name);
const names = Array.from(messages, m => m.name);
unique(names, 'message');
assert.deepEqual(names.sort(), Object.keys(MSGS).sort(), 'Coverage of ' + PROTO_REF);
const counts = read('MESSAGES.md').matchAll(/^\| .(live|partial|codec|absent). \| (\d+) \|/gm);
for (const [, support, total] of counts) {
  assert.equal(messages.filter(m => m.support === support).length, Number(total), support);
}
for (const m of messages) {
  exists('../../' + m.source);
  for (const field of ['domain','action','screen','needs','outcome']) assert(m[field]?.trim(), m.name + ' missing ' + field);
}
const domains = new Set(messages.map(m => m.domain));
const refs = (id, list = []) => {
  unique(list, id + ' reference');
  for (const ref of list) assert(Object.hasOwn(MSGS, 'Msg' + ref), id + ' → Msg' + ref);
};
// Check authoring keys before JavaScript can silently collapse duplicate IDs.
unique(Array.from(read('decisions.js').matchAll(/^  (\w+): \{/gm), m => m[1]), 'decision');
for (const [id, d] of Object.entries(decisions)) {
  refs(id, d.related);
  for (const domain of d.domains ?? []) assert(domains.has(domain), id + ' → ' + domain);
}
const mapped = new Set(Object.keys(decisions).flatMap(relatedMessages));
for (const m of messages) assert(mapped.has(m), 'No decision for ' + m.name);

function walk(nodes, edges, start) {
  const seen = new Set([start]);
  for (const id of seen) {
    assert(Object.hasOwn(nodes, id), 'Missing ' + id);
    const choices = Object.entries(nodes[id][edges]);
    assert(choices.length, 'Dead end at ' + id);
    for (const [next, label] of choices) {
      assert(label.trim() && Object.hasOwn(nodes, next), id + ' → ' + next);
      seen.add(next);
    }
  }
  for (const id of Object.keys(nodes)) assert(seen.has(id), 'Unreachable ' + id);
}
walk(decisions, 'next', 'shift');
assert.equal(boards.length, chapters.length);
assert(boards.every(chapter => chapter.length), 'Empty chapter');
const scenes = boards.flat();
unique(scenes.map(s => s.id), 'frame');
const frames = Object.fromEntries(scenes.map(s => [s.id, s]));
walk(frames, 'choices', 'return');
for (const s of scenes) {
  assert(Object.hasOwn(decisions, s.map), s.id + ' → map/' + s.map);
  refs(s.id, s.refs);
  exists('../../public/img/' + s.art + '.webp');
  assert.equal(s.metrics.length, 3, s.id);
  for (const value of s.metrics) assert.match(value, /^[^|]+\|[^|]+$/, s.id);
}

// Compare the displayed outcomes with the same local exchange the game plays.
function metric(id, key, expected) {
  const row = frames[id].metrics.find(v => v.startsWith(key + '|'));
  assert.equal(row, key + '|' + expected, id + ' should show ' + key + ' = ' + expected);
}
const t = openTurn('intercept');
assert.equal(t.title, frames.light.label);
const before = id => t.before.get(id).health;
const threat = t.replay.txs.find(tx => tx.msg.targetStructId?.includes(t.focus)).msg.operatingStructId;
metric('light', 'Flagship', before(t.focus) + ' HP');
for (const branch of ['guard','miss']) {
  const choice = t.choices.find(c => c.label === frames.light.choices[branch]);
  assert(choice, 'Last Light choice ' + branch);
  const result = playTurn(t, choice.msg);
  const delta = id => before(id) + ' → ' + (result.chain.get(id)?.health ?? 0);
  assert.equal(result.success, branch === 'guard');
  metric('light', 'Escort', before(choice.actor) + ' HP');
  metric(branch, 'Your ship', delta(t.focus));
  if (branch === 'guard') {
    metric(branch, 'Escort', delta(choice.actor));
    metric(branch, 'Attacker', delta(threat));
    assert.match(result.reason, /Counterfire/);
    const hit = result.block.events.find(e=>e.detail.attackerStructId===threat).detail.eventAttackShotDetail[0];
    assert.equal(hit.eventAttackDefenderCounterDetail[0].counterDamage,1);
    assert.equal(hit.blockedByStructId,choice.actor);
    assert.equal(hit.targetCounteredDamage,2);
  } else {
    metric(branch, 'Their ship', delta(choice.target));
    const shot = result.block.events.find(e => e.detail.attackerStructId === threat).detail.eventAttackShotDetail[0];
    metric('light', 'Threat', shot.damage + ' damage');
  }
}

const [tank, sam, mine, rig, bunker, cannon] = [9, 10, 14, 15, 18, 19].map(typeOf);
const watts = t => t.passiveDraw / 1000;
for (const [hull, id, reach] of [[tank, 'tank', ['land']], [sam, 'test', ['space','air']]]) {
  assert.deepEqual(ambitsOf(hull.possibleAmbit), ['land']);
  assert.deepEqual(AMBITS.filter(to => canHit(hull, 'land', to)), reach);
  assert(frames[id].place.includes(hull.defaultCosmeticName));
  assert.equal(hull.buildDraw, sam.passiveDraw);
  assert.equal(hull.passiveDraw, sam.passiveDraw);
}
assert.deepEqual([tank.primaryWeaponCharge, sam.primaryWeaponCharge], [3, 5]);
assert.match(frames.tank.line, /three charge/);
assert.match(frames.test.line, /five charge/);
assert.match(frames.ask.line, /80 W/);
metric('fit', 'Free', '80 W');
metric('fit', 'SAM draw', watts(sam) + ' W');
metric('fit', 'Headroom', 80 - watts(sam) + ' W');
metric('test', 'Power', watts(sam) + ' W');
metric('test', 'Charge', sam.primaryWeaponCharge);
metric('stock', 'Build', sam.buildCharge + ' charge');
const cmd = typeOf(1);
metric('aim', 'Shot needs', sam.primaryWeaponCharge);
metric('drift', 'Their move', cmd.moveCharge+' charge');
metric('pilot', 'My charge', cmd.moveCharge);
metric('dive', 'My layer', 'Land');
assert(canHit(tank,'land','land') && !canHit(sam,'land','land'));
metric('drift', 'Enemy hull', (cmd.maxHealth-sam.primaryWeaponDamage)+' of '+cmd.maxHealth);
metric('wreck','Build draw',watts(cmd)+' W');
metric('fifth','Deployed',watts(sam)+' W');
assert.equal(cmd.maxHealth/sam.primaryWeaponDamage, 3);
assert(frames.power.line.includes(cannon.planetaryShieldContribution+' shield'));
assert.deepEqual(ambitsOf(mine.possibleAmbit), ['land','water']);
assert.deepEqual(ambitsOf(bunker.possibleAmbit), ['land']);
metric('site', 'Build', mine.buildCharge + ' charge');
metric('site', 'Draw', mine.buildDraw / 1000 + ' W');
const budget = parsePower(frames.site.metrics.find(v => v.startsWith('Free now|')).split('|')[1]);
assert.equal(budget, BigInt(mine.passiveDraw));
assert.equal(budget, BigInt(rig.passiveDraw));
metric('newworld','Buried','5 ore');
const factsFile = '../../../structs-ai/_data/facts.json';
if (existsSync(local(factsFile))) {
  const facts = Object.fromEntries(JSON.parse(read(factsFile)).facts.map(f=>[f.id,f.value]));
  for (const [key, value] of Object.entries({'planet.start_ore':5, 'planet.slots':4,
    'mine.steps':3, 'refine.steps':6, 'power.player':25, 'power.cmd':watts(cmd),
    'power.extractor':watts(mine), 'power.refinery':watts(rig), 'power.onboarding':1075
  })) assert.equal(facts['F.'+key],value,key);
}
const play = runInContext('rehearsal',context);
for(const start of ['today','tomorrow']) for(const mine of ['pause','dig'])
  for(const flight of ['stay','fly']) for(const reaction of ['fast','slow']){
    const result=play([start,mine,flight,reaction]);
    const {before,days,lost,gained,stored}=result;
    for(const d of days) assert.equal(d.buried+d.stored+d.alpha,5);
    assert.equal(days[2].greybox,start==='today'?1:0);
    assert.equal(days[5].mined,mine==='dig');
    assert.equal(before.alpha,start==='today'?1:0);
    assert.equal(before.stored,(mine==='dig'?2:1)-before.alpha);
    assert.equal(lost,flight==='fly'?before.stored:0);
    assert.equal(gained,flight==='fly' && reaction==='slow'?4:0);
    assert.equal(stored,before.stored-lost+gained);
  }
metric('late', 'Activation', rig.activateCharge + ' charge');
metric('late', 'Draw', watts(rig) + ' W');
metric('return', 'Refinery', '5 of 6');
metric('late', 'Refinery', '0 of 6');
metric('pending', 'Hold', '6 ore');
metric('pending', 'Vault', '1 g');
metric('clear', 'Ore', '6 → 5');
metric('clear', 'Alpha', '1 → 2 g');
metric('safe', 'Exposed', '5 ore');
metric('safe', 'Vault', '2 g');
metric('leave', 'Run lost', '5 of 6');
metric('leave', 'Ore carried', '2');
metric('newworld', 'Exposed', '2 ore');
metric('stay', 'Exposed', '2 → 1');
metric('stay', 'Vault', '+1 g');
metric('raid', 'At target', '4 ore');
metric('landed', 'Hold', '0 → 4');
metric('landed', 'Alpha gained', '0 g');
const free = 300, short = watts(rig) - free;
assert(frames.power.title.includes(short + ' watts'));
assert(frames.power.line.includes(watts(cannon) + ' W'));
metric('power', 'Rig needs', watts(rig) + ' W');
metric('power', 'If paused', free + watts(cannon) + ' W free');
metric('power', 'After start', watts(cannon) - short + ' W free');
const usable = substationUsable(parsePower('1 kW'));
const share = n => Number(connectionShare(usable, 0n, n)) / 1000;
metric('fifth','Depot gap',(4*watts(sam)-share(5n))+' W');
metric('fifth','Rig gap',(short-share(5n))+' W');
metric('rent','Example cost',4*50000/1000000+' g total');
metric('rent', 'After start', share(4n) - short + ' W free');
for (const n of [Number(usable) / 1000, share(4n), share(5n), short - share(5n)]) {
  assert(frames.rent.line.includes(n + ' W'), 'Rental example missing ' + n + ' W');
}

// Check workspace targets and code line anchors. External URLs stay offline.
let links = 0;
for (const file of readdirSync(local('.')).filter(f=>f.endsWith('.md'))) {
  for (const [, href] of read(file).matchAll(/\]\(([^)]+)\)/g)) {
    if (/^https?:/.test(href)) { new URL(href); continue; }
    const [path, hash = ''] = href.split('#');
    if (path.startsWith('../../../') && !existsSync(local(path.split('/').slice(0,4).join('/')))) continue;
    exists(path || file);
    if (hash.startsWith('map/')) assert(Object.hasOwn(decisions, hash.slice(4)), href);
    else if (path === 'index.html' && hash && !['console','messages'].includes(hash)) assert(Object.hasOwn(frames, hash), href);
    if (/^L\d+/.test(hash)) assert(read(path).split('\n')[parseInt(hash.slice(1)) - 1] != null, href);
    links++;
  }
}
console.log('Checked %d messages, %d decisions, %d frames, %d local links, Last Light, range, production and power.',
  messages.length, Object.keys(decisions).length, scenes.length, links);
