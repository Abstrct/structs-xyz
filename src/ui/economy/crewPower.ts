/** A guild call carries a world and (sometimes) today's rig. It never
 * specifies a station, a feed, a price or the pilot to sign for. */
import { lcd, type Grid, type RawAllocation, type RawSubstation } from '../../chain/lcd';
import { live } from '../../chain/live';
import { typeOf } from '../../data/catalogue';
import { validId } from '../../game/depotId';
import { feedNeeded, stationFlow } from '../../game/economy';
import { gridAmount, readPrimary } from '../../game/gridPower';
import { displayName } from '../../game/helionNames';
import type { Call } from '../../game/helionCrew';
import { crewLine, readCrewStep } from '../../game/helionCrewReport';
import { stationRow, type AllocRow, type RawAgreement, type RawProviderFull } from './data';
import { recheckRoutes, reviewCall, routeHeld } from './deliveryReview';

export interface Rescue {
  call:Call; owner:string; guild:string; playerId:string; address:string; account:number; home:string;
}
// A commander inspecting a managed colony already has a shift to follow.
// This path has no chat message and never creates an incoming-feed receipt.
export type HelperSupply=Omit<Rescue,'call'> & {
  operator:string; pilot:string; auto:boolean;
  shift:{world:string;rig:string;day:string;until:number;attempt:string;station:string};
};
export type PowerRequest=Rescue | HelperSupply;

const units=(n?:string)=>gridAmount(n) && n!=='18446744073709551615';
const number=(n?:string)=>{
  if (!units(n)) throw Error('Missing power reading');
  return BigInt(n!);
};

async function station(id:string) {
  if (!validId(id,'4-')) throw Error('No station');
  const {Substation,gridAttributes:g}=await lcd.entity<{Substation:RawSubstation;gridAttributes:Grid}>('substation',id);
  const row=stationRow(Substation,g);
  if (row.id!==id || row.closing || !row.owner || !stationFlow(row,0n) ||
      ![g.capacity,g.load,g.connectionCount,g.connectionCapacity,g.connectionCapacityMaximum].every(units))
    throw Error('Station changed');
  return row;
}

export async function demand(r:PowerRequest) {
  const {owner,guild}=r,c='call' in r?r.call:r.shift;
  if ('call' in r && (r.call.need!=='Power needed' || r.call.closed || !r.call.sender.startsWith('@'+owner+':')) || c.until<=Date.now() ||
      !validId(owner,'1-') || !validId(guild,'0-') || !validId(c.world,'2-')) throw Error('Invalid request');
  const ownerRead=lcd.player(owner);
  const [{Player:p,gridAttributes:g},{Planet:w},rig]=await Promise.all([
    ownerRead,lcd.planet(c.world),c.rig ? readCrewStep(c,owner,guild,()=>live.now(),ownerRead) : undefined
  ]);
  if (p.id!==owner || p.planetId!==c.world || p.guildId!==guild || w.id!==c.world || w.owner!==owner ||
      !['active','0'].includes(w.status) || !!c.rig!==!!rig) throw Error('Home changed');
  const s=rig?.step;
  if ('shift' in r && (p.substationId!==r.shift.station || s?.attempt!==r.shift.attempt || rig?.deadline!==c.until))
    throw Error('Shift changed');
  // A production report can outlive the machine. The same planet read
  // must still contain this particular rig and agree about the blockade.
  if (s && (!s.attempt || typeof s.hasOre!=='boolean' ||
      ![w.land,w.water].some(pads=>Array.isArray(pads) && pads.includes(c.rig!)) ||
      s.underRaid!==!!(w.locationListStart || Number(w.locationListCount)>0))) throw Error('Rig changed');
  const [target,local]=await Promise.all([station(p.substationId),readPrimary(owner,number(g?.capacity))]);
  if (!target.connections || local===undefined) throw Error('Supply unavailable');
  const load=number(g?.load)+number(g?.structsLoad);
  const extra=s && !s.online && !s.solvedToday ? BigInt(typeOf(s.kind+13)!.passiveDraw) : 0n;
  const margin=local+target.share-load-extra;
  if (rig) rig.text=crewLine(rig.step,margin>=0n);
  const needed=feedNeeded(target,-margin);
  const facts=JSON.stringify([p.id,p.name,p.planetId,w.name,p.guildId,p.substationId,g?.capacity,g?.load,g?.structsLoad,
    String(local),target.name,target.owner,[target.raw,target.load,target.share,target.connections,target.max].map(String),
    rig?.deadline,s?.attempt,s?.kind,s?.progress,s?.required,s?.solvedToday,s?.online,
    s?.activationBlocker,s?.submissionBlocker,s?.underRaid,s?.hasOre,s?.job?.startHeight,s?.job?.step,s?.nextStep,w.locationListStart,w.locationListCount]);
  return {target,local,load,extra,margin,needed,rig,facts,name:displayName(p.name,'Your guildmate')};
}

