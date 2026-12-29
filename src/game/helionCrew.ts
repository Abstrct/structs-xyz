/** Calls live in the joined guild lobby. Chat event identity binds replies.
 * The author's words can establish a request, never a fleet order or payout. */
import type { Msg as ChatEvent, Room } from '../chat/model';
import type { GuildWatch, Outgoing } from '../chat/format';
import type { Msg } from '../wallet/encode';
import { lcd, LCD_URL, type RawGuild } from '../chain/lcd';
import { validId } from './depotId';
import { powerReserve, gridHealth, type GridIn } from './economy';
import type { PlayerState } from './empire';
import { AMBIT_FLAG, AMBIT_NAME, STRUCT_TYPES, typeOf } from '../data/catalogue';

export const needs=['Scout orbit','Power needed','Escort design'] as const;
export type Need = typeof needs[number];
export const answers=['I can help','Standing down','Check my report','Call closed','Thanks, crew · Call closed'] as const;
export type Answer = typeof answers[number];
type Reply = {sender:string; action:Answer; at:number; unavailable?:boolean};
export type EscortIdea={typeId:number;layer:'land'|'water'};
export type OrbitScan={count:number;at:number};
export interface Call {
  id:string; sender:string; body:string; need:Need; world:string; rig?:string;
  until:number; openedAt?:number; day?:string; subject?:string; closed:boolean; thanked:boolean; replies:Reply[];
  unavailable?:boolean;
  scan?:OrbitScan & {sender:string};
  idea?:EscortIdea & {sender:string};
}

export function crewBalance(p?:GridIn & {gridPending?:boolean}) {
  if (!p || p.gridPending) return 'Waiting for a fresh power reading.';
  return 'Your colony · '+powerReserve(gridHealth(p).headroom)+'. Replying sends no power.';
}

/** A call may direct a visitor's camera once. Never turn a vanished
 * machine into an empty build site or follow a previous shift elsewhere. */
export function calledRig(p:PlayerState,c:Pick<Call,'rig'|'world'|'day'|'until'>,now:number,role:'guest'|'caller'='guest') {
  const s=c.rig && p.structs.get(c.rig), home=p.planet?.Planet;
  if (s && (role==='guest'?p.account<0:p.account>=0) && c.day && p.day?.day===c.day && Number(p.day.deadline)*1000>now && c.until>now &&
      p.planetId===c.world && home?.id===c.world && home.owner===p.playerId && ['active','0'].includes(home.status) &&
      s.id===c.rig && s.built && s.locationType==='planet' && s.locationId===c.world && !s.destroyed &&
      (s.typeId===14 || s.typeId===15)) return s.id;
}

const prefix='Guild Watch · ';
const hour=3_600_000;
const utc=(at:number)=>new Date(at).toISOString().slice(0,19).replace('T',' ')+' UTC';
type Labels={world?:string;rig?:string;sender?:string};
const unsafe=/\d+-\d+|\bslot \d+|https?:|@|structs1\w+/iu;
const clean=(name:unknown,otherwise:string)=>{
  if (typeof name!=='string') return otherwise;
  const label=name.replace(/[<>·\p{Cc}\p{Cf}]/gu,' ').replace(/\s+/g,' ').trim();
  return !label || unsafe.test(label)?otherwise:[...label].slice(0,36).join('').trim();
};
const subject=(rig?:string,names:Labels={})=>(rig?clean(names.rig,'Production rig')+' on ':'')+clean(names.world,'a guild world');
const namedBody=(need:string,label:string,until:number)=>prefix+need+' · '+label+' · until '+utc(until).slice(11);
export const scanLine=({count,at}:OrbitScan)=>count+' visiting fleet'+(count===1?'':'s')+' · '+utc(at).slice(11);

// The parent identifies the rig. An idea is a catalogue name and a layer,
// never an instruction, attached payload or claim to an available berth.
function ideaLine({typeId,layer}:EscortIdea) {
  return 'Escort idea · '+typeOf(typeId).defaultCosmeticName+' on '+AMBIT_NAME[layer];
}

