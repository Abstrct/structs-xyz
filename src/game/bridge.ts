/** Choices made on the live bridge. A preference only breaks ties below
 * emergencies. Previous observations, feed items and orders stay separate. */
import { inactiveStep, sameBlockade, stepStillReady } from '../wallet/productionReview';
import { LCD_URL } from '../chain/lcd';
import { live } from '../chain/live';
import type { FeedItem } from '../chain/store';
import { toast } from '../core/dom';
import { orderLabel } from './orderLabel';
export { orderLabel } from './orderLabel';
import { cap } from '../core/util';
import { txq, type TxJob } from '../wallet/queue';
import { wallet } from '../wallet/wallet';
import { act } from './actions';
import { empire, type PlayerState } from './empire';
import { ordersFor, rigRun } from './landfall';
import { stepMatches, type VoyageBeat } from './voyage';
import type { VoyageNetwork, VoyageSignal } from './voyageNetwork';

export const priorities = { auto:'Respond to changes', colony:'Run production', fleet:'Lead the fleet', guild:'Support the guild',
  power:'Manage power',replicants:'Oversee replicants' };
export type Priority = keyof typeof priorities;
export function leadStory(beats: VoyageBeat[], net: VoyageNetwork, goal: Priority): VoyageBeat | VoyageSignal {
  const first = beats[0];
  if (first.priority >= 90 || ['landing','sync','orders'].includes(first.id)) return first;
  const hit=net.nearby.find(s=>s.urgent && (s.id.startsWith('shot:') || s.id.startsWith('theft:')));
  if (hit) return hit;
  const outcome=net.nearby.find(s=>s.settled);
  if (outcome) return outcome;
  if (goal === 'fleet') return beats.find(b=>b.id==='fleet') || first;
  if (goal === 'colony') return beats.find(b=>['rig','mine','departure'].includes(b.id)) || first;
  if (goal === 'guild' && net.crew.length) return net.crew[0];
  if (goal === 'power' || goal === 'replicants') return beats.find(b=>b.id===goal) || first;
  // A confirmed contact can take the foreground during a lull. Mere membership cannot.
  const contact=net.nearby.find(s=>s.urgent);
  if (first.priority < 68 && contact) return contact;
  return first;
}

export function orderStatus(j:TxJob) {
  if (j.unknown) return 'Outcome unknown · Check before retrying';
  if (j.status==='success' && (j.msgs?.[0]?.typeUrl.endsWith('.MsgStructBuildInitiate') ||
      j.review?.kind==='mine' || j.review?.kind==='refine')) return 'Started';
  if (j.status==='waiting') {
    const why=j.waitReason || '';
    if (j.source==='pow' && ['Checking progress','Orbit blocked','Restore power'].includes(why)) return why;
    if (/^charging \d+\/\d+$/.test(why)) return cap(why);
    if (/account not in/.test(why)) return 'Select the original commander';
    if (/wallet/.test(why)) return 'Unlock your commander';
    if (/previous action|behind another|signing/.test(why)) return 'Waiting for the previous order';
    if (why==='next block') return 'Sending shortly';
    if (/unreadable/.test(why)) return 'Paused · Check device storage';
    return 'Waiting';
  }
  if (j.status==='failed') {
    const why=j.error || '';
    if (j.code===-4) return 'Couldn’t save · Check device storage';
    if (/power/i.test(why)) return 'Failed · Check power';
    if (/charge/i.test(why)) return 'Failed · Let charge recover';
    if (/expired|situation changed/i.test(why)) return 'Order expired · Check the situation';
    if (/raider/i.test(why)) return 'Failed · Clear orbit first';
    return 'Failed · Check the latest report';
  }
  return {queued:'Queued',signing:'Sending',pending:'Sent',success:'Complete',cancelled:'Cancelled'}[j.status];
}

