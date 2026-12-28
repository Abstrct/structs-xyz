/** Calls live in the joined guild lobby. Chat event identity binds replies.
 * The author's words can establish a request, never a fleet order or payout. */
import type { Msg as ChatEvent } from '../chat/model';
import type { Outgoing } from '../chat/format';
import type { Msg } from '../wallet/encode';
import { lcd, LCD_URL, type RawGuild } from '../chain/lcd';
import { validId } from './depotId';

export const needs=['Scout orbit','Power needed','Escort design'] as const;
export type Need = typeof needs[number];
export const answers=['I can help','Standing down','Check my report','Call closed','Thanks, crew · Call closed'] as const;
export type Answer = typeof answers[number];
type Reply = {sender:string; action:Answer; at:number};
export interface Call {
  id:string; sender:string; body:string; need:Need; world:string; rig?:string;
  until:number; day?:string; closed:boolean; thanked:boolean; replies:Reply[];
}

const prefix='Guild Watch · ';
const hour=3_600_000;
const utc=(at:number)=>new Date(at).toISOString().slice(0,19).replace('T',' ')+' UTC';

export function ask(guild:string, need:Need, world:string, rig:string|undefined, now:number, deadline?:number,day?:string) {
  const until=Math.floor(Math.min(now+hour,deadline??Infinity)/1000)*1000;
  if (!validId(guild,'0-') || !validId(world,'2-') || rig!==undefined && !validId(rig,'5-') ||
      !!rig!==!!day || day && !positive(day) || !needs.includes(need) || !Number.isSafeInteger(until) ||
      until<=now || until>8.64e15) return;
  const body=prefix+need+' · '+guild+' · '+world+(rig?' · '+rig+' · day '+day:'')+' · until '+utc(until);
  return {body,until};
}

function request(m:ChatEvent,guild:string):Call|undefined {
  const [,need,gid,world,rig,day,time]=/^Guild Watch · ([A-Za-z ]+) · (0-\d+) · (2-\d+)(?: · (5-\d+) · day (\d+))? · until (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC)$/.exec(m.body) || [];
  if (!time || gid!==guild || !needs.includes(need as Need)) return;
  const until=Date.parse(time.slice(0,19).replace(' ','T')+'Z');
  // Allow a little skew between the client clock and the lobby clock.
  if (until<=m.ts || until>m.ts+hour+60_000 || ask(guild,need as Need,world,rig,until-hour,until,day)?.body!==m.body) return;
  return {id:m.id,sender:m.sender,body:m.body,need:need as Need,world,rig,day,until,closed:false,thanked:false,replies:[]};
}

export function calls(timeline:ChatEvent[],guild:string,now:number) {
  const seen=new Set<string>(), byId=new Map<string,Call>();
  const events:ChatEvent[]=[];
  // A later redaction, edit or pending echo cannot resurrect an earlier version.
  for(let i=timeline.length-1;i>=0;i--){
    const m=timeline[i];
    if (seen.has(m.id) || !/^\$[^\s]{1,256}$/.test(m.id)) continue;
    seen.add(m.id);
    if (m.kind!=='text' || m.msgtype!=='m.text' || m.pending || m.failed || m.edited || m.local || m.stamp || m.thread ||
        typeof m.body!=='string' || m.body.length>180 || !m.body.startsWith(prefix) ||
        !/^@[^\s:]+:[^\s]+$/.test(m.sender) || !Number.isSafeInteger(m.ts) || m.ts<=0 || m.ts>now+60_000) continue;
    events.push(m);
  }
  for(const m of events.reverse()){
    if (!m.replyTo) {
      const call=m.html===undefined && request(m,guild);
      if (call) byId.set(m.id,call);
      continue;
    }
    const call=byId.get(m.replyTo);
    if (!call || call.closed || m.ts>=call.until) continue;
    const action=answers.find(s=>m.body===prefix+s);
    if (!action || m.html!==undefined && m.html!==m.body) continue;
    if (action.endsWith('Call closed')) {
      if (call.sender===m.sender) { call.closed=true; call.thanked=action.startsWith('Thanks'); }
    } else if (m.sender!==call.sender) {
      call.replies=call.replies.filter(r=>r.sender!==m.sender);
      call.replies.push({sender:m.sender,action,at:m.ts});
    }
  }
  return [...byId.values()].reverse().sort((a,b)=>
    Number(a.closed || a.until<=now)-Number(b.closed || b.until<=now) || a.until-b.until);
}

export function choices(call:Call,me:string,now:number):Answer[] {
  if (call.closed || now>=call.until) return [];
  if (call.sender===me) return call.replies.some(r=>r.action!=='Standing down')?
    ['Thanks, crew · Call closed','Call closed']:['Call closed'];
  const mine=call.replies.find(r=>r.sender===me);
  return !mine || mine.action==='Standing down'?['I can help','Check my report']:
    mine.action==='I can help'?['Check my report','Standing down']:['Standing down'];
}

export function answer(call:Call,roomId:string,action:Answer):Outgoing {
  return {msgtype:'m.text',body:prefix+action,replyTo:{eventId:call.id,roomId,sender:call.sender,body:call.body}};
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
  return {requests,right,entry:guild.entrySubstationId,entryRank:guild.entryRank,rank:Player.guildRank};
}

type Desk=Awaited<ReturnType<typeof membershipDesk>>;
export function membershipReview(actor:Actor,desk:Desk,a:Application,approve:boolean) {
  if (!desk.right || !desk.requests.includes(a) || !pendingRequest(a,actor.guildId)) return;
  return {kind:'membership' as const,player:actor.playerId,address:actor.address,guild:actor.guildId,
    applicant:a.playerId,proposer:a.proposer,override:a.substationId || '',entry:desk.entry,
    entryRank:desk.entryRank,right:desk.right,rank:desk.rank,approve};
}
export type MembershipReview=NonNullable<ReturnType<typeof membershipReview>>;

/** Run after the decision and again after any queue delay or reload. The
 * station comes from the request, falling back to the guild's entry point. */
export async function membershipStillReady(plan:MembershipReview,msg:Msg) {
  if (typeof plan.approve!=='boolean' || !plan.address || plan.address!==msg.value.creator ||
      msg.typeUrl!=='/structs.structs.MsgGuildMembershipRequest'+(plan.approve?'Approve':'Deny') ||
      msg.value.guildId!==plan.guild || msg.value.playerId!==plan.applicant || msg.value.substationId) return false;
  const desk=await membershipDesk({address:plan.address,playerId:plan.player,guildId:plan.guild},plan.applicant);
  const a=desk.requests[0];
  return !!a && !!desk.right && desk.right===plan.right && desk.rank===plan.rank &&
    desk.entry===plan.entry && desk.entryRank===plan.entryRank && a.proposer===plan.proposer &&
    (a.substationId || '')===plan.override;
}