function suggestion(body:string) {
  const layer=body.endsWith(' on Land')?'land':'water';
  for (const t of STRUCT_TYPES) {
    const idea={typeId:t.id,layer} as EscortIdea;
    if (t.category==='fleet' && t.canDefend && t.possibleAmbit===AMBIT_FLAG[layer] &&
        prefix+ideaLine(idea)===body) return idea;
  }
}

// The reply's parent already identifies the world. Only the count and
// observation time travel with it. A scan never assigns or withdraws a pilot.
function observation(m:ChatEvent) {
  const match=/^Guild Watch · Orbit scan · (0|[1-9]\d{0,2}) visiting fleets? · (\d\d):(\d\d):(\d\d) UTC$/.exec(m.body);
  if (!match) return;
  const [,n,h,min,s]=match;
  const clock=(Number(h)*3600+Number(min)*60+Number(s))*1000;
  // Resolve midnight against the lobby event, never the day of replay.
  const at=clock+Math.round((m.ts-clock)/86400000)*86400000;
  const scan={count:Number(n),at,sender:m.sender};
  if (at>0 && at<=8.64e15 && at<=m.ts+5000 && m.ts-at<90000 && m.body===prefix+'Orbit scan · '+scanLine(scan)) return scan;
}

export function ask(guild:string, need:Need, world:string, rig:string|undefined, now:number, deadline?:number,day?:string,names?:Labels) {
  const until=Math.floor(Math.min(now+hour,deadline??Infinity)/1000)*1000;
  if (!validId(guild,'0-') || !validId(world,'2-') || rig!==undefined && !validId(rig,'5-') ||
      (rig!==undefined)!==(day!==undefined) || day!==undefined && !positive(day) || !needs.includes(need) || !Number.isSafeInteger(until) ||
      until<=now || until>8.64e15) return;
  const guildWatch:GuildWatch={v:1,guild,world,need,until,subject:subject(rig,names),...(rig?{rig,day}:{})};
  return {body:namedBody(need,guildWatch.subject,until),until,guildWatch};
}

function request(m:ChatEvent,guild:string):Call|undefined {
  if (m.guildWatch!==undefined) {
    // Never fall back to reading ids out of a message with a malformed or
    // unknown extension. A subject is display text, never an authority claim.
    const x=m.guildWatch as GuildWatch;
    if (!x || typeof x!=='object' || Array.isArray(x) || x.v!==1 || x.guild!==guild ||
        Object.keys(x).some(k=>!['v','guild','world','need','until','subject','rig','day'].includes(k)) ||
        typeof x.world!=='string' || typeof x.subject!=='string' || !x.subject.trim() || x.subject.length>148 ||
        /[<>·\p{Cc}\p{Cf}]/u.test(x.subject) || unsafe.test(x.subject) ||
        x.rig!==undefined && typeof x.rig!=='string' || x.day!==undefined && typeof x.day!=='string' ||
        !Number.isSafeInteger(x.until) || x.until<=m.ts || x.until>m.ts+hour+60_000) return;
    const {need,world,rig,day,until}=x;
    if (ask(guild,need as Need,world,rig,until-hour,until,day)?.until!==until ||
        namedBody(need,x.subject,until)!==m.body) return;
    return {id:m.id,sender:m.sender,body:m.body,subject:x.subject,need:need as Need,world,rig,day,until,closed:false,thanked:false,replies:[]};
  }
  // Existing lobbies still contain the original text-only wire format.
  const [,need,gid,world,rig,day,time]=/^Guild Watch · ([A-Za-z ]+) · (0-\d+) · (2-\d+)(?: · (5-\d+) · day (\d+))? · until (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC)$/.exec(m.body) || [];
  if (!time || gid!==guild || !needs.includes(need as Need)) return;
  const until=Date.parse(time.slice(0,19).replace(' ','T')+'Z');
  // Allow a little skew between the client clock and the lobby clock.
  if (until<=m.ts || until>m.ts+hour+60_000 || ask(guild,need as Need,world,rig,until-hour,until,day)?.until!==until ||
      utc(until)!==time) return;
  return {id:m.id,sender:m.sender,body:m.body,need:need as Need,world,rig,day,until,closed:false,thanked:false,replies:[]};
}

