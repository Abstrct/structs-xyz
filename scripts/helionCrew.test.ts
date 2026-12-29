/** The room reducer, rights checks and confirmation gates run in memory.
 * Every read uses a local fixture. Matrix posts are recorded by a stub. */
import assert from 'node:assert/strict';
import { addEcho, ingest, newRoom, settleEcho } from '../src/chat/model';
import { messageContent, type Outgoing } from '../src/chat/format';
import { answer, ask, calledRig, calls, choices, coverage, volunteers, membershipDesk, membershipReview, pendingRequest, standing } from '../src/game/helionCrew';
import { readCrewStep } from '../src/game/helionCrewReport';
import { readOrbit } from '../src/game/helionCrewScout';
import { admission } from '../src/game/helionAdmission';
import { dispatches } from '../src/game/helionDispatch';
import { matchesReview } from '../src/wallet/orderReview';
import type { TxJob } from '../src/wallet/queue';
import { postToLobby, type Crew } from '../src/ui/watch/chat';
import type { RawGuild } from '../src/chain/lcd';

const now=Date.UTC(2026,11,28,12);
const gid='0-2',world='2-5',rig='5-6',alice='@1-10:chat.invalid',bob='@1-11:chat.invalid';
{
  const machine={id:rig,locationType:'planet',locationId:world,typeId:15,built:true,destroyed:false};
  const visitor={account:-1,playerId:'1-10',planetId:world,planet:{Planet:{id:world,owner:'1-10',status:'active'}},
    day:{day:'17',deadline:String(now/1000+100)},structs:new Map([[rig,machine]])};
  const spot={rig,world,day:'17',until:now+60_000};
  const check=(p:typeof visitor)=>calledRig(p as unknown as import('../src/game/empire').PlayerState,spot,now);
  assert.equal(check(visitor),rig);
  assert.equal(calledRig({...visitor,account:0} as unknown as import('../src/game/empire').PlayerState,spot,now,'caller'),rig);
  assert.equal(calledRig(visitor as unknown as import('../src/game/empire').PlayerState,spot,now,'caller'),undefined);
  for (const change of [{account:0},{playerId:'1-11'},{planetId:'2-9'},{day:{...visitor.day,day:'18'}},
    {day:{...visitor.day,deadline:String(now/1000)}},{structs:new Map()}])
    assert.equal(check({...visitor,...change}),undefined);
  for(const change of [{destroyed:true},{built:false},{locationType:'fleet'},{locationId:'2-9'},{typeId:19},{id:'5-7'}])
    assert.equal(check({...visitor,structs:new Map([[rig,{...machine,...change}]])}),undefined);
  spot.until=now;
  assert.equal(check(visitor),undefined);
}
const room=Object.assign(newRoom('!guild:chat.invalid','join'),{alias:'#lobby:chat.invalid'});
const record=(id:string,sender:string,message:Outgoing,ts=now)=>{
  ingest(room,{type:'m.room.message',sender,event_id:'$'+id,origin_server_ts:ts,
    content:messageContent(message)},'append');
};
const read=()=>calls(room.timeline,gid,now);
const draft=ask(gid,'Power needed',world,rig,now,now+15_500,'11',{world:'Helion',rig:'Greybox'})!;
assert.equal(draft.until,now+15_000);
assert.equal(ask(gid,'Scout orbit',world,undefined,now)?.until,now+3_600_000);
assert.equal(ask(gid,'Scout orbit',world,rig,now),undefined);
assert.equal(ask(gid,'Scout orbit',world,undefined,now,undefined,''),undefined);
assert.equal(ask(gid,'Scout orbit',world,rig,now,now,'11'),undefined);
assert.equal(ask(gid,'Scout orbit',world,'5-01',now,now+50_000,'11'),undefined);
assert.equal(ask(gid,'Scout orbit','2-2/redirect',undefined,now),undefined);
const text:Outgoing={msgtype:'m.text',body:draft.body,guildWatch:draft.guildWatch};
assert.equal(draft.body,'Guild Watch · Power needed · Greybox on Helion · until 12:00:15 UTC');
assert.deepEqual(messageContent(text)['xyz.structs.guild_watch'],
  {v:1,guild:gid,world,rig,day:'11',need:'Power needed',until:draft.until,subject:'Greybox on Helion'});
