/** A request authorizes a future move when a guild approves it. An invite
 * moves the pilot immediately. Always read the proposal, entry station and
 * usable share again at signing. Never carry a station override from UI. */
import { lcd, type Grid, type RawGuild, type RawSubstation } from '../chain/lcd';
import { depotRisk } from '../ui/economy/depotRisk';
import { stationRow } from '../ui/economy/data';
import type { Msg } from '../wallet/encode';
import { validId } from './depotId';
import { stationFlow } from './economy';
import { gridAmount, knownLoad, readPrimary } from './gridPower';
import type { Application } from './helionCrew';
import { displayName, pilotName } from './helionNames';
import { store } from '../chain/store';

export interface Company extends RawGuild { joinInfusionMinimumBypassByRequest?:string }
export const requestsOpen=(g:Company)=>['member','permissioned'].includes(g.joinInfusionMinimumBypassByRequest || '');
export type GuildChoice='request'|'withdraw'|'accept'|'decline';
export const verbs={request:'Request to join',withdraw:'Withdraw request',accept:'Accept invitation',decline:'Decline invitation'};
const messages={request:'Request',withdraw:'RequestRevoke',accept:'InviteApprove',decline:'InviteDeny'};
export interface GuildMove {
  kind:'guild-move'; player:string; address:string; from:string; guild:string; choice:GuildChoice; facts:string;
}
export function guildTitle(g:Company) {
  const leader=pilotName(g.owner,'');
  return displayName(store.guildNames.get(g.id)?.name,displayName(g.name,
    displayName(store.guildName(g.id),leader?leader+'’s guild':'Unnamed guild')));
}
export function guildApplication(rows:Application[],player:string,guild:string) {
  const match=rows.filter(r=>r.playerId===player && r.guildId===guild);
  if (match.length>1) throw Error('Conflicting invitations');
  const a=match[0];
  if (a && (a.registrationStatus!=='proposed' || !validId(a.proposer,'1-') ||
      !['invite','request'].includes(a.joinType) || a.substationId && !validId(a.substationId,'4-'))) throw Error('Incomplete invitation');
  return a;
}
export const guildApplications=()=>lcd.list<Application>('guild_membership_application','GuildMembershipApplication');

export async function power(id:string) {
  if (!id) return {name:'No station',share:0n,next:0n,signature:[]};
  if (!validId(id,'4-')) throw Error('Unknown station');
  const {Substation:s,gridAttributes:g}=await lcd.entity<{Substation:RawSubstation;gridAttributes:Grid}>('substation',id);
  const row=stationRow(s,g),flow=stationFlow(row,0n);
  if (s.id!==id || !flow || row.closing) throw Error('Power report incomplete');
  return {name:displayName(s.name,'Guild station'),share:flow.share,next:flow.next,
    signature:[id,s.owner,s.name,...[row.raw,row.load,row.connections,row.max,row.share].map(String)]};
}

// Both pilots compare the applicant's usable supply against the same
// station share. An unverifiable reactor must never turn a deficit green.
export async function applicantPower(owner:string,g?:Grid) {
  if (!gridAmount(g?.capacity) || !knownLoad(g)) throw Error('Missing power reading');
  const signature=[g.capacity,g.load,g.structsLoad],load=BigInt(g.load!)+BigInt(g.structsLoad!);
  const usable=await readPrimary(owner,BigInt(g.capacity));
  // Preserve existing reviews only when their original forecast holds.
  const reading=usable?.toString() ?? '?';
  if (reading!==signature[0]) signature.push(reading);
  return {signature,margin:(share:bigint)=>usable===undefined?undefined:usable+share-load};
}

export async function guildDecision(actor:Pick<GuildMove,'player'|'address'|'from'>,guild:string,choice:GuildChoice) {
  const {player,address,from}=actor;
  if (!validId(player,'1-') || !validId(guild,'0-') || guild===from || from && !validId(from,'0-') ||
      !address || !Object.hasOwn(messages,choice)) throw Error('Unknown crew');
  const [{Player:p,gridAttributes:grid},key,g,apps]=await Promise.all([lcd.player(player),lcd.address(address),
    lcd.guild(guild) as Promise<Company>,guildApplications()]);
  const a=guildApplication(apps,player,guild);
  if (p.id!==player || (p.guildId || '')!==from || g.id!==guild || !validId(g.owner,'1-') ||
      key.address!==address || key.playerId!==player || !/^\d+$/.test(key.permissions) || !(BigInt(key.permissions)&512n))
    throw Error('Membership authority changed');
  if (choice==='request' ? !!a || !requestsOpen(g) : a?.joinType!==(choice==='withdraw'?'request':'invite'))
    throw Error('Proposal changed');
  const signature:unknown[]=[g.owner,g.name,g.endpoint,p.guildRank,a?.proposer,a?.joinType,a?.substationId];
  let forecast,risk;
  if (choice==='accept' || choice==='request') {
    const target=a?.substationId || g.entrySubstationId || '',source=p.substationId || '';
    if (!/^\d+$/.test(g.entryRank)) throw Error('Missing entry rank');
    const [before,after,local]=await Promise.all([power(source),target===source?null:power(target),applicantPower(player,grid)]);
    forecast={station:(after || before).name,current:local.margin(before.share),next:local.margin(after?.next ?? before.share)};
    signature.push(g.entryRank,g.entrySubstationId,g.joinInfusionMinimumBypassByRequest,p.planetId,
      local.signature,before.signature,after?.signature);
    if (after) risk=await depotRisk(target,after.share,after.next);
    if (risk) signature.push(risk.stamp);
  }
  const review:GuildMove={kind:'guild-move',player,address,from,guild,choice,facts:JSON.stringify(signature)};
  return {review,g,forecast,risk};
}

export function guildMessage(r:GuildMove):Msg {
  return {typeUrl:'/structs.structs.MsgGuildMembership'+messages[r.choice],value:{guildId:r.guild,playerId:r.player}};
}
export async function guildMoveReady(r:GuildMove,msg:Msg) {
  if (!r.address || msg.value.creator!==r.address || !Object.hasOwn(messages,r.choice) ||
      msg.typeUrl!==guildMessage(r).typeUrl || msg.value.playerId!==r.player || msg.value.guildId!==r.guild ||
      msg.value.substationId) return false;
  try {return (await guildDecision(r,r.guild,r.choice)).review.facts===r.facts;}
  catch {return false;}
}