export const openCall=(c:Call,now:number)=>!c.closed && !c.unavailable && c.until>now;

/** A departure ends a promise, even after a rejoin. Keep the message in
 * its original thread. Only the joined lobby can establish availability. */
export function calls(source:ChatEvent[] | Room,guild:string,now:number) {
  const room=Array.isArray(source)?undefined:source;
  const timeline=Array.isArray(source)?source:source.timeline;
  const seen=new Set<string>(), byId=new Map<string,Call>();
  const left=new Set<string>(), unavailable=new Set<string>();
  const events:ChatEvent[]=[];
  // A later redaction, edit or pending echo cannot resurrect an earlier version.
  for(let i=timeline.length-1;i>=0;i--){
    const m=timeline[i];
    if (seen.has(m.id) || !/^\$[^\s]{1,256}$/.test(m.id)) continue;
    seen.add(m.id);
    if (m.kind==='system' && m.sys?.type==='m.room.member' && m.sys.target &&
        (m.sys.membership==='leave' || m.sys.membership==='ban')) left.add(m.sys.target);
    if (m.kind!=='text' || m.msgtype!=='m.text' || m.pending || m.failed || m.edited || m.local || m.stamp || m.thread ||
        typeof m.body!=='string' || m.body.length>180 || !m.body.startsWith(prefix) ||
        !/^@[^\s:]+:[^\s]+$/.test(m.sender) || !Number.isSafeInteger(m.ts) || m.ts<=0 || m.ts>now+60_000) continue;
    if (left.has(m.sender) || room && room.members.get(m.sender)?.membership!=='join') unavailable.add(m.id);
    events.push(m);
  }
  for(const m of events.reverse()){
    if (!m.replyTo) {
      const call=m.html===undefined && request(m,guild);
      if (call) {
        call.openedAt=m.ts;
        if (unavailable.has(m.id)) call.unavailable=true;
        byId.set(m.id,call);
      }
      continue;
    }
    const call=byId.get(m.replyTo);
    if (!call || call.closed || m.ts>=call.until || m.guildWatch!==undefined) continue;
    if (m.html!==undefined && m.html!==m.body) continue;
    const action=answers.find(s=>m.body===prefix+s);
    if (!action) {
      if (call.need==='Escort design' && call.rig && m.sender!==call.sender) {
        const idea=suggestion(m.body);
        if (idea) call.idea={...idea,sender:m.sender};
      }
      const scan=call.need==='Scout orbit' && m.sender!==call.sender && observation(m);
      if (scan && (!call.scan || scan.at>=call.scan.at)) call.scan=scan;
      continue;
    }
    if (action.endsWith('Call closed')) {
      if (call.sender===m.sender) { call.closed=true; call.thanked=action.startsWith('Thanks'); }
    } else if (m.sender!==call.sender) {
      call.replies=call.replies.filter(r=>r.sender!==m.sender);
      call.replies.push({sender:m.sender,action,at:m.ts,unavailable:unavailable.has(m.id)});
    }
  }
  return [...byId.values()].reverse().sort((a,b)=>
    Number(openCall(b,now))-Number(openCall(a,now)) || a.until-b.until);
}

/** Only a current offer covers a call. A report is a lead, and a withdrawn
 * offer must put the world back on the watch even if someone else replied. */