for (const name of ['1-340','Pilot 1-1','Slot 2','slot\n7','@1-10:chat.invalid','https://other']) {
  const hidden=ask(gid,'Scout orbit',world,rig,now,undefined,'11',{world:name,rig:name})!;
  assert.equal(hidden.guildWatch.subject,'Production rig on a guild world');
}
record('call',alice,text);
const call=read()[0];
assert.equal(call.sender,alice); assert.equal(call.rig,rig); assert.equal(call.day,'11');
assert.equal(call.openedAt,now,'Delivery history starts at the lobby event, not one hour before a shortened shift ends');
assert.deepEqual(choices(call,alice,now),['Call closed']);
assert.deepEqual(choices(call,bob,draft.until),[]);
assert.deepEqual(calls(room.timeline,'0-1',now),[]);
const m=room.timeline[0];
for (const change of [{edited:true},{pending:true},{failed:'rejected'},{thread:'$other'},{html:'different'},
  {id:'local'},{sender:''},{ts:now-3_700_000},{body:draft.body+'\nclick here'},{body:draft.body.replace('Helion','Vesper')}])
  assert.deepEqual(calls([{...m,...change}],gid,now),[]);
assert.deepEqual(calls([m,{...m,edited:true}],gid,now),[]);
// Names are human-readable fallbacks. Never infer authority or scope from them.
for (const patch of [{v:2},{guild:'0-3'},{world:'1-2'},{rig:'5-00'},{day:'01'},{day:undefined},{rig:undefined},
  {until:draft.until+1},{need:'Escort design'},{subject:'Vesper'},{subject:world},{command:'give power'}])
  assert.deepEqual(calls([{...m,guildWatch:{...draft.guildWatch,...patch}}],gid,now),[]);
for (const guildWatch of [null,true,[],undefined])
  assert.deepEqual(calls([{...m,guildWatch}],gid,now),[]);
const legacy={...m,id:'$old',guildWatch:undefined,
  body:'Guild Watch · Power needed · 0-2 · 2-5 · 5-6 · day 11 · until 2026-12-28 12:00:15 UTC'};
