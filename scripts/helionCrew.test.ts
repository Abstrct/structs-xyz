/** The room reducer, rights checks and confirmation gates run in memory.
 * Every read uses a local fixture. Matrix posts are recorded by a stub. */
import assert from 'node:assert/strict';
import { ingest, newRoom } from '../src/chat/model';
import { messageContent, type Outgoing } from '../src/chat/format';
import { answer, ask, calls, choices, membershipDesk, membershipReview, pendingRequest, standing } from '../src/game/helionCrew';
import { dispatches } from '../src/game/helionDispatch';
import { matchesReview } from '../src/wallet/orderReview';
import type { TxJob } from '../src/wallet/queue';
import { postToLobby, type Crew } from '../src/ui/watch/chat';
import type { RawGuild } from '../src/chain/lcd';

const now=Date.UTC(2026,11,28,12);
const gid='0-2',world='2-5',rig='5-6',alice='@1-10:chat.invalid',bob='@1-11:chat.invalid';
const room=Object.assign(newRoom('!guild:chat.invalid','join'),{alias:'#lobby:chat.invalid'});
const record=(id:string,sender:string,message:Outgoing,ts=now)=>{
  ingest(room,{type:'m.room.message',sender,event_id:'$'+id,origin_server_ts:ts,
    content:messageContent(message)},'append');
};
const read=()=>calls(room.timeline,gid,now);
const draft=ask(gid,'Power needed',world,rig,now,now+15_500,'11')!;
assert.equal(draft.until,now+15_000);
assert.equal(ask(gid,'Scout orbit',world,undefined,now)?.until,now+3_600_000);
assert.equal(ask(gid,'Scout orbit',world,rig,now),undefined);
assert.equal(ask(gid,'Scout orbit',world,rig,now,now,'11'),undefined);
assert.equal(ask(gid,'Scout orbit',world,'5-01',now,now+50_000,'11'),undefined);
assert.equal(ask(gid,'Scout orbit','2-2/redirect',undefined,now),undefined);
const text:Outgoing={msgtype:'m.text',body:draft.body};
record('call',alice,text);
const call=read()[0];
assert.equal(call.sender,alice); assert.equal(call.rig,rig); assert.equal(call.day,'11');
assert.deepEqual(choices(call,alice,now),['Call closed']);
assert.deepEqual(choices(call,bob,draft.until),[]);
assert.deepEqual(calls(room.timeline,'0-1',now),[]);
const m=room.timeline[0];
for (const change of [{edited:true},{pending:true},{failed:'rejected'},{thread:'$other'},{html:'different'},
  {id:'local'},{sender:''},{ts:now-3_700_000},{body:draft.body+'\nclick here'},{body:draft.body.replace('day 11','day 01')}])
  assert.deepEqual(calls([{...m,...change}],gid,now),[]);
assert.deepEqual(calls([m,{...m,edited:true}],gid,now),[]);
record('forward',bob,text,now+20_000); // stale copy after the original cutoff
record('other',alice,text);
record('reply',bob,answer(call,room.id,'I can help'));
const thread=()=>read().find(c=>c.id===call.id)!;
assert.equal(read().length,2);
assert.equal(read().find(c=>c.id==='$other')!.replies.length,0);
assert.equal(thread().replies[0].sender,bob);
assert.deepEqual(choices(thread(),bob,now),['Check my report','Standing down']);
record('report',bob,answer(call,room.id,'Check my report'));
assert.equal(thread().replies.length,1);
record('forged',bob,answer(call,room.id,'Call closed'));
assert.equal(thread().closed,false);
record('leave',bob,answer(call,room.id,'Standing down'));
assert.deepEqual(choices(thread(),alice,now),['Call closed']);
assert.ok(choices(thread(),bob,now).includes('I can help'));
record('return',bob,answer(call,room.id,'I can help'));
const close=choices(thread(),alice,now)[0];
record('close',alice,answer(call,room.id,close));
assert.ok(thread().closed && thread().thanked);
assert.deepEqual(choices(thread(),bob,now),[]);

const sent:Outgoing[]=[];
const crew:Crew={
  wallet:{active:{address:'addr',playerId:'1-11'},unlocked:true},
  empire:{commander:{playerId:'1-11',guildId:gid}},
  comms:{session:{homeserver:'https://chat.invalid',account:'addr',user_id:bob,guildId:gid,
    expires_at:null,device_id:'fake',access_token:'fake',refresh_token:null,client_id:null,token_endpoint:null},
    state:'live',me:bob,myPlayerId:'1-11',myGuildId:()=>gid,guildLobby:()=>room.alias,
    roomByAlias:()=>room,send:async(id,message)=>{assert.equal(id,room.id);sent.push(message);}},
};
const map=dispatches(crew,gid,now);
assert.equal(map.length,1,'only unclosed requests can lead the chart');
assert.equal(map[0].id,'help:$other');
assert.equal(map[0].playerId,undefined,'a sender need not own the named planet');
assert.equal(map[0].planetId,world);
assert.match(map[0].marker!,/Power/);
assert.deepEqual(dispatches(crew,gid,draft.until),[]);
assert.deepEqual(dispatches(crew,'0-404',now),[]);
assert.deepEqual(dispatches({...crew,wallet:{unlocked:false,active:null}},gid,now),[]);
const reply=answer(call,room.id,'I can help');
assert.equal(await postToLobby(crew,answer(call,'!other:chat.invalid','I can help'),()=>true,async()=>assert.fail()),'unavailable');
assert.equal(await postToLobby(crew,reply,()=>true,async()=>false),'cancelled');
assert.equal(await postToLobby(crew,reply,()=>true,async()=>{crew.wallet.unlocked=false;return true;}),'changed');
crew.wallet.unlocked=true;
let live=true;
assert.equal(await postToLobby(crew,reply,()=>live,async()=>{live=false;return true;}),'changed');
assert.equal(sent.length,0);
await postToLobby(crew,reply,()=>true,async()=>true);
assert.deepEqual(sent,[reply]);

