/** The room reducer, rights checks and confirmation gates run in memory.
 * Every read uses a local fixture. Matrix posts are recorded by a stub. */
import assert from 'node:assert/strict';
import { addEcho, ingest, newRoom, settleEcho } from '../src/chat/model';
import { messageContent, type Outgoing } from '../src/chat/format';
import { answer, ask, calledRig, calls, choices, coverage, crewBalance, volunteers, membershipDesk, membershipReview, pendingRequest, standing } from '../src/game/helionCrew';
import { readCrewStep } from '../src/game/helionCrewReport';
import { readOrbit } from '../src/game/helionCrewScout';
import { admission, admissionImpact, admissionWarning, watchAdmission, watchedRig } from '../src/game/helionAdmission';
import { dispatches } from '../src/game/helionDispatch';
import { matchesReview } from '../src/wallet/orderReview';
import type { TxJob } from '../src/wallet/queue';
import { postToLobby, type Crew } from '../src/ui/watch/chat';
import type { RawGuild } from '../src/chain/lcd';

const now=Date.UTC(2026,11,28,12);
const gid='0-2',world='2-5',rig='5-6',alice='@1-10:chat.invalid',bob='@1-11:chat.invalid';
{
  const grid={capacity:0n,connectionCapacity:200000n,load:0n,structsLoad:300000n};
  assert.match(crewBalance(grid),/100 W short/);
  assert.match(crewBalance({...grid,capacity:150000n}),/50 W free/);
  assert.match(crewBalance({...grid,capacity:99999n}),/0\.001 W short/);
  assert.match(crewBalance(),/Waiting/);
  for (const capacity of [0n,150000n]) assert.equal(crewBalance({...grid,capacity,gridPending:true}),crewBalance());
}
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
for (const userId of [alice,bob]) room.members.set(userId,{userId,membership:'join'});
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
const {chart:map,rigCalls}=dispatches(crew,gid,now);
assert.equal(map.length,1,'only unclosed requests can lead the chart');
assert.equal(map[0].id,'help:$other');
assert.equal(map[0].name,'Guild member');
assert.equal(dispatches({...crew,comms:{...crew.comms,nameOf:()=>alice}},gid,now).chart[0].name,'Guild member');
assert.equal(dispatches({...crew,comms:{...crew.comms,nameOf:()=>'Mora'}},gid,now).chart[0].name,'Mora');
assert.equal(map[0].playerId,undefined,'a sender need not own the named planet');
assert.deepEqual(rigCalls,[],'the volunteer cannot take over the caller’s shift');
const caller={...crew,wallet:{...crew.wallet,active:{address:'addr',playerId:'1-10'}},
  empire:{commander:{playerId:'1-10',guildId:gid}},comms:{...crew.comms,me:alice,myPlayerId:'1-10',
    session:{...crew.comms.session!,user_id:alice}}};
