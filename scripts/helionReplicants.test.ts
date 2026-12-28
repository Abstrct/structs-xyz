/** No keys, signatures, network or transactions. Queue writes hit a recording stub. */
import assert from 'node:assert/strict';
import { lcd } from '../src/chain/lcd';
import { live } from '../src/chain/live';
import { leader } from '../src/core/leader';
import { typeOf } from '../src/data/catalogue';
import { empire, type OwnedStruct, type PlayerState } from '../src/game/empire';
import { preview, nextDecision } from '../src/game/replicantPlan';
import { Replicants, replicants, freshHelperIndex } from '../src/game/replicants';
import { review } from '../src/ui/replicantReview';
import { reviewActor } from '../src/wallet/orderReview';
import { txq, type TxJob, type EnqueueOpts } from '../src/wallet/queue';
import type { VaultAccount } from '../src/wallet/vault';
import { wallet } from '../src/wallet/wallet';

globalThis.fetch = async () => assert.fail('Unexpected network access');
const db = new Map<string, string>();
let quota = false;
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (k: string) => db.get(k) ?? null, removeItem: (k: string) => db.delete(k),
  setItem: (k: string, s: string) => { if (quota) throw Error('Storage full'); db.set(k, s); },
}});
const account = (index: number, role: VaultAccount['role']): VaultAccount => ({
  index, address: 'address-' + index, label: 'actor-' + index, role, playerId: '1-' + (index + 1), createdAt: 1,
});
const owner = account(0, 'primary'), miner = account(1, 'productive'), bait = account(2, 'bait'), raider = account(3, 'raider'), key = account(4, 'key');
const vault = (primary = owner) => db.set('structs.vault.v1', JSON.stringify({ v: 1, ct: 'fake', accounts: [primary, miner, bait, raider, key] }));
vault();
let unlocked = true;
Object.defineProperty(wallet, 'unlocked', { get: () => unlocked });
leader.isLeader = true;
live.state = 'live';
live.height = 500;
live.lastBlockAt = Date.now();
const writes: EnqueueOpts[] = [];
let refuse = -1;
txq.enqueue = (_, options = {}) => {
  if (options.account === refuse) throw Error('Rejected helper');
  writes.push(options);
  return {} as TxJob;
};
function colony(a: VaultAccount) {
  const planetId = '2-' + (a.index + 1), playerId = a.playerId!, fleetId = '9-' + (a.index + 1);
  const p = {
    account: a.index, playerId, address: a.address, planetId, fleetId, guildId: '0-8',
    readAt: Date.now(), readHeight: 500, online: true, alpha: 3_000_001n, ore: 0,
    planet: { Planet: { id: planetId, owner: playerId, status: 'active' }, gridAttributes: { ore: '2' } },
    fleet: { id: fleetId, owner: playerId, status: 'onStation', locationId: planetId },
    structs: new Map(), steps: new Map(), capacity: 2_000_000n, load: 0n, structsLoad: 0n, connectionCapacity: 0n,
  } as PlayerState;
  empire.players.set(playerId, p);
  return p;
}
const p = colony(miner);
colony(owner); colony(bait); colony(raider); colony(key);

// Exercise the signing tab gate after the enqueue stub has handed off.
const queued={account:miner.index,signer:miner.address,playerId:miner.playerId,source:'replicant',
  review:{kind:'mine',operator:owner.address,player:miner.playerId}} as TxJob;
assert.equal(reviewActor(queued,miner,owner,owner),true);
assert.equal(reviewActor({...queued,source:'armada'},miner,owner,owner),true);
assert.equal(reviewActor({...queued,source:'armada'},miner,bait,owner),false);
assert.equal(reviewActor({...queued,source:'you'},miner,owner,owner),false);
assert.equal(reviewActor(queued,miner,owner,{...owner,address:'replacement'}),false);
assert.equal(reviewActor(queued,{...miner,role:'key'},owner,owner),false);
assert.equal(reviewActor(queued,owner,owner,owner),false);
const trade={...queued,source:'you',review:{kind:'delivery',player:miner.playerId,address:miner.address,operator:owner.address}} as TxJob;
assert.equal(reviewActor(trade,miner,owner,owner),true);
assert.equal(reviewActor(trade,miner,bait,owner),false);
assert.equal(reviewActor(trade,bait,owner,owner),false);
const defaults = { enabled: false, commanderAutopilot: false, delegate: false, sweepAbove: 2, rally: '' };
assert.deepEqual(replicants.doctrine, defaults);
assert.deepEqual(replicants.roster, [miner, bait, raider]);
const predict = (a = miner) => preview(replicants, a);
assert.equal(predict().gate, 'Orders off');
assert.equal(predict().decision.text, 'Send 1.000001 alpha to 1-1');
assert.notEqual(predict(bait).decision.kind, 'sweep');
assert.equal(preview(replicants, bait, 'productive').decision.kind, 'sweep');
assert.equal(wallet.account(2)?.role, 'bait');
await replicants.tick();
assert.equal(writes.length, 0);
assert.ok(!db.has('structs.doctrine'));