export async function readFeed(controller:string,id:string) {
  const {Allocation:f,gridAttributes}=await lcd.entity<{Allocation:RawAllocation & {creator:string};gridAttributes:Grid}>('allocation',id);
  if (f.id!==id || f.controller!==controller || ![1,3,4,5].some(n=>validId(f.sourceObjectId,n+'-'))) throw Error('Feed changed');
  return {...f,power:number(gridAttributes.power)};
}

// Routing an existing rental purchases nothing. Check that its service
// still belongs to this pilot and the supplier hasn't begun to close.
async function rental(f:AllocRow,a:RawAgreement|undefined,height:number) {
  if (!a || a.allocationId!==f.id || a.owner!==f.controller || a.capacity!==String(f.power) ||
      !validId(a.id,'11-') || !validId(a.providerId,'10-') || !validId(f.sourceObjectId,'4-') ||
      number(a.startBlock)>BigInt(height) || number(a.endBlock)<=BigInt(height+1)) return;
  const [{Provider:p,gridAttributes},source]=await Promise.all([
    lcd.entity<{Provider:RawProviderFull;gridAttributes:Grid}>('provider',a.providerId),station(f.sourceObjectId)
  ]);
  if (p.id!==a.providerId || p.substationId!==source.id || p.closing || p.reserveSetAside ||
      number(gridAttributes.load)<f.power || source.load<f.power || !p.rate?.denom || !units(p.rate.amount)) return;
  const facts=JSON.stringify([a.id,a.startBlock,a.endBlock,p.id,p.owner,p.rate.amount,p.rate.denom,p.rateCapacity,source.owner,source.name]);
  return {facts,end:Number(a.endBlock),name:displayName(source.name,'Rental')};
}

async function helper(r:PowerRequest) {
  const [{Player:p},key,tip]=await Promise.all([lcd.player(r.playerId),lcd.address(r.address),lcd.latestHeight()]);
  if (p.id!==r.playerId || p.guildId!==r.guild || (p.substationId || '')!==r.home || 'shift' in r && p.name!==r.pilot ||
      key.address!==r.address || key.playerId!==p.id || !/^\d+$/.test(key.permissions) ||
      !Number.isSafeInteger(tip.height) || tip.height<=0 || !(Math.abs(Date.parse(tip.time)-live.now())<45000))
    throw Error('Pilot changed');
  return {canRoute:!!(BigInt(key.permissions)&2048n),height:tip.height};
}

export type NeedReport=Awaited<ReturnType<typeof demand>>;
// A delivery and its effect must describe the same station, shift, load
// and number of pilots, even when the feed lookup takes several blocks.
export async function verifyDelivery(r:PowerRequest,n:NeedReport,feeds:AllocRow[],active?:()=>boolean) {
  if (!feeds.length) return;
  if (feeds.reduce((v,f)=>v+f.power,0n)>n.target.raw || n.facts!==(await demand(r)).facts) throw Error('Power changed');
  // A replacement feed of equal power leaves every station reading intact.
  // Recheck just the feeds being credited, after the station read.
  for (let i=0;i<feeds.length;i+=5) {
    if (active && !active()) throw Error('Call changed');
    await Promise.all(feeds.slice(i,i+5).map(async f=>{
      const now=await readFeed(f.controller,f.id);
      if (now.destinationId!==n.target.id || now.sourceObjectId!==f.sourceObjectId ||
          now.type!==f.type || now.power!==f.power) throw Error('Feed changed');
    }));
  }
}