type Entry = { at:number; height:number; text:string; source:string; path?:string };
export class BridgeLog {
  private key:string;
  priority: Priority = 'auto';
  private notes: Entry[] = [];
  constructor(id:string) {
    this.key = 'structs.bridge.v1:'+LCD_URL+':'+id;
    try {
      const { priority, notes } = JSON.parse(localStorage.getItem(this.key) || '{}');
      if (Object.hasOwn(priorities,priority)) this.priority = priority;
      if (Array.isArray(notes)) this.notes = notes.filter(n=>n && Number.isSafeInteger(n.at) && Number.isSafeInteger(n.height)
        && typeof n.text==='string').slice(0,32).map(({at,height,text})=>({at,height,text,source:'Observation'}));
    } catch { /* Memory only. */ }
  }
  note(p:PlayerState, changes:string[]) {
    if (!changes.length) return;
    this.notes.unshift({at:Date.now(),height:p.readHeight,text:changes.join(' · '),source:'Observation'});
    this.notes.length=Math.min(32,this.notes.length);
    this.save(this.priority);
  }
  save(priority:Priority) {
    this.priority=priority;
    try { localStorage.setItem(this.key,JSON.stringify({priority,notes:this.notes})); } catch { /* Memory only. */ }
  }
  entries(p:PlayerState, feed:FeedItem[], jobs:TxJob[]) {
    const planets = [p.planetId,p.fleet?.locationId].filter(Boolean);
    const rows:Entry[]=[...this.notes];
    for (const item of feed) {
      // Public theft headlines guess a planet from today's roster. The
      // log already shows the two pilots' own encounter with no such link.
      if (item.kind==='theft') continue;
      if (item.playerId!==p.playerId && !planets.includes(item.planetId) && !planets.includes(item.toPlanetId)) continue;
      const id=item.planetId || item.toPlanetId;
      rows.push({at:item.at,height:item.height,text:item.text,source:item.replay?'Recent history':'Live report',
        path:item.kind==='attack' && /^[a-f0-9]{64}$/i.test(item.hash || '') ? '/combat/'+item.hash :
          id && /^2-[1-9]\d*$/.test(id) ? '/planet/'+id : '/intel/activity'});
    }
    if (p.account>=0) for (const job of jobs) {
      if (job.playerId!==p.playerId || job.account!==p.account || job.signer && job.signer!==p.address) continue;
      rows.push({at:job.updatedAt,height:job.height || 0,source:'Order · '+orderStatus(job),
        text:orderLabel(p,job),path:'/ops/queue'});
    }
    return rows.sort((a,b)=>b.at-a.at).slice(0,64);
  }
}

export function controls(p:PlayerState) {
  const a=wallet.active;
  return p.account>=0 && a?.index===p.account && a.playerId===p.playerId && a.address===p.address && empire.commander===p;
}
export function currentReading(p:PlayerState) {
  return live.state==='live' && live.lastBlockAt>0 && Date.now()-live.lastBlockAt<45_000 &&
    p.readHeight>0 && Date.now()-p.readAt<60_000 && p.readAt<=Date.now()+1000;
}
type Rig = 'mine'|'refine';
export function readyStep(p:PlayerState, kind:Rig, id:string,visitor?:string) {
  if (!controls(p) || !currentReading(p) || p.retainedSteps?.has(id)) return;
  const orders=ordersFor(p,txq.jobs);
  if (orders.some(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgPlanetExplore')))) return;
  const run=rigRun(p,kind,orders,live.now());
  const s=run.rig, step=run.step;
  if (run.phase!=='ready' || !s?.type || s.id!==id || !step || step.kind!==(kind==='mine'?1:2) ||
      !stepMatches(p,id,s.typeId,step) || !p.day?.day || !step.attempt || !inactiveStep(step,!!visitor) || !p.planet ||
      p.planet.Planet.owner!==p.playerId || p.planet.Planet.id!==p.planetId) return;
  const world=p.planet.Planet;
  if (visitor ? !sameBlockade(world,visitor,p.fleetId) : Number(world.locationListCount)>0 || world.locationListStart) return;
  return { player:p.playerId, account:p.account, address:p.address, home:p.planetId, id:s.id, kind, day:p.day!.day,
    ...visitor?{visitor}:{},
    deadline:p.day!.deadline, attempt:step.attempt, progress:step.progress, required:step.required,
    charge:s.type.activateCharge, draw:s.type.passiveDraw };
}

export async function reviewStep(p:PlayerState, kind:Rig, id:string, active:()=>boolean,visitor?:string) {
  const plan=readyStep(p,kind,id,visitor);
  if (!plan || !active() || document.hidden || !wallet.unlocked) return;
  try {
    const review={...plan,height:p.day!.height};
    const ready=await stepStillReady(review);
    const current=empire.commander;
    if (!active() || document.hidden || !wallet.unlocked) return;
    if (!ready || !current || JSON.stringify(readyStep(current,kind,id,visitor))!==JSON.stringify(plan)) {
      toast('Production changed. Check the machine before trying again.','warn');
      void empire.refresh(plan.player);
      return;
    }
    return act.activate(current,current.structs.get(id)!,'you',review);
  } catch {
    if (active()) {
      toast('Couldn’t start the machine. Check Orders and try again.','warn');
      void empire.refresh(plan.player);
    }
  }
}