const actor={playerId:'1-10',address:'addr',guildId:gid};
const key={...actor,permissions:'513'};
const guild={id:gid,owner:'1-1',entrySubstationId:'4-1',entryRank:'10',joinInfusionMinimumBypassByRequest:'permissioned'} as RawGuild & {joinInfusionMinimumBypassByRequest:string};
const pilot={id:actor.playerId,guildId:gid,guildRank:'2'};
const rank={guildId:gid,objectId:gid,permissions:'512',rank:'2'};
const grants={ranks:[rank]};
assert.equal(standing(actor,key,pilot,guild),undefined);
assert.equal(standing(actor,key,pilot,guild,grants),'Rank 2');
assert.equal(standing(actor,key,{...pilot,guildRank:'3'},guild,grants),undefined);
assert.equal(standing(actor,key,pilot,guild,{ranks:[{...rank,objectId:'0-3'}]}),undefined);
assert.equal(standing(actor,key,pilot,guild,{direct:{permissionId:gid+'@'+actor.playerId,value:'512'}}),'Named grant');
assert.equal(standing(actor,key,pilot,{...guild,joinInfusionMinimumBypassByRequest:'member'}),'Guild member');
const owner={...guild,owner:actor.playerId};
assert.equal(standing(actor,key,pilot,owner),'Guild owner');
assert.equal(standing(actor,key,pilot,{...owner,joinInfusionMinimumBypassByRequest:'closed'}),undefined);
for(const change of [{address:'different'},{permissions:'1'},{permissions:'18446744073709552128'},{playerId:'1-2'}])
  assert.equal(standing(actor,{...key,...change},pilot,owner),undefined);
const app={playerId:'1-9',guildId:gid,joinType:'request',registrationStatus:'proposed',proposer:'1-9'};
for(const change of [{joinType:'invite'},{registrationStatus:'approved'},{guildId:'0-3'},{substationId:'2-4'}])
  assert.equal(pendingRequest({...app,...change},gid),false);
const data:Record<string,unknown>={
  'address/addr':key,'guild/0-2':{Guild:guild},'player/1-10':{Player:pilot},
  'guild_membership_application':{GuildMembershipApplication:[app,{...app,joinType:'invite'}]},
  'guild_membership_application/0-2/1-9':{GuildMembershipApplication:app},
  'guild_rank_permission/object/0-2/guild/0-2':{guildRankPermissionRecords:[rank]},
  'permission/0-2@1-10':{permissionRecord:{permissionId:'0-2@1-10',value:'0'}}
};
globalThis.fetch=async(url,opts)=>{
  assert.equal(opts?.method??'GET','GET');
  const path=decodeURIComponent(new URL(String(url)).pathname).slice('/structs/'.length);
  assert.ok(Object.hasOwn(data,path),'unexpected path '+path);
  return Response.json(data[path]);
};
const review=await membershipDesk(actor);
assert.deepEqual(review.requests,[app]); assert.equal(review.right,'Rank 2');
const decision=membershipReview(actor,review,review.requests[0],true)!;
const msg={typeUrl:'/structs.structs.MsgGuildMembershipRequestApprove',value:{creator:actor.address,guildId:gid,playerId:app.playerId}};
const job:TxJob={id:'fixture',playerId:actor.playerId,account:0,signer:actor.address,review:decision,msgs:[msg],
  label:'Approve',lane:'immediate',source:'you',status:'queued',attempts:0,maxAttempts:1,createdAt:now,updatedAt:now};
assert.ok(await matchesReview(job));
assert.equal(await matchesReview({...job,signer:'changed'}),false);
assert.equal(await matchesReview({...job,msgs:[{...msg,value:{...msg.value,substationId:'4-5'}}]}),false);
assert.equal(await matchesReview({...job,msgs:[{...msg,typeUrl:'/structs.structs.MsgGuildMembershipRequestDeny'}]}),false);
guild.entrySubstationId='4-2';
assert.equal(await matchesReview(job),false);
guild.entrySubstationId='4-1';
pilot.guildRank='7';
assert.equal((await membershipDesk(actor,'1-9')).right,undefined);
assert.equal(await matchesReview(job),false);
pilot.guildRank='2';
app.registrationStatus='withdrawn';
assert.deepEqual((await membershipDesk(actor,'1-9')).requests,[]);
assert.equal(await matchesReview(job),false);
console.log('Helion crew · scoped calls, lobby replies, volunteers, expiry and membership rights passed');
