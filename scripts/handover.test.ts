/** An optional visit to the shipyard cannot sell a ship, even if the worker
 * completes after a cancellation or a different pilot takes command. */
import assert from 'node:assert/strict';
import { leader } from '../src/core/leader';
import { live } from '../src/chain/live';
import { pow, type HandoverWork } from '../src/pow/pow';
import { txq } from '../src/wallet/queue';
import { wallet } from '../src/wallet/wallet';
import { DepotBlocked, saleWork } from '../src/ui/economy/depotData';
import { prepareSale } from '../src/ui/economy/handover';

const actor={address:'structs1fixture',account:0,playerId:'1-7'};
const valid={structId:'5-1',playerId:actor.playerId,typeId:'9',referenceHeight:'490',height:'500',
  expiresAt:'4090',work:'600000000',limit:'30744573456',version:'structs/fleet-depot-sell/v1',challenge:'a'.repeat(64)};
const fetch=globalThis.fetch;
let info:typeof valid & {blockedReason?:string}=valid, permissions='17', reads=0;
globalThis.fetch=async req=>{
  reads++;
  const path=new URL(String(req)).pathname;
  if (path==='/structs/address/'+actor.address) return Response.json({...actor,permissions});
  assert.equal(path,'/structs/fleet-depot/sell-work/5-1');
  return Response.json(info);
};
const owner={...actor,index:0};
Object.defineProperties(wallet,{active:{get:()=>owner,configurable:true},unlocked:{value:true,configurable:true}});
const before={leader:leader.isLeader,settings:pow.settings,height:live.height};
leader.isLeader=true;
live.height=500;
pow.settings={...before.settings,engine:'cpu',threads:0,enabled:true};
const prepare=(abort=new AbortController())=>prepareSale(actor,'5-1',9,abort.signal,()=>true);
try {
  const canceled=new AbortController();
  canceled.abort();
  await assert.rejects(prepare(canceled));
  leader.isLeader=false;
  await assert.rejects(prepare());
  leader.isLeader=true;
  pow.settings.enabled=false;
  await assert.rejects(prepare());
  pow.settings.enabled=true;
  owner.index=1;
  await assert.rejects(prepare());
  owner.index=0;
  assert.equal(reads,0,'a canceled or inactive visit never requests work');
  const signal=new AbortController().signal;
  for (const patch of [{structId:'5-2'},{playerId:'1-8'},{typeId:'7'},{referenceHeight:'501'},
    {expiresAt:'500'},{blockedReason:'damaged'},{version:'v2'},{limit:'0'},{work:'-2'}]) {
    info={...valid,...patch};
    await assert.rejects(saleWork('5-1',actor.playerId,9,signal));
  }
  for (const patch of [{challenge:'bad'},{limit:'10'}]) {
    info={...valid,...patch};
    await assert.rejects(prepare());
  }
  info={...valid,blockedReason:'planet_unavailable'};
  await assert.rejects(prepare(),e=>e instanceof DepotBlocked && /without visitors/.test(e.message));
  info=valid;
  permissions='1';
  await assert.rejects(prepare(),/Transfer/);
  permissions='17';
  const pool=pow as unknown as {preparation?:HandoverWork};
  for (const reason of ['cancel','pilot','end','expire','pause','ready']) {
    const abort=new AbortController();
    const pending=prepare(abort);
    await new Promise(resolve=>setTimeout(resolve,0));
    const work=pool.preparation!;
    assert.ok(work && pow.preparing(work));
    if (reason==='cancel') abort.abort();
    if (reason==='pilot') owner.playerId='1-8';
    if (reason==='end') pow.stopPreparing(work);
    if (reason==='expire') live.height=4090;
    if (reason==='pause') pow.settings.enabled=false;
    // Simulate an answer arriving in the same turn as a loss of control.
    work.best={hash:'0'.repeat(64),nonce:'9',score:'0'.repeat(16)};
    pow.discover();
    if (reason==='ready') {
      const draft=await pending;
      assert.equal(draft.order.structId,valid.structId);
      assert.equal(draft.expires,4090);
    } else await assert.rejects(pending,/stopped/);
    assert.equal(pool.preparation,undefined);
    assert.equal(txq.jobs.length,0);
    owner.playerId=actor.playerId;
    live.height=500;
    pow.settings.enabled=true;
  }
} finally {
  globalThis.fetch=fetch;
  Reflect.deleteProperty(wallet,'active');
  Reflect.deleteProperty(wallet,'unlocked');
  pow.settings=before.settings;
  leader.isLeader=before.leader;
  live.height=before.height;
}
console.log('Shipyard handovers honor the active pilot, duty window, cancellation and separate final review');