const classic=calls([legacy],gid,now)[0];
assert.equal(classic.rig,rig);
assert.equal(classic.day,'11');
assert.deepEqual(calls([{...legacy,body:legacy.body.replace('day 11','day 01')}],gid,now),[]);
assert.deepEqual(calls([{...legacy,guildWatch:{v:2}}],gid,now),[],'malformed extensions cannot fall back to legacy parsing');
for (const source of [call,classic]) {
  const names=source===call?{sender:'Nova'}:{sender:'Nova',world:'Helion',rig:'Greybox'};
  const wire=messageContent(answer(source,room.id,'I can help',names));
  assert.equal(wire.body,'> Nova · '+draft.body+'\n\nGuild Watch · I can help');
  assert.doesNotMatch(String(wire.formatted_body),/\b\d+-\d+\b|chat.invalid.*@/);
  assert.deepEqual(wire['m.mentions'],{user_ids:[alice]});
  assert.deepEqual(wire['m.relates_to'],{'m.in_reply_to':{event_id:source.id}});
  const mixed={...m,id:'$mixed',sender:bob,body:'Guild Watch · I can help',replyTo:source.id};
  const parent=source===call?m:legacy;
  assert.equal(calls([parent,mixed],gid,now)[0].replies.length,0,'a request cannot also volunteer');
  assert.equal(calls([parent,{...mixed,guildWatch:undefined}],gid,now)[0].replies.length,1);
}
const sending=newRoom('!other:chat.invalid','join');
const echo=addEcho(sending,alice,'draft',messageContent(text));
echo.ts=now;
assert.deepEqual(calls(sending.timeline,gid,now),[]);
settleEcho(sending,'draft','$accepted');
assert.equal(calls(sending.timeline,gid,now)[0].id,'$accepted');
ingest(sending,{type:'m.room.redaction',redacts:'$accepted',sender:alice,content:{}},'append');
assert.equal(echo.guildWatch,undefined);
assert.deepEqual(calls(sending.timeline,gid,now),[]);
record('forward',bob,text,now+20_000); // stale copy after the original cutoff
record('other',alice,text);
record('reply',bob,answer(call,room.id,'I can help'));
const thread=()=>read().find(c=>c.id===call.id)!;
assert.equal(read().length,2);
assert.equal(read().find(c=>c.id==='$other')!.replies.length,0);
assert.equal(thread().replies[0].sender,bob);
assert.deepEqual(choices(thread(),bob,now),['Standing down']);
record('report',bob,answer(call,room.id,'Check my report'));
assert.equal(thread().replies.length,1);
assert.equal(volunteers(thread()).length,0,'a report cannot assign a volunteer');
record('forged',bob,answer(call,room.id,'Call closed'));
assert.equal(thread().closed,false);
record('leave',bob,answer(call,room.id,'Standing down'));
assert.equal(volunteers(thread()).length,0,'standing down reopens coverage');
assert.deepEqual(choices(thread(),alice,now),['Call closed']);
assert.ok(choices(thread(),bob,now).includes('I can help'));
record('return',bob,answer(call,room.id,'I can help'));
const offered=thread();
assert.equal(volunteers(offered).length,1);
const escort={...offered,world:'2-9',id:'$escort',need:'Escort design' as const,until:now+5000};
const scout={...offered,world:'2-8',id:'$scout',need:'Scout orbit' as const,until:now+7000,replies:[]};
const power={...call,id:'$power',until:now+10000};
const example=[escort,offered,power,scout,{...power,id:'$late',until:now},{...power,id:'$closed',closed:true}];
assert.deepEqual(coverage(example,now),[[scout],[power,offered],[escort]],'group by world, uncovered calls first, earliest first');
assert.deepEqual(coverage(example,now,'Power needed',true),[[power]]);
assert.deepEqual(coverage(example,now+8000,undefined,true),[[power]]);
assert.deepEqual(coverage(example,draft.until),[]);
const close=choices(thread(),alice,now)[0];
record('close',alice,answer(call,room.id,close));
assert.ok(thread().closed && thread().thanked);
assert.deepEqual(choices(thread(),bob,now),[]);

// Reports stay under the original request. The fallback quote contains
// neither the old coordinates nor the caller's rig or world name.
const orbitRoom=newRoom('!orbit:chat.invalid','join');
const midnight=Date.UTC(2026,11,29);
const scoutCall=ask(gid,'Scout orbit',world,rig,midnight-30_000,midnight+60_000,'11',{world:'Helion',rig:'Greybox'})!;
const received=(id:string,sender:string,message:Outgoing,ts:number)=>ingest(orbitRoom,{
  type:'m.room.message',event_id:'$'+id,sender,content:messageContent(message),origin_server_ts:ts,
},'append');
const reports=()=>calls(orbitRoom.timeline,gid,midnight+8000)[0];
received('request',alice,{msgtype:'m.text',...scoutCall},midnight-30_000);
const reading={at:midnight-1000,count:1,head:'9-12'};
const scan=answer(reports(),orbitRoom.id,reading,{sender:'Nova'});
assert.equal(messageContent(scan).body,'> Nova · Guild Watch · Scout orbit\n\nGuild Watch · Orbit scan · 1 visiting fleet · 23:59:59 UTC');
assert.doesNotMatch(JSON.stringify(messageContent(scan)),/9-12|2-5|5-6|Greybox|Helion|xyz.structs.guild_watch/);
received('scan',bob,scan,midnight+2000);
const [parent,replyEvent]=orbitRoom.timeline;
assert.deepEqual(reports().scan,{sender:bob,at:reading.at,count:1});
assert.deepEqual(choices(reports(),bob,midnight),['I can help']);
assert.equal(volunteers(reports()).length,0);
assert.ok(choices(reports(),alice,midnight)[0].startsWith('Thanks'));
for (const change of [{edited:true},{pending:true},{sender:alice},{html:'different'},{replyTo:'$other'},
  {body:scan.body+' · all clear',html:undefined},{body:scan.body.replace('1 visiting','01 visiting'),html:undefined},
  {ts:midnight-10_000},{ts:midnight+60_000},{guildWatch:scoutCall.guildWatch}])
  assert.equal(calls([parent,{...replyEvent,...change}],gid,midnight+62000)[0].scan,undefined);
