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
const primary={stored:{ownerId:player},storedCapacity:load.capacity,usablePrimaryCapacity:'50000',infusionInventoryComplete:true};
const key={address,playerId:player,permissions:'512'};
let apps=[invite],closing=false,legacy=false,reads=0;
const depot={depot:{id:'12-2',substationId:'4-2',listings:[
  {typeId:'3',stock:'1',ask:'10',bid:'1',maximum:'1'}]},supply:'450000',draw:'400000',height:'120',
  guildId:guild,denom:'uguild.'+guild,vaultAddress:'structs1fixture',fills:[{typeId:'3',bidQuantity:'0',askQuantity:'1'}]};
let depots:typeof depot[]=[];
let anotherPage=false;
globalThis.fetch=async(url,opts)=>{
  const u=new URL(String(url));
  assert.equal(opts?.method || 'GET','GET');
  assert.ok(u.pathname.startsWith('/structs/fleet-depot/by-substation/'));
  assert.equal(u.searchParams.get('pagination.limit'),'32');
  return Response.json({depots,pagination:{next_key:anotherPage?'more':''}});
};
Object.assign(lcd,{guild:async()=>g,player:async()=>({Player:p,gridAttributes:load}),address:async()=>key,
  diversity:async()=>{reads++;if (legacy) throw Error('Unavailable');return primary;},
  list:async()=>apps,
  entity:async(_:string,id:string)=>({Substation:{id,owner:g.owner,deletion_pending:closing},gridAttributes:station})});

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
depots=[depot];
assert.equal(await matchesReview(j),false,'The new deposit would darken the yard');
assert.match((await guildDecision(actor,guild,'accept')).risk!.text,/100 W short.*sabotaged/);
const warned=await decide('accept');
anotherPage=true;
assert.equal(await matchesReview(warned.j),false,'A partial station report cannot confirm one affected depot');
anotherPage=false;
depot.depot.substationId='4-9';
assert.equal(await matchesReview(warned.j),false,'A different station cannot establish the exposure');
assert.match((await guildDecision(actor,guild,'accept')).risk!.text,/unverified/);
depot.depot.substationId='4-2';
depot.supply='449000';
assert.equal(await matchesReview(warned.j),false,'The depot report must agree with this station');
depots=[];
assert.equal(await matchesReview(warned.j),false,'Stock changed before signing');
primary.usablePrimaryCapacity='20000';
assert.equal(await matchesReview(j),false,'A changed usable supply voids the first forecast');
const discounted=await decide('accept');
assert.equal(discounted.forecast?.current,70000n);
assert.equal(discounted.forecast?.next,-80000n);
legacy=true;
assert.equal(await matchesReview(discounted.j),false);
const unverified=await decide('accept');
assert.equal(unverified.forecast?.next,undefined,'Do not promise the full stored reactor balance');
const count=reads;
await decide('decline');
assert.equal(reads,count,'Closing an invitation needs no extra power read');
legacy=false;
primary.usablePrimaryCapacity='50000';
assert.equal(await matchesReview(unverified.j),false,'Power is now known. Review it again');
assert.ok(await matchesReview(j));
load.structsLoad='18446744073709551615';
assert.equal(await matchesReview(j),false,'A failed shift projection is not an enormous power deficit');
load.structsLoad='400000';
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