const previous = { ...defaults, enabled: true, delegate: true, rally: '2-9' };
db.set('structs.doctrine', JSON.stringify(previous));
const engine = new Replicants();
assert.deepEqual(engine.doctrine, previous, 'legacy preferences preserved');
assert.equal(predict(raider).decision.text, 'Rally at 2-9');
assert.equal(writes.length, 0);
assert.equal(nextDecision({ ...p, alpha: 2_100_000n }, 'productive', previous, '1-1', [], Date.now()).kind, 'blocked');
const command = { id: '5-1', typeId: 1, type: typeOf(1), built: true, online: true } as OwnedStruct;
p.fleet!.commandStruct = command.id;
p.planet!.Planet.landSlots = '1';
p.structs.set(command.id, command);
assert.equal(predict().decision.kind, 'build');
p.capacity = 0n;
assert.equal(predict().decision.kind, 'blocked');
p.structs.clear(); p.capacity = 2_000_000n;
unlocked = false;
assert.equal(predict().gate, 'Vault locked');
await engine.tick();
assert.equal(writes.length, 0);
assert.equal(engine.setPaused(owner, [miner], true)[0].ok, true);
assert.equal(engine.setPaused(owner, [miner], false)[0].ok, false);
assert.equal(new Replicants().paused(miner), true, 'survives a reload');
assert.equal(engine.paused({ ...miner, address: 'new-address' }), false);
unlocked = true;
const altered = { ...owner, address: 'a different vault' };
vault(altered);
assert.deepEqual(engine.doctrine, defaults);
assert.equal(engine.paused(miner), false);
assert.equal(engine.setPaused(owner, [miner], false)[0].ok, false);
vault();
assert.equal(engine.paused(miner), true);
assert.deepEqual(engine.setPaused(owner, [key, bait, { ...raider, playerId: '1-22' }], true).map(r => r.ok), [false, true, false]);
quota = true;
assert.equal(engine.setPaused(owner, [miner], false)[0].ok, false);
quota = false;
assert.equal(engine.paused(miner), true);
await assert.rejects(review(owner, '', '', '', async () => { vault(altered); return true; }), /changed/);
vault();
assert.equal(await review(owner, '', '', '', async () => false), false);
assert.equal(writes.length, 0);

const inFlight = { status: 'pending', source: 'replicant', label: 'Ship under way', account: raider.index,
  playerId: raider.playerId, signer: raider.address } as TxJob;
txq.jobs = [inFlight];
assert.equal(predict(raider).jobs.length, 1);
assert.equal(predict(raider).exception, true);
engine.setPaused(owner, [raider], true);
await engine.tick();
assert.equal(txq.jobs[0].status, 'pending');
assert.equal(writes.length, 0);
txq.jobs = [];
engine.setPaused(owner, [miner, raider], false);
refuse = miner.index;
await engine.tick();
assert.match(engine.intents.get(miner.playerId!)!, /Rejected helper/);
assert.deepEqual(writes.map(o => o.account), [raider.index], 'one refusal cannot stop another actor');
refuse = -1;
engine.setPaused(owner, [raider], true);
await engine.tick();
assert.equal(writes.at(-1)?.label, 'Send 1.000001 alpha to 1-1');
writes.length = 0;
p.planet!.gridAttributes = { ore: '0' };
assert.equal(predict().decision.kind, 'explore');
lcd.planet = async () => { engine.setPaused(owner, [miner], true); return p.planet!; };
await engine.tick();
assert.equal(writes.length, 0, 'pause during a read wins');
engine.setPaused(owner, [miner], false);
lcd.planet = async () => { unlocked = false; return p.planet!; };
await engine.tick();
unlocked = true;
assert.equal(writes.length, 0, 'lock during a read wins');
p.readAt -= 70_000;
assert.equal(predict().decision.kind, 'blocked');
await engine.tick();
assert.equal(writes.length, 0);
engine.resetDoctrine();
assert.deepEqual(engine.doctrine, defaults);
// The lowest missing local index can still be someone's existing colony.
wallet.key=i=>({address:'address-'+i} as ReturnType<typeof wallet.key>);
const first=wallet.nextIndex();
lcd.address=async address=>({address,playerId:address==='address-'+first?'1-987':'',permissions:'0',proofNonce:'0'});
assert.equal(await freshHelperIndex(owner),first+1);
await assert.rejects(engine.replicate('productive',owner,true,first),/changed/);
assert.ok(!wallet.account(first));
assert.equal(writes.length,0,'reused key can never receive an explore or grant');
lcd.address=async ()=>{throw Error('offline')};
await assert.rejects(freshHelperIndex(owner),/offline/);
wallet.key=i=>({address:'old-vault-'+i} as ReturnType<typeof wallet.key>);
await assert.rejects(freshHelperIndex(owner),/commander changed/);
assert.throws(()=>wallet.addAccount(first,'Other vault','key'),/vault changed/);
assert.equal(wallet.account(first),null);
wallet.key=i=>({address:'address-'+i} as ReturnType<typeof wallet.key>);
lcd.address=async address=>{
  wallet.key=i=>({address:'changed-'+i} as ReturnType<typeof wallet.key>);
  return {address,playerId:'',permissions:'0',proofNonce:'0'};
};
await assert.rejects(freshHelperIndex(owner),/No fresh helper/);
assert.equal(wallet.account(first),null);
assert.equal(writes.length,0,'a different unlocked phrase must not attach a helper to this vault');
console.log('Replicants · previews, authority, isolation, reload, in-flight work and partial results passed');