export const lacksOre=(s:NonNullable<NeedReport['rig']>['step'])=>
  !s.hasOre || s.activationBlocker==='no_ore' || s.submissionBlocker==='no_ore';
export function improvement(n:NeedReport,f:AllocRow) {
  if (!f.power || f.destinationId!=='' || f.sourceObjectId===n.target.id ||
     !['static','dynamic','providerAgreement'].includes(f.type) || n.margin>=0n ||
     n.rig && (n.rig.step.solvedToday || lacksOre(n.rig.step))) return;
  const flow=stationFlow(n.target,f.power);
  if (flow && flow.change>0n) return {share:flow.share,margin:n.margin+flow.change};
}

async function options(r:PowerRequest,n:NeedReport) {
  const [pilot,list]=await Promise.all([helper(r),lcd.list<RawAllocation>('allocation','Allocation')]);
  const ids=[...new Set(list.filter(a=>a.controller===r.playerId && validId(a.id,'6-') &&
    (!a.destinationId || a.destinationId===n.target.id)).map(f=>f.id))];
  const feeds:AllocRow[]=[];
  for (let i=0;i<ids.length;i+=5)
    feeds.push(...await Promise.all(ids.slice(i,i+5).map(id=>readFeed(r.playerId,id))));
  await recheckRoutes(r,feeds);
  const connected=feeds.filter(f=>f.destinationId===n.target.id && f.sourceObjectId!==n.target.id && f.power>0n);
  const idle=feeds.filter(f=>pilot.canRoute && improvement(n,f) && !routeHeld(r,f));
  const rentals=idle.some(f=>f.type==='providerAgreement')?await lcd.list<RawAgreement>('agreement','Agreement'):[];
  const choices=[];
  for (const f of idle) {
    const forecast=improvement(n,f)!;
    const paid=f.type==='providerAgreement';
    const lease=paid ? await rental(f,rentals.find(a=>a.allocationId===f.id),pilot.height) : undefined;
    if (!paid || lease) choices.push({f,forecast,lease,agreement:rentals.find(a=>a.allocationId===f.id)?.id});
  }
  return {connected,choices,canRoute:pilot.canRoute,height:pilot.height};
}

export async function supplyCheck(r:PowerRequest,active?:()=>boolean) {
  if (r.owner===r.playerId) throw Error('Check incoming power instead');
  const at=Date.now();
  const n=await demand(r);
  const routes=await options(r,n).catch(()=>null);
  if (routes) await verifyDelivery(r,n,routes.connected,active);
  return {n,routes,at};
}
export type SupplyCheck=Awaited<ReturnType<typeof supplyCheck>>;
type Choice=NonNullable<SupplyCheck['routes']>['choices'][number];

export async function chooseFeed(r:PowerRequest,check:SupplyCheck,choice:Choice,active:()=>boolean) {
  const {n,routes,at}=check;
  const chat='call' in r;
  const fresh=()=>active() && !(chat && r.call.closed) && at<=Date.now() && Date.now()<Math.min(chat?r.call.until:r.shift.until,at+45000) &&
    (!n.rig || live.now()<n.rig.deadline);
  if (r.playerId===r.owner || !routes?.choices.includes(choice) || !fresh()) throw Error('Call changed');
  const {f,lease,agreement}=choice;
  return reviewCall(r,r.home,f,n.target,async()=>{
    if (!fresh()) return false;
    const [next,pilot,now,terms]=await Promise.all([
      demand(r),helper(r),readFeed(r.playerId,f.id),agreement && lcd.entity<{Agreement:RawAgreement}>('agreement',agreement)
    ]);
    if (!pilot.canRoute || pilot.height<routes.height || n.facts!==next.facts || now.type!==f.type ||
        now.sourceObjectId!==f.sourceObjectId || now.power!==f.power || !improvement(next,now)) return false;
    if (lease && (!terms || (await rental(now,terms.Agreement,pilot.height))?.facts!==lease.facts)) return false;
    return fresh();
  },chat?r.address:r.operator);
}
