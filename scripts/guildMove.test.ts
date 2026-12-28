/** Only synthetic reads. Pending decisions must not migrate with a different
 * commander, membership proposal, guild policy or power forecast. */
import assert from 'node:assert/strict';
import { lcd } from '../src/chain/lcd';
import { guildDecision, guildMessage, guildApplication, type GuildChoice } from '../src/game/guildMove';
import { matchesReview } from '../src/wallet/orderReview';
import type { TxJob } from '../src/wallet/queue';

const player='1-4',address='fixture',from='0-7',guild='0-2';
const actor={player,address,from};
const p={id:player,planetId:'2-1',guildId:from,guildRank:'6',substationId:'4-7'};
const g={id:guild,owner:'1-9',name:'Lantern',entrySubstationId:'4-2',entryRank:'30',
  joinInfusionMinimumBypassByRequest:'member'};
const invite={playerId:player,guildId:guild,proposer:g.owner,registrationStatus:'proposed',joinType:'invite',substationId:''};
const station={capacity:'1000000',connectionCount:'2',connectionCapacity:'450000',connectionCapacityMaximum:'0',load:'0'};
const load={capacity:'50000',load:'0',structsLoad:'400000'};
const key={address,playerId:player,permissions:'512'};
let apps=[invite],closing=false;
Object.assign(lcd,{guild:async()=>g,player:async()=>({Player:p,gridAttributes:load}),address:async()=>key,
  list:async()=>apps,entity:async(_:string,id:string)=>({Substation:{id,owner:g.owner,deletion_pending:closing},gridAttributes:station})});

async function decide(choice:GuildChoice) {
  const {review,forecast}=await guildDecision(actor,guild,choice);
  const m=guildMessage(review);
  const msg={...m,value:{...m.value,creator:address}};
  const j:TxJob={id:'fixture',account:0,signer:address,playerId:player,review,source:'you',msgs:[msg],lane:'immediate',
    label:'Guild',attempts:0,maxAttempts:1,status:'signing',createdAt:1,updatedAt:1};
  assert.equal(await matchesReview(j),true);
  assert.equal(await matchesReview({...j,source:'replicant'}),false);
  assert.equal(await matchesReview({...j,msgs:[msg,msg]}),false);
  assert.equal(await matchesReview({...j,msgs:[{...msg,value:{...msg.value,substationId:'4-8'}}]}),false);
  assert.equal(await matchesReview({...j,msgs:[{...msg,value:{...msg.value,guildId:'0-20'}}]}),false);
  return {j,forecast};
}
const {j,forecast}=await decide('accept');
assert.equal(forecast?.current,100000n);
assert.equal(forecast?.next,-50000n);
for (const [object,field,wrong] of [[p,'guildRank','2'],[p,'substationId','4-6'],[p,'planetId','2-6'],
  [p,'guildId','0-15'],[g,'entrySubstationId','4-3'],[g,'entryRank','20'],[g,'name','Dusk'],[g,'owner','1-44'],
  [invite,'proposer','1-10'],[invite,'joinType','request'],[invite,'substationId','4-8'],[key,'permissions','0'],
  [key,'address','another'],[load,'structsLoad','500000'],[station,'capacity','1200000']] as const) {
  const r:Record<string,string>=object,old=r[field];
  r[field]=wrong;
  assert.equal(await matchesReview(j),false,field);
  r[field]=old;
}
assert.throws(()=>guildApplication([invite,invite],player,guild));
assert.throws(()=>guildApplication([{...invite,registrationStatus:'denied'}],player,guild));
invite.substationId=p.substationId;
assert.equal((await decide('accept')).forecast?.next,100000n);
closing=true;
await assert.rejects(()=>decide('accept'));
assert.equal((await decide('decline')).forecast,undefined,'An unhealthy station must not trap a pilot');
await assert.rejects(()=>decide('withdraw'));
apps=[];
closing=false;
const request=(await decide('request')).j;
g.joinInfusionMinimumBypassByRequest='closed';
assert.equal(await matchesReview(request),false);
await assert.rejects(()=>decide('request'));
apps=[{...invite,joinType:'request',proposer:player,substationId:''}];
const withdraw=(await decide('withdraw')).j;
apps=[];
assert.equal(await matchesReview(withdraw),false);
console.log('Guilds · invitations, requests, rank, load, overrides and pending changes passed');
