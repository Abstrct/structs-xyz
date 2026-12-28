/** Choices made on the live bridge. A preference only breaks ties below
 * emergencies. Previous observations, feed items and orders stay separate. */
import { inactiveStep, stepStillReady } from '../wallet/orderReview';
import { LCD_URL } from '../chain/lcd';
import { live } from '../chain/live';
import type { FeedItem } from '../chain/store';
import { confirmBox, toast } from '../core/dom';
import { txq, type TxJob } from '../wallet/queue';
import { wallet } from '../wallet/wallet';
import { act, formatDraw } from './actions';
import { empire, type PlayerState } from './empire';
import { ordersFor, rigRun } from './landfall';
import { stepMatches, type VoyageBeat } from './voyage';
import type { VoyageNetwork, VoyageSignal } from './voyageNetwork';

export const priorities = { auto:'Respond to changes', colony:'Run production', fleet:'Lead the fleet', guild:'Support the guild' };
export type Priority = keyof typeof priorities;
export function leadStory(beats: VoyageBeat[], net: VoyageNetwork, goal: Priority): VoyageBeat | VoyageSignal {
  const first = beats[0];
  if (first.priority >= 90 || ['landing','sync','orders'].includes(first.id)) return first;
  const hit=net.nearby.find(s=>s.urgent && (s.id.startsWith('shot:') || s.id.startsWith('theft:')));
  if (hit) return hit;
  if (goal === 'fleet') return beats.find(b=>b.id==='fleet') || first;
  if (goal === 'colony') return beats.find(b=>['rig','mine','departure'].includes(b.id)) || first;
  if (goal === 'guild' && net.crew.length) return net.crew[0];
  // A confirmed contact can take the foreground during a lull. Mere membership cannot.
  const contact=net.nearby.find(s=>s.urgent);
  if (first.priority < 68 && contact) return contact;
  return first;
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
      if (item.playerId!==p.playerId && !planets.includes(item.planetId) && !planets.includes(item.toPlanetId)) continue;
      const id=item.planetId || item.toPlanetId;
      rows.push({at:item.at,height:item.height,text:item.text,source:item.replay?'Recent history':'Network event',
        path:item.kind==='attack' && /^[a-f0-9]{64}$/i.test(item.hash || '') ? '/combat/'+item.hash :
          id && /^2-[1-9]\d*$/.test(id) ? '/planet/'+id : '/intel/activity'});
    }
    if (p.account>=0) for (const job of jobs) {
      if (job.playerId!==p.playerId || job.account!==p.account || job.signer && job.signer!==p.address) continue;
      rows.push({at:job.updatedAt,height:job.height || 0,source:job.unknown?'Order · unknown':'Order · '+job.status,
        text:job.label+(job.hash?' · '+job.hash.slice(0,10)+'…':''),path:'/ops/queue'});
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
export function readyStep(p:PlayerState, kind:Rig, id:string) {
  if (!controls(p) || !currentReading(p)) return;
  const orders=ordersFor(p,txq.jobs);
  if (orders.some(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgPlanetExplore')))) return;
  const run=rigRun(p,kind,orders,live.now());
  const s=run.rig, step=run.step;
  if (run.phase!=='ready' || !s?.type || s.id!==id || !step || step.kind!==(kind==='mine'?1:2) ||
      !stepMatches(p,id,s.typeId,step) || !p.day?.day || !step.attempt || !inactiveStep(step) || !p.planet ||
      p.planet.Planet.owner!==p.playerId || p.planet.Planet.id!==p.planetId ||
      Number(p.planet.Planet.locationListCount)>0 || p.planet.Planet.locationListStart) return;
  return { player:p.playerId, account:p.account, address:p.address, home:p.planetId, id:s.id, kind, day:p.day!.day,
    deadline:p.day!.deadline, attempt:step.attempt, progress:step.progress, required:step.required,
    charge:s.type.activateCharge, draw:s.type.passiveDraw };
}

export async function reviewStep(p:PlayerState, kind:Rig, id:string, active:()=>boolean) {
  const plan=readyStep(p,kind,id);
  if (!plan || !active() || !wallet.unlocked) return;
  const check=()=>{
    const current=empire.commander;
    if (!active() || document.hidden || !wallet.unlocked || !current || JSON.stringify(readyStep(current,kind,id))!==JSON.stringify(plan))
      throw new Error('Commander, machine or window changed. Review the step again.');
    return current;
  };
  try {
    const yes=await confirmBox('Start '+(kind==='mine'?'mining':'refining')+' step '+(plan.progress+1)+' of '+plan.required+'?',
      p.name+' ('+plan.player+') will activate '+id+' on '+plan.home+' for '+plan.charge+' charge and '+formatDraw(plan.draw)+
      '. This queues a live order. Approval expires in two minutes. Keep the game open for the proof. Only an accepted submission earns credit.',
      'Queue activation','player');
    if (!yes || !active()) return;
    check();
    const review={...plan,height:p.day!.height};
    if (!await stepStillReady(review)) throw new Error('Production changed. Review the new report before retrying.');
    const current=check();
    act.activate(current,current.structs.get(id)!,'you',review);
    toast('Activation queued. Follow the order in the log.','player');
  } catch (err) {
    if (active()) {
      toast((err as Error).message || 'Could not verify the machine. Try again.','warn');
      void empire.refresh(plan.player);
    }
  }
}