export const volunteers=(c:Call)=>c.replies.filter(r=>r.action==='I can help' && !r.unavailable);
export function coverage(all:Call[],now:number,need?:Need,unfilled=false) {
  const groups=new Map<string,Call[]>();
  const live=all.filter(c=>openCall(c,now) && (!need || c.need===need))
    .map(c=>({c,covered:!!volunteers(c).length}))
    .sort((a,b)=>Number(a.covered)-Number(b.covered) || a.c.until-b.c.until);
  for(const {c,covered} of live) {
    if (covered && unfilled) break;
    const group=groups.get(c.world);
    if (group) group.push(c);
    else groups.set(c.world,[c]);
  }
  return [...groups.values()];
}

export function choices(call:Call,me:string,now:number):Answer[] {
  if (!openCall(call,now)) return [];
  if (call.sender===me) return call.scan || call.idea || call.replies.some(r=>r.action!=='Standing down')?
    ['Thanks, crew · Call closed','Call closed']:['Call closed'];
  const mine=call.replies.find(r=>r.sender===me);
  // Read older “Check my report” replies, but offer only real reports now.
  return mine?.action==='I can help' && !mine.unavailable?['Standing down']:['I can help'];
}

export function answer(call:Call,roomId:string,action:Answer|OrbitScan|EscortIdea,names:Labels={}):Outgoing {
  const note=typeof action==='string'?action:'typeId' in action?ideaLine(action):'Orbit scan · '+scanLine(action);
  return {msgtype:'m.text',body:prefix+note,replyTo:{eventId:call.id,roomId,sender:call.sender,
    displaySender:clean(names.sender,'Guild member'),body:typeof action!=='string'?prefix+call.need:namedBody(call.need,call.subject ?? subject(call.rig,names),call.until)}};
}

export interface Application {
  guildId:string; playerId:string; joinType:string; registrationStatus:string;
  proposer:string; substationId?:string;
}
interface Rank {objectId:string; guildId:string; permissions:string; rank:string}
type Policy=RawGuild & {joinInfusionMinimumBypassByRequest?:string};
interface Actor {address:string; playerId:string; guildId:string}
interface Grants {
  direct?:{permissionId:string; value:string};
  ranks?:Rank[];
}
const positive=(s?:string)=>typeof s==='string' && /^[1-9]\d{0,19}$/.test(s) && BigInt(s)<=18446744073709551615n;
const membership=(mask?:string)=>positive(mask) && !!(BigInt(mask!)&512n);

// v0.24 CanApproveMembershipRequest. Even an owner needs Membership on the
// signing address. A high rank alone confers no membership authority.
export function standing(actor:Actor,key:{address:string;playerId:string;permissions:string},
                         player:{id:string;guildId:string;guildRank:string},guild:Policy,grants:Grants={}) {
  if (!validId(actor.guildId,'0-') || !validId(actor.playerId,'1-') || !actor.address ||
      key.address!==actor.address || key.playerId!==actor.playerId || player.id!==actor.playerId ||
      guild.id!==actor.guildId || player.guildId!==actor.guildId) return;
  if (!membership(key.permissions)) return;
  const policy=guild.joinInfusionMinimumBypassByRequest;
  if (policy==='member') return 'Guild member';
  if (policy!=='permissioned') return;
  if (guild.owner===actor.playerId) return 'Guild owner';
  if (grants.direct?.permissionId===guild.id+'@'+player.id && membership(grants.direct.value)) return 'Named grant';
  if (positive(player.guildRank) && grants.ranks?.some(r=>r.guildId===actor.guildId && r.objectId===guild.id &&
      r.permissions==='512' && positive(r.rank) && BigInt(player.guildRank)<=BigInt(r.rank))) return 'Rank '+player.guildRank;
}

export const pendingRequest=(a:Application,guild:string)=>a?.guildId===guild && validId(a.playerId,'1-') &&
  a.joinType==='request' && a.registrationStatus==='proposed' && validId(a.proposer,'1-') &&
  (!a.substationId || validId(a.substationId,'4-'));

async function read<T>(path:string):Promise<T>{
  const r=await fetch(LCD_URL+'/structs/'+path,{cache:'no-store',signal:AbortSignal.timeout(12000)});
  if (!r.ok) throw Error('Guild unavailable');
  return r.json();
}