const homeCall={id:'$other',world,rig,day:'11',until:draft.until,status:'1 offer'};
assert.deepEqual(dispatches(caller,gid,now).rigCalls,[{...homeCall,status:'No offers'}]);
assert.equal(map[0].planetId,world);
assert.match(map[0].marker!,/Power/);
const empty={chart:[],rigCalls:[]};
assert.deepEqual(dispatches(caller,gid,draft.until),empty);
assert.deepEqual(dispatches(crew,'0-404',now),empty);
assert.deepEqual(dispatches({...crew,wallet:{unlocked:false,active:null}},gid,now),empty);
{
  const other=calls(room,gid,now)[0];
  record('another',bob,answer(other,room.id,'I can help'));
  assert.match(dispatches(caller,gid,now).chart[0].marker!,/Offer/);
  const status=(name:string)=>dispatches({...caller,comms:{...caller.comms,nameOf:()=>name}},gid,now).rigCalls[0].status;
  assert.equal(status('Vela'),'Vela offered');
  for (const name of [bob,'Pilot 1-1','Very long callsign']) assert.equal(status(name),'1 offer');
  const join=(user:string,membership:string,id:string)=>ingest(room,{type:'m.room.member',
    state_key:user,sender:user,event_id:'$'+id,origin_server_ts:now,content:{membership}},'append');
  join(bob,'leave','left');
  assert.match(dispatches(caller,gid,now).chart[0].marker!,/Power/,'The offer ended with the lobby departure');
  assert.equal(status('Vela'),'Offer ended');
  join(bob,'join','back');
  assert.deepEqual(choices(calls(room,gid,now)[0],bob,now),['I can help'],'Rejoining does not renew the offer');
  record('reoffer',bob,answer(other,room.id,'I can help'));
  assert.match(dispatches(caller,gid,now).chart[0].marker!,/Offer/);
  record('camera',alice,{msgtype:'m.text',...ask(gid,'Scout orbit',world,undefined,now)!});
  assert.equal(dispatches(caller,gid,now).chart[0].id,'help:$camera');
  assert.deepEqual(dispatches(caller,gid,now).rigCalls,[homeCall],'A higher priority call hides the marker only');
  for (let i=1;i<=4;i++) record('other'+i,bob,{msgtype:'m.text',...ask(gid,'Scout orbit','2-'+i,undefined,now,now+10000)!});
  const {chart,rigCalls}=dispatches(caller,gid,now);
  assert.equal(chart.length,4);
  assert.equal(chart.some(x=>x.planetId===world),false);
  assert.deepEqual(rigCalls,[homeCall],'The world can leave the chart while the call remains on its rig');
  join(alice,'ban','gone');
  join(alice,'join','again');
  assert.deepEqual(dispatches(caller,gid,now).rigCalls,[],'New lobby membership cannot reopen old requests');
  assert.deepEqual(choices(calls(room,gid,now).find(c=>c.id===other.id)!,bob,now),[]);
}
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
for(const change of [{day:'10'},{height:'101'},{height:'102.5'},{height:'Infinity'},{deadline:'0'}]) {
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
const recruitGrid={capacity:'0',load:'0',structsLoad:'750000'};
const data:Record<string,unknown>={
  'address/addr':key,'guild/0-2':{Guild:guild},'player/1-10':{Player:pilot},
  'player/1-9':{Player:recruit,gridAttributes:recruitGrid},
  'substation/4-1':{Substation:station,gridAttributes:supply},
  'fleet-depot/by-substation/4-1':{depots:[]},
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
{
  // The next connection dilutes the station's share. A real power call
  // can now fall short again, even though the original feed is still live.
  const at=Date.now(), saved={...supply};
  const member={id:'1-11',guildId:gid,name:'Nova',planetId:world,substationId:station.id};
  const request={...call,sender:bob,need:'Power needed' as const,world,rig,day:'11',until:at+120000,openedAt:at,closed:false};
  let current=true;
  const focus={...actor,call:request,owner:member.id,guild:gid,account:0,home:station.id,current:()=>current};
  const machine={...observed,playerId:member.id,underRaid:false,attempt:'7',nextStep:6,hasOre:true,
    activationBlocker:'',submissionBlocker:'inactive',job:null as {day:string;step:number;startHeight:string}|null};
  const grid={capacity:'350000',load:'0',structsLoad:'0'};
  const proof={stored:{ownerId:member.id},storedCapacity:grid.capacity,usablePrimaryCapacity:'300000',infusionInventoryComplete:true};
  const shift={height:'120',day:'11',deadline:String(Math.floor(at/1000)+600)};
  const planet={...orbit,owner:member.id,land:[rig],water:[],locationListCount:'0',locationListStart:''};
  data['player/'+member.id]={Player:member,gridAttributes:grid};
  data['owner/'+member.id+'/reactor-diversity']=proof;
  data['planet/'+world]={Planet:planet};
  data['production/struct/'+rig]={production:machine,window:shift};
  Object.assign(supply,{capacity:'1000000',connectionCount:'4',connectionCapacity:'225000'});
  const reading=await admission(app,review.entry,true),future=reading.forecast!;
  assert.deepEqual([future.before,future.share],[225000n,180000n]);
  const check=()=>admissionImpact(focus,station.id,future.before,future.share);
  const warning=(await check())!;
  assert.match(warning.text,/Nova’s Greybox at startup · 25 W spare → 20 W short/);
  assert.ok(await warning.unchanged());
  const plan=membershipReview(actor,review,review.requests[0],true,reading.facts)!;
  assert.equal(watchAdmission(plan),plan,'An ordinary admission needs no lobby evidence');
  const watched=watchAdmission(plan,warning);
  const copy=JSON.parse(JSON.stringify(watched));
  const queued={...job,review:copy};
  assert.equal(watchedRig(copy)?.request,focus);
  assert.doesNotMatch(JSON.stringify(copy),/Nova|chat.invalid|5-6|1-11|Greybox/);
  assert.ok(await matchesReview(queued),'Same watch and membership after a queue delay');
  assert.equal(await matchesReview({...job,review:{...watched,watch:crypto.randomUUID()}}),false,'New session lost the warning');
  assert.equal(watchedRig({...watched,applicant:'1-24'}),undefined,'No handoff to a different applicant');
  const clock=Date.now;
  try {
    Date.now=()=>at+46000;
    assert.equal(await matchesReview(queued),false,'An expired rig reading needs a new decision even while the call is open');
  } finally {Date.now=clock;}
  assert.equal(await admissionImpact(focus,station.id,future.before,future.before),undefined,'No new connection');
  assert.equal(await admissionImpact(focus,'4-9',future.before,future.share),undefined,'Different station');
  assert.equal(await admissionImpact(focus,station.id,future.before,1n),undefined,'Conflicting forecasts');
  current=false;
  assert.equal(await matchesReview(queued),false,'Call unavailable before signing');
  assert.equal(await warning.unchanged(),false,'Closed, withdrawn or switched lobby');
  assert.equal(await check(),undefined);
  current=true;
  grid.load='1';
  assert.equal(await matchesReview(queued),false,'Station and applicant unchanged but the watched rig now needs more power');
  assert.equal(await warning.unchanged(),false,'A new load invalidates the approval text');
  grid.load='0';
  machine.hasOre=false;
  assert.equal(await check(),undefined);
  machine.hasOre=true;
  machine.online=true;
  grid.structsLoad='500000';
  assert.equal(await check(),undefined,'An unconfirmed shift is not evidence of a working rig');
  Object.assign(machine,{job:{day:shift.day,step:6,startHeight:'110'},activationBlocker:'active',submissionBlocker:''});
  assert.match((await check())!.text,/Nova’s Greybox · 25 W spare → 20 W short/,'A running rig already contributes to the load');
  // A second call with enough reserve must not hide Nova's lost shift.
  const other={...member,id:'1-12',name:'Iris',planetId:'2-12'};
  const second={...focus,owner:other.id,call:{...request,id:'$other',sender:'@1-12:chat.invalid',world:other.planetId,rig:'5-12'}};
  const otherGrid={...grid};
  data['player/1-12']={Player:other,gridAttributes:otherGrid};
  data['owner/1-12/reactor-diversity']={...proof,stored:{ownerId:other.id},usablePrimaryCapacity:'350000'};
  data['planet/2-12']={Planet:{...planet,id:other.planetId,owner:other.id,land:[second.call.rig]}};
  data['production/struct/5-12']={production:{...machine,playerId:other.id,planetId:other.planetId,structId:second.call.rig},window:shift};
  const warn=(...rows:typeof focus[])=>admissionWarning(rows,station.id,future.before,future.share);
  assert.match((await warn(second))!.text,/Iris’s Greybox · 75 W spare → 30 W spare/);
  for (const rows of [[second,focus],[focus,second],[second,second,second,focus]]) {
    const chosen=(await warn(...rows))!;
    assert.match(chosen.text,/Nova’s Greybox · 25 W spare → 20 W short/);
    grid.load='1';
    assert.equal(await chosen.unchanged(),false,'Recheck the rig that was shown');
    grid.load='0';
  }
  otherGrid.capacity='0';
  assert.match((await warn(second,focus))!.text,/Nova’s Greybox/,'Prefer a new deficit over an existing one');
  other.guildId='0-7';
  assert.equal(await warn(second),undefined);
  assert.match((await warn(second,focus))!.text,/Nova’s Greybox/,'An unverifiable pilot must not hide another rig');
  const invalid=(day:string)=>({...second,call:{...second.call,day}});
  assert.equal(await warn(invalid('9'),invalid('10'),second,focus),undefined,'Stop after three distinct checks');
  proof.infusionInventoryComplete=false;
  await assert.rejects(check(),/Supply unavailable/);
  proof.infusionInventoryComplete=true;
  shift.day='12';
  await assert.rejects(check(),/Home changed/);
  shift.day='11';
  member.guildId='0-9';
  await assert.rejects(check(),/Home changed/);
  member.guildId=gid;
  planet.land=[];
  await assert.rejects(check(),/Rig changed/);
  Object.assign(supply,saved);
}
assert.ok(await matchesReview(job));
{
  const original={...supply};
  Object.assign(supply,{connectionCount:'0',connectionCapacity:'1800000'});
  const first=await admission(app,review.entry,true);
  assert.deepEqual(first.forecast,{station:'Harbor',before:0n,share:1800000n,margin:1050000n});
  assert.equal(first.risk,undefined);
  // A pair of Breakaways needs 600 W. One more connection leaves the
  // depot just one milliwatt short, even though both round to 600 W.
  Object.assign(supply,{capacity:'1999999',connectionCount:'2',connectionCapacity:'899999'});
  const view=(n:number)=>({depot:{id:'12-'+n,substationId:station.id,listings:[
    {typeId:'9',stock:'2',maximum:'2',ask:'40',bid:'32'}]},guildId:'0-'+n,denom:'uguild.0-'+n,
    vaultAddress:'structs1fixture',supply:'899999',draw:'600000',height:'111',
    fills:[{typeId:'9',askQuantity:'2',bidQuantity:'0'}]});
  const depots=[view(3)];
  data['fleet-depot/by-substation/4-1']={depots};
  const queue=async()=>{
    const {risk,facts}=await admission(app,review.entry,true);
    const plan=membershipReview(actor,review,review.requests[0],true,facts,risk?.id)!;
    const restored:typeof plan=JSON.parse(JSON.stringify(plan));
    assert.ok(await matchesReview({...job,review:restored}));
    return {risk,restored};
  };
  const {risk,restored}=await queue();
  assert.match(risk!.text,/0\.001 W short/);
  assert.equal(restored.yard,'12-3','A reopened review keeps the affected depot, even for another guild');
  for (const yard of ['12-2','12-03','4-1'])
    assert.equal(await matchesReview({...job,review:{...restored,yard}}),false);
  depots.push(view(2));
  assert.equal(await matchesReview({...job,review:restored}),false,'Another yard now depends on the station');
  const multiple=await queue();
  assert.match(multiple.risk!.text,/2 depots/);
  assert.equal(multiple.restored.yard,undefined,'Never choose one of several affected depots');
  depots.length=0;
  Object.assign(supply,original);
}
{
  recruitGrid.capacity='200000';
  const proof={stored:{ownerId:recruit.id},storedCapacity:'200000',usablePrimaryCapacity:'100000',infusionInventoryComplete:true};
  data['owner/1-9/reactor-diversity']=proof;
  const next=await admission(app,review.entry,true);
  assert.equal(next.forecast?.margin,-50000n,'A new pilot can be short despite a larger stored supply');
  const queued={...job,review:{...decision,facts:next.facts}};
  assert.ok(await matchesReview(queued));
  proof.usablePrimaryCapacity='150000';
  assert.equal(await matchesReview(queued),false);
  proof.infusionInventoryComplete=false;
  const unknown=await admission(app,review.entry,true);
  assert.equal(unknown.forecast?.margin,undefined);
  assert.equal(unknown.forecast?.share,600000n,'Unknown private supply does not hide the public station effect');
  assert.equal(await matchesReview(queued),false);
  assert.ok(await matchesReview({...job,review:{...decision,facts:unknown.facts}}));
  recruitGrid.capacity='0';
}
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