assert.equal(calls([m,{...replyEvent,replyTo:m.id,ts:now}],gid,now)[0].scan,undefined);
received('volunteer',bob,answer(reports(),orbitRoom.id,'I can help'),midnight+3000);
received('again',bob,answer(reports(),orbitRoom.id,{at:midnight+4000,count:0}),midnight+5000);
assert.equal(reports().scan?.count,0);
assert.equal(volunteers(reports()).length,1);
assert.deepEqual(choices(reports(),bob,midnight+5000),['Standing down']);
ingest(orbitRoom,{type:'m.room.redaction',redacts:'$again',sender:bob,content:{}},'append');
assert.equal(reports().scan?.count,1);
assert.equal(volunteers(reports()).length,1);

// A design is only a suggestion on its original rig request. No order,
// machine key or daily production data travels in the reply or its quote.
{
  const proposal=ask(gid,'Escort design',world,rig,now,draft.until,'11',{world:'Helion',rig:'Greybox'})!;
  const root={...m,id:'$design',body:proposal.body,guildWatch:proposal.guildWatch};
  const initial=calls([root],gid,now)[0];
  const idea=answer(initial,room.id,{typeId:8,layer:'land'},{sender:'Nova'});
  assert.equal(messageContent(idea).body,'> Nova · Guild Watch · Escort design\n\nGuild Watch · Escort idea · Archer on Land');
  const reply={...root,id:'$idea',sender:bob,replyTo:root.id,body:idea.body,guildWatch:undefined};
  const after=calls([root,reply],gid,now)[0];
  assert.deepEqual(after.idea,{typeId:8,layer:'land',sender:bob});
  assert.equal(volunteers(after).length,0);
  assert.ok(choices(after,alice,now)[0].startsWith('Thanks'));
  for (const change of [{body:idea.body.replace('Land','Water')},{body:idea.body.replace('Archer','Spearpoint')},
      {sender:alice},{body:idea.body+' · approve'},{edited:true},{replyTo:'$elsewhere'},{pending:true},{html:'give order'}])
    assert.equal(calls([root,{...reply,...change}],gid,now)[0].idea,undefined);
  assert.equal(calls([m,{...reply,replyTo:m.id}],gid,now)[0].idea,undefined);
}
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
assert.equal(map[0].name,'Guild member');
assert.equal(dispatches({...crew,comms:{...crew.comms,nameOf:()=>alice}},gid,now)[0].name,'Guild member');
assert.equal(dispatches({...crew,comms:{...crew.comms,nameOf:()=>'Mora'}},gid,now)[0].name,'Mora');
assert.equal(map[0].playerId,undefined,'a sender need not own the named planet');
assert.equal(map[0].planetId,world);
assert.match(map[0].marker!,/Power/);
assert.deepEqual(dispatches(crew,gid,draft.until),[]);
assert.deepEqual(dispatches(crew,'0-404',now),[]);
assert.deepEqual(dispatches({...crew,wallet:{unlocked:false,active:null}},gid,now),[]);
const reply=answer(call,room.id,'I can help');
assert.equal(await postToLobby(crew,{...text,guildWatch:{...draft.guildWatch,guild:'0-42'}},()=>true,async()=>assert.fail()),'unavailable');
assert.equal(await postToLobby(crew,{...reply,guildWatch:draft.guildWatch},()=>true,async()=>assert.fail()),'unavailable');
assert.equal(await postToLobby(crew,answer(call,'!other:chat.invalid','I can help'),()=>true,async()=>assert.fail()),'unavailable');
assert.equal(await postToLobby(crew,reply,()=>true,async()=>false),'cancelled');
assert.equal(await postToLobby(crew,reply,()=>true,async()=>{crew.wallet.unlocked=false;return true;}),'changed');
crew.wallet.unlocked=true;
let live=true;
assert.equal(await postToLobby(crew,reply,()=>live,async()=>{live=false;return true;}),'changed');
assert.equal(sent.length,0);
await postToLobby(crew,reply,()=>true,async()=>true);
assert.deepEqual(sent,[reply]);

