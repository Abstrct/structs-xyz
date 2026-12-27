import { strict as assert } from 'node:assert';
import { lastVolley, noteVolley } from '../src/game/lastVolley';
import { challengePath } from '../src/game/turnLinks';

const hash = 'B1'.repeat(32), player = '1-1', foe = '1-2';
const commands = (id: string) => id === player;
const fire = { attackerPlayerId: foe, eventAttackShotDetail: [{ targetPlayerId: player }] };
const hit = { type: 'EventAttack', data: { eventAttackDetail: fire } };
const miss = { type: 'EventAttack', data: { ...fire, attackerPlayerId: '1-3', eventAttackShotDetail: [{targetPlayerId:foe}] } };
const other = { type: 'EventRaid', data:{} };
noteVolley(hash, 42, [other, miss, hit], commands);
const path = '/combat/' + hash + '/call/1';
assert.deepEqual(lastVolley(player), { path, height: 42 });
assert.equal(lastVolley(foe), undefined);
noteVolley(hash, 41, [hit], commands);
noteVolley('bad', 43, [hit], commands);
noteVolley(hash, 50, [], commands);
assert.equal(lastVolley(player)?.path, path);
noteVolley(hash, 52, [{type:'EventAttack', data:{attackerPlayerId:player, eventAttackShotDetail:[{targetPlayerId:foe}]}}], commands);
assert.equal(lastVolley(player)?.height, 52);
const site = 'https://xyz.invalid/repo/';
for (const p of [path, '/turn/intercept', '/turn#play=T101.RMWgg-6_']) {
  assert.equal(challengePath(site + p.slice(1), site), p);
  assert.equal(challengePath(site + p.slice(1) + '?bad', site), '');
  assert.equal(challengePath(site.replace('xyz','other') + p.slice(1), site), '');
}
for (const p of ['turn#play=T1.Zbad', 'turn/../lab', 'turn/foreign', 'turn#play=T11.R' + 'x'.repeat(21000)]) assert.equal(challengePath(site + p,site), '');
console.log('Observed attack, batches, stale data and local challenge links passed.');