export async function membershipDesk(actor:Actor,applicant?:string) {
  const {guildId:g,playerId:id}=actor;
  if (!validId(g,'0-') || !validId(id,'1-') || applicant!==undefined && !validId(applicant,'1-')) throw Error('Invalid roster');
  const [guild,key,{Player},apps]=await Promise.all([
    lcd.guild(g) as Promise<Policy>,lcd.address(actor.address),lcd.player(id),
    applicant ? read<{GuildMembershipApplication:Application}>('guild_membership_application/'+g+'/'+applicant)
      .then(x=>[x.GuildMembershipApplication]) : lcd.list<Application>('guild_membership_application','GuildMembershipApplication')
  ]);
  if (guild.id!==g || Player.id!==id || Player.guildId!==g || !positive(guild.entryRank) ||
      guild.entrySubstationId && !validId(guild.entrySubstationId,'4-')) throw Error('Roster changed');
  let right=standing(actor,key,Player,guild);
  if (!right && guild.joinInfusionMinimumBypassByRequest==='permissioned' && membership(key.permissions)) {
    const [direct,ranked]=await Promise.all([
      read<{permissionRecord:Grants['direct']}>('permission/'+encodeURIComponent(g+'@'+id)),
      read<{guildRankPermissionRecords?:Rank[];guild_rank_permission_records?:Rank[]}>('guild_rank_permission/object/'+g+'/guild/'+g)
    ]);
    right=standing(actor,key,Player,guild,{direct:direct.permissionRecord,
      ranks:ranked.guildRankPermissionRecords || ranked.guild_rank_permission_records});
  }
  const requests=apps.filter(a=>pendingRequest(a,g) && (!applicant || a.playerId===applicant));
  return {requests,right,entry:guild.entrySubstationId || '',entryRank:guild.entryRank,rank:Player.guildRank,
    closed:guild.joinInfusionMinimumBypassByRequest==='closed'};
}

type Desk=Awaited<ReturnType<typeof membershipDesk>>;
export function membershipReview(actor:Actor,desk:Desk,a:Application,approve:boolean,facts:string,yard?:string) {
  if (!facts || !desk.right || !desk.requests.includes(a) || !pendingRequest(a,actor.guildId)) return;
  return {kind:'membership' as const,player:actor.playerId,address:actor.address,guild:actor.guildId,
    applicant:a.playerId,proposer:a.proposer,override:a.substationId || '',entry:desk.entry,
    entryRank:desk.entryRank,right:desk.right,rank:desk.rank,approve,facts,yard};
}
export type MembershipReview=NonNullable<ReturnType<typeof membershipReview>> & {watch?:string};

/** Run after the decision and again after any queue delay or reload. The
 * station comes from the request, falling back to the guild's entry point. */
export async function membershipStillReady(plan:MembershipReview,msg:Msg) {
  if (typeof plan.approve!=='boolean' || !plan.address || plan.address!==msg.value.creator ||
      msg.typeUrl!=='/structs.structs.MsgGuildMembershipRequest'+(plan.approve?'Approve':'Deny') ||
      msg.value.guildId!==plan.guild || msg.value.playerId!==plan.applicant || msg.value.substationId) return false;
  try {
    const desk=await membershipDesk({address:plan.address,playerId:plan.player,guildId:plan.guild},plan.applicant);
    const a=desk.requests[0];
    if (!a || !desk.right || desk.right!==plan.right || desk.rank!==plan.rank ||
        desk.entry!==plan.entry || desk.entryRank!==plan.entryRank || a.proposer!==plan.proposer ||
        (a.substationId || '')!==plan.override || !plan.facts) return false;
    const {admission,watchedRig}=await import('./helionAdmission');
    const current=await admission(a,desk.entry,plan.approve);
    return current.facts===plan.facts && current.risk?.id===plan.yard &&
      (plan.watch===undefined || !!await watchedRig(plan)?.unchanged());
  } catch { return false; }
}