// A promise, unrelated pilot, shifted day or mismatched rig cannot earn credit.
const observed={playerId:'1-10',planetId:world,structId:rig,progress:5,required:6,kind:2,underRaid:true,online:false,solvedToday:false};
const window={height:'102',day:'11',deadline:String(now/1000+200)};
const orbit={id:world,status:'active',owner:'1-10',locationListCount:'1',locationListStart:'9-12'};
async function sample(first={},last={},pilot={},day='11') {
  let reads=0;
  globalThis.fetch=async(url,opts)=>{
    assert.equal(opts?.method??'GET','GET');
    if (String(url).endsWith('/planet/'+world)) return Response.json({Planet:{...orbit,...(reads++?last:first)}});
    if (String(url).endsWith('/player/1-10')) return Response.json({Player:{id:'1-10',planetId:world,guildId:gid,...pilot}});
    assert.ok(String(url).endsWith('/production/struct/'+rig));
    return Response.json({production:observed,window:{...window,day,deadline:String(midnight/1000+200)}});
  };
  return readOrbit(reports(),'1-10',gid,()=>midnight);
}
assert.equal((await sample())?.count,1);
for (const patch of [{owner:'1-11'},{status:'closed'},{id:'2-2'},{locationListCount:''},{locationListCount:'2'},
  {locationListStart:'9-13'},{locationListStart:''},{locationListCount:'0',locationListStart:''}]) {
  assert.equal(await sample(patch),undefined);
  assert.equal(await sample({},patch),undefined);
}
assert.equal(await sample({},{},{guildId:'0-5'}),undefined);
assert.equal(await sample({},{},{planetId:'2-2'}),undefined);
assert.equal(await sample({},{},{},'12'),undefined);
const readRig=()=>readCrewStep(call,'1-10',gid,()=>now);
let observation={...observed},bound={...observed},at={...window};
globalThis.fetch=async(url,opts)=>{
  assert.equal(opts?.method??'GET','GET');
  if (String(url).endsWith('/production/player/1-10')) return Response.json({window:at,refine:bound});
  if (String(url).endsWith('/player/1-10')) return Response.json({Player:{id:'1-10',planetId:world,guildId:gid}});
  assert.ok(String(url).endsWith('/production/struct/'+rig));
  return Response.json({window,production:observation});
};
assert.match((await readRig())!.text,/Greybox · 5\/6 · Raid holds/);
for(const patch of [{playerId:'1-11'},{planetId:'2-3'},{structId:'5-9'},{progress:6},{job:{day:'9'}},{kind:9}]) {
  observation={...observed,...patch,solvedToday:true};
  assert.equal(await readRig(),undefined);
}
observation={...observed,progress:0,solvedToday:true,underRaid:false};
assert.equal(await readRig(),undefined,'an earlier owner reading cannot establish credit');
bound={...observation};
assert.equal((await readRig())!.text,'Greybox · Step credited today');
for(const change of [{playerId:'1-20'},{structId:'5-1'},{planetId:'2-11'},{kind:1},{online:true},
    {attempt:'89'},{activationBlocker:'destroyed'},{solvedToday:false},{progress:2}]) {
  bound={...observation,...change};
  assert.equal(await readRig(),undefined,'credit requires the same bound rig');
}
bound={...observation};
for(const change of [{day:'10'},{height:'101'},{deadline:'0'}]) {
  at={...window,...change};
  assert.equal(await readRig(),undefined,'stale owner reading');
}
at={...window};
for(const activationBlocker of ['destroyed','building','invalid_location','bound_elsewhere']) {
  Object.assign(observation,{activationBlocker});
  assert.equal(await readRig(),undefined);
}
observation={...bound};
window.day='12';
assert.equal(await readRig(),undefined,'do not infer a result after rollover');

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
const station={id:'4-1',name:'Harbor',owner:'1-1',deletion_pending:false};
const supply={capacity:'2000000',load:'0',connectionCount:'2',connectionCapacityMaximum:'0',connectionCapacity:'900000'};
const recruit={id:app.playerId,name:'Nimbus',planetId:'2-90',guildId:'0-5',guildRank:'50',substationId:'4-4'};
const data:Record<string,unknown>={
  'address/addr':key,'guild/0-2':{Guild:guild},'player/1-10':{Player:pilot},
  'player/1-9':{Player:recruit,gridAttributes:{capacity:'0',load:'0',structsLoad:'750000'}},
  'substation/4-1':{Substation:station,gridAttributes:supply},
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
const preview=await admission(app,review.entry,true);
assert.deepEqual(preview.forecast,{station:'Harbor',before:900000n,share:600000n,margin:-150000n});
assert.deepEqual((await admission(app,'',true)).forecast,{station:'No station',before:0n,share:0n,margin:-750000n});
recruit.substationId=review.entry;
assert.equal((await admission(app,review.entry,true)).forecast?.share,900000n,'an existing connection does not split the station twice');
recruit.substationId='4-4';
const decision=membershipReview(actor,review,review.requests[0],true,preview.facts)!;
const msg={typeUrl:'/structs.structs.MsgGuildMembershipRequestApprove',value:{creator:actor.address,guildId:gid,playerId:app.playerId}};
const job:TxJob={id:'fixture',playerId:actor.playerId,account:0,signer:actor.address,review:decision,msgs:[msg],
  label:'Approve',lane:'immediate',source:'you',status:'queued',attempts:0,maxAttempts:1,createdAt:now,updatedAt:now};
assert.ok(await matchesReview(job));
station.deletion_pending=true;
assert.equal(await matchesReview(job),false,'closing station rejects approval');
const denial=membershipReview(actor,review,review.requests[0],false,(await admission(app,review.entry,false)).facts)!;
const denyJob={...job,review:denial,msgs:[{...msg,typeUrl:'/structs.structs.MsgGuildMembershipRequestDeny'}]};
assert.ok(await matchesReview(denyJob),'a refusal never needs power');
station.deletion_pending=false;
recruit.planetId='2-91';
assert.equal(await matchesReview(job),false);
assert.equal(await matchesReview(denyJob),false);
recruit.planetId='2-90';
Object.assign(supply,{capacity:'4000000',connectionCapacity:'1800000'});
assert.equal(await matchesReview(job),false,'station changed after review');
Object.assign(supply,{capacity:'2000000',connectionCapacity:'900000'});
assert.ok(await matchesReview(job));
assert.equal(await matchesReview({...job,signer:'changed'}),false);
assert.equal(await matchesReview({...job,review:{...decision,facts:''}}),false,'missing power review requires a fresh decision');
assert.equal(await matchesReview({...job,msgs:[{...msg,value:{...msg.value,substationId:'4-5'}}]}),false);
assert.equal(await matchesReview({...job,msgs:[{...msg,typeUrl:'/structs.structs.MsgGuildMembershipRequestDeny'}]}),false);
guild.entrySubstationId='4-2';
assert.equal(await matchesReview(job),false);
guild.entrySubstationId='4-1';
guild.entryRank='0';
assert.equal(await matchesReview(job),false,'unassigned is not a usable entry rank');
guild.entryRank='10';
pilot.guildRank='7';
assert.equal((await membershipDesk(actor,'1-9')).right,undefined);
assert.equal(await matchesReview(job),false);
pilot.guildRank='2';
app.registrationStatus='withdrawn';
assert.deepEqual((await membershipDesk(actor,'1-9')).requests,[]);
assert.equal(await matchesReview(job),false);
console.log('Helion crew · scoped calls, lobby replies, volunteers, expiry and membership rights passed');
