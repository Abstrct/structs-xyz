/** The live game reads the commander and order book. A choice is a place to
 * review an action. No choice advances the clock or changes the read model. */
import { lcd, LCD_URL, type ProductionView, type WorkView } from '../chain/lcd';
import { validId } from './depotId';
import { blocksToDuration } from '../core/util';
import { AMBITS } from '../data/catalogue';
import type { TxJob } from '../wallet/queue';
import { raidReport, type PlayerState } from './empire';
import { displayName, pilotName, worldName, machineName } from './helionNames';
import { formatDecimal } from './economy';
import type { Lens } from './helion';
import { ordersFor, rigRun, type Run } from './landfall';

export interface VoyageChoice { label: string; hint: string; path: string }
export interface VoyageBeat {
  id: string;
  lens: Lens;
  priority: number;
  chapter: string;
  title: string;
  line: string;
  facts: [string, string][];
  choices: VoyageChoice[];
  structId?: string;
  supportId?: string;
}
const positive = (n:number) => Number.isSafeInteger(n) && n > 0;
const count = (n:number) => Number.isSafeInteger(n) && n >= 0;
const worldId = /^2-[1-9]\d*$/;
const machineId = /^5-[1-9]\d*$/;
const reading = (s?:string) => s && /^\d+$/.test(s) && count(Number(s)) ? Number(s) : undefined;
const grams = (n:bigint) => formatDecimal(n,6)+' g';
const watts = (n:bigint) => formatDecimal(n,3)+' W';
const choice = (path:string,label:string,hint:string): VoyageChoice => ({path,label,hint});
const connection = choice('/refresh','Scan again','Get the latest colony report');
const queue = choice('/ops/queue','Track orders','See what’s underway');
const work = choice('/ops/proofs','Check progress','See what’s ready to finish');

// Earliest opportunity to finish, never a promise of success.
export function workDelay(opens:string | undefined,height:number) {
  const left=Number(opens)-height;
  return positive(left) && positive(height)?'~'+blocksToDuration(left):'';
}

// A shield change can move the opening without restarting the breach.
// Keep any work already done, but hide the clock until the reads agree.
function breachHeight(r:WorkView,shield?:string) {
  const h=reading(r.height), opens=reading(r.firstLegalHeight);
  if (h && opens && h>=Number(r.startHeight) && opens>=Number(r.startHeight) &&
      (shield==null || r.displayedShield===shield) && r.status===(h<opens?'waiting':'eligible')) return h;
}

export function raidClock(p:PlayerState,height:number,shield?:string) {
  const r=raidReport(p);
  if (!r) return;
  if (r.status==='queued') return {status:r.status};
  const seen=breachHeight(r,p.target?.planetAttributes?.planetaryShield);
  if (!seen || shield!=null && shield!==r.displayedShield) return;
  const blocked=p.gridPending?'Checking station power.':!p.online?'Restore power to finish the raid.':'';
  const wait=blocked?'':workDelay(r.firstLegalHeight,Math.max(height,p.readHeight,seen));
  const line=blocked || (r.status==='eligible'?'Hold until the ore is secure · Check Orders':
    wait?'Earliest breach in '+wait:'Holding position · Check Orders');
  return {status:r.status,start:r.startHeight,blocked,wait,line};
}

// Observe only the first visitor to a vulnerable home. This public time
// belongs to the defender's display, never to the pilot's own raid job.
// A promotion can inherit the same start, a shield change a new minimum.
export class HomeBreach {
  private watch?:{key:string;read:AbortController;opens?:string;height:number;until:number;expires?:number};
  clear() {this.watch?.read.abort();this.watch=undefined;}
  time(p:PlayerState|undefined,height:number,draw:()=>void) {
    const a=p?.planet?.planetAttributes, start=a?.blockStartRaid;
    const home=p && start && reading(start) && voyagePosition(p);
    const front=home && home.planet.locationListStart;
    if (!p || p.account<0 || !home || !validId(front,'9-') || front===p.fleetId ||
        home.planet.locationListCount==='0' || !['active','0'].includes(home.planet.status) ||
        home.cover==='Guarded' || home.cover==='Unknown') {
      if (this.watch) this.clear();
      return '';
    }
    const key=[p.playerId,p.planetId,p.fleetId,front,start,a?.blockRaiderArrived,a?.planetaryShield].join('/');
    const now=Date.now();
    if (this.watch?.key!==key || this.watch.until<=now) {
      // Start the next scan before expiry. The warning stays in place
      // during a slow refresh only for the same visitor and shield.
      const prior=this.watch?.key===key?this.watch:undefined;
      this.clear();
      const {planetId,readHeight}=p;
      const watch:NonNullable<typeof this.watch>=this.watch={height:0,...prior,key,read:new AbortController(),until:now+8000};
      void lcd.raidWork(front,watch.read.signal).then(r=>{
        if (this.watch!==watch) return;
        const h=breachHeight(r,a?.planetaryShield);
        if (r.category!=='raid' || r.objectId!==front || r.planetId!==planetId ||
            r.startHeight!==start || !h || h<Math.max(readHeight,watch.height)) {
          if (watch.opens) {watch.opens=undefined;draw();}
          return;
        }
        watch.opens=r.firstLegalHeight;watch.height=h;
        watch.expires=Date.now()+20000;
        watch.until=watch.expires-3000;
        draw();
      }).catch(()=>{});
    }
    const {opens,height:seen}=this.watch;
    if (!opens || now>=(this.watch.expires || 0)) return '';
    const left=workDelay(opens,Math.max(height,p.readHeight,seen));
    return left?'Earliest breach in '+left:'Breach possible now';
  }
}

/** An unread planet is not an empty vein. A missing ship record is not a
 * destroyed ship. A commander without power can still have fleet cover. */
export function voyagePosition(p:PlayerState) {
  const planet = p.planet?.Planet, fleet = p.fleet;
  if (!positive(p.readHeight) || !positive(p.readAt) || !/^1-[1-9]\d*$/.test(p.playerId) ||
      !planet || planet.owner !== p.playerId || planet.id !== p.planetId || !worldId.test(planet.id) ||
      !fleet || fleet.owner !== p.playerId || fleet.id !== p.fleetId || !/^9-[1-9]\d*$/.test(fleet.id) ||
      (fleet.locationType && fleet.locationType!=='planet') || !worldId.test(fleet.locationId) ||
      fleet.status !== (fleet.locationId === planet.id ? 'onStation' : 'away')) return;
  const away = fleet.status === 'away';
  const cmd = p.structs.get(fleet.commandStruct);
  const ship = cmd && cmd.id === fleet.commandStruct && cmd.locationId === fleet.id && cmd.typeId === 1 ? cmd : undefined;
  const visitors = Math.max(reading(planet.locationListCount) || 0,planet.locationListStart ? 1 : 0);
  const cover = away ? 'Away' : !fleet.commandStruct ? 'Absent' : !ship ? 'Unknown' : ship.destroyed ? 'Lost'
    : !ship.built ? 'Building' : !positive(ship.health) ? 'Unknown' : ship.online ? 'Guarded' : 'Offline';
  const buried = reading(p.planet?.gridAttributes?.ore);
  return {planet,fleet,away,ship,visitors,cover,buried};
}

export function stepMatches(p:PlayerState, id:string|undefined, typeId:number, step?:ProductionView) {
  return !!step && (typeId===14 || typeId===15) && step.kind===typeId-13 && id===step.structId && !p.retainedSteps?.has(id) && step.playerId===p.playerId &&
    step.planetId===p.planetId && !!p.day && (!step.job || step.job.day===p.day.day) &&
    !['destroyed','building','unbound','invalid_location'].includes(step.activationBlocker) &&
    positive(step.required) && count(step.progress) && step.progress<step.required;
}

export function deadline(ms:number) {
  if (ms>0 && ms<60_000) return Math.ceil(ms/1000)+' sec';
  const minutes = Math.ceil(ms/60_000);
  if (minutes < 1) return 'Due now';
  return minutes < 60 ? minutes+' min' : Math.floor(minutes/60)+'h'+(minutes%60?' '+minutes%60+'m':'');
}

/** Stable ids let an open scene survive a block. A passive change never
 * hides a blockade, power failure or exposed fleet. */
export interface VoyageChange {
  cleared:boolean; returned:boolean; gainedOre:boolean; gainedAlpha:boolean; restored:boolean;
}
export function voyage(p:PlayerState, jobs:TxJob[], nowMs:number, changes:string[] = [], turn?:VoyageChange, arrivedFrom?:string,
    height=p.readHeight,breach=''): VoyageBeat[] {
  const mine = p.account >= 0;
  const pending = mine ? ordersFor(p,jobs) : [];
  const moving = pending.some(job=>job.msgs.some(m=>/\.(MsgFleetMove|MsgPlanetExplore)$/.test(m.typeUrl)));
  const board = '/command/'+p.playerId;
  const deck = (id?:string) => choice(board+(id && machineId.test(id) ? '/'+id : ''),mine?'Open deck':'Inspect deck',
    mine ? 'Review machines and orders' : 'View this commander’s machines');
  const scenes:VoyageBeat[] = [];
  function add(id:string,lens:Lens,priority:number,chapter:string,title:string,line:string,
      facts:VoyageBeat['facts'],choices:VoyageChoice[],structId?:string,supportId?:string) {
    scenes.push({id,lens,priority,chapter,title,line,facts,
      choices:choices.filter((c,i)=>choices.findIndex(x=>x.path===c.path)===i), ...(structId ? {structId} : {}),...(supportId ? {supportId} : {})});
  }
  const point = voyagePosition(p);
  if (!point) {
    const commander=displayName(p.name,pilotName(p.playerId,'Commander'));
    const browse=choice('/pilots','Watch a pilot','Find a settled world');
    if (!p.planetId && positive(p.readHeight) && positive(p.readAt)) {
      add('landing','chart',70,'First landing',moving?'Claim in progress':'A place to land',
        moving?'Your fleet is searching for a homeworld.'
          : mine?'Claim a world to give your fleet a home and your miners their first vein.':commander+' hasn’t settled a world yet.',
        [['Commander',commander],['Vault',grams(p.alpha)]],
        mine ? [moving ? queue : choice('/command','Claim home','Settle your first planet'),connection] : [browse,connection]);
    } else {
      add('sync','home',40,'Colony signal','Waiting for the colony',
        'The planet and fleet reports do not line up yet. Check the connection before acting.',
        [['Commander',commander]],[connection,browse]);
    }
    return scenes;
  }

  const {planet,fleet,away,ship,visitors,cover,buried} = point;
  const units = [...p.structs.values()].filter(s=>!s.destroyed);
  const trade = mine ? choice('/economy/power','Review power','Compare supply and demand') :
    choice('/grid','View grid','Trace power connections');
  const sortie = mine ? moving ? queue : choice('/command/raid',away?'Review return':'Plan a sortie',
    away?'Returning gives up this visit':'Check the fleet before departure') : deck(ship?.id);
  const ground = (kind:'mine'|'refine',rig?:string) => mine ?
    choice('/command/'+kind,kind==='mine'?'Visit extractor':'Visit refinery','Review the site and today’s step') : deck(rig);
  const load = p.load+p.structsLoad, supply = p.capacity+p.connectionCapacity;
  const reset = Number(p.day?.deadline)*1000-nowMs;
  const command = ship?.id;
  const rigs = [rigRun(p,'refine',pending,nowMs),rigRun(p,'mine',pending,nowMs)];
  const known = (run:Run) => reset>0 && run.rig?.built && stepMatches(p,run.rig.id,run.typeId,run.step);
  const visitor = visitors>0 || rigs.some(r=>known(r) && (r.step!.underRaid || r.phase==='held'));
  const map = mine && !visitor ? choice('/command/home','Inspect home','See the pads and machines') :
    choice('/planet/'+planet.id,'Inspect home','See the planet and its visitors');
  const unread = AMBITS.some(a=>planet[a]?.some(id=>id && !p.structs.has(id)));
  const guarded = cover==='Guarded', exposed = !guarded && cover!=='Unknown';
  const flagship = ship?.type?.defaultCosmeticName || 'The flagship';
  const silent = guarded && !p.gridPending && !p.online;
  const hold = p.ore===0 ? 'The hold is empty.' : silent ? p.ore+' ore behind the flagship.' : guarded ? flagship+' guards '+p.ore+' ore.'
    : exposed ? p.ore+' ore without fleet cover.' : 'Fleet cover is unconfirmed.';
  const cargo:[string,string] = ['Stored',p.ore+' ore'];
  const defence:[string,string] = ['Home',silent?'Holding orbit':cover];
  const hull:[string,string] = ['Flagship',ship?.built && !ship.destroyed && count(ship.health) ?
    ship.health+' HP' : !ship && fleet.commandStruct ? 'Unknown' : ship?.destroyed ? 'Lost' : ship ? 'Building' : 'Absent'];
  if (pending.length) {
    add('orders','home',moving?88:53,'Orders',moving?'Plotting course':'Orders in progress',
      moving?'Waiting for the fleet to report its position.':'Follow your crew’s progress in Orders.',
      [['In progress',String(pending.length)],cargo],[queue,map]);
  }
  if (p.gridPending) {
    add('power','home',p.online?53:99,'Grid','Checking station power',
      'Wait for a fresh reading before changing the load. '+hold,[['Draw',watts(load)],defence],[trade,deck()]);
  } else if (!p.online) {
    const short = load>supply ? 'Supply is short by '+watts(load-supply)+'. ' : 'Check the station share. ';
    const underFire=visitor && silent;
    add('power','home',99,'Grid',underFire?flagship+' can’t fire back':'The grid is overloaded',
      short+(underFire ? mine?'Cut demand or ask the crew for power. ':'The fleet needs power to fight. '
        : 'Restore power or cut demand before issuing combat orders. ')+hold,
      [['Supply',watts(supply)],['Draw',watts(load)],defence],[trade,underFire?map:deck()],undefined,rigs.find(r=>r.phase==='power')?.rig?.id);
  }
  if (visitor) {
    const run = rigs.filter(r=>known(r) && ['held','ready','running','power'].includes(r.phase))
      .sort((a,b)=>(a.required-a.progress)-(b.required-b.progress))[0];
    const machine = run?.rig?.type?.defaultCosmeticName || (run?.kind==='mine' ? 'Extractor' : 'Refinery');
    // An interrupted, still-online machine already contributes to the load.
    const need=run?.phase==='power'?load+(run.rig?.online?0n:BigInt(run.rig?.type?.passiveDraw || 0))-supply:0n;
    const delay = run ? run.progress+'/'+run.required+' steps. '+(need>0n?watts(need)+' short. ':'')+'Clear orbit to finish. '+deadline(reset)+' to reset.'
      : 'Clear orbit to finish a shift or trade at the depot.';
    const actions = [map];
    if (away) actions.push(sortie);
    else if (!p.online) actions.push(trade);
    else actions.push(deck(command));
    if (run) actions.push(need>0n && mine?trade:ground(run.kind,run.rig?.id));
    // Even an empty hold needs a visitor check before a rebuild (92).
    add('orbit','orbit',exposed && p.ore ? 100 : run ? 96 : 93,'Home orbit',
      run ? machine+' on hold' : visitors<2?'Fleet over '+worldName(planet.id,p):visitors+' fleets in orbit',
      hold+' '+(breach?breach+'. ':'')+(run || !breach?delay:''),[cargo,defence,hull],actions,undefined,run?.rig?.id);
  }
  if (away) {
    const at = fleet.locationId;
    const raid = raidClock(p,height);
    const active = raid?.status==='eligible' || raid?.status==='waiting';
    const line = raid?.blocked ? raid.blocked
      : raid?.status==='eligible' ? 'The raid can finish now. Hold orbit until your fleet secures the haul.'
      : raid?.status==='waiting' ? 'The raid clock is running. Hold orbit.'
      : raid?.status==='queued' ? 'Another fleet is ahead. Returning gives up this place in the queue.'
      : 'Check the defending flagship and the visitor queue before committing to a fight.';
    const actions = [choice('/planet/'+at,'Follow the fleet','Inspect '+worldName(at,p)+' and its defenders')];
    if (mine && active) actions.push(work);
    actions.push(sortie);
    add('fleet','battle',active?88:77,'Away fleet',(raid?.status==='queued'?'Waiting at ':'Orbiting ')+worldName(at,p),
      line+' '+hold,[hull,cargo,raid?.wait ? ['Min. hold',raid.wait] :
        ['Raid',raid?.blocked?(p.gridPending?'Power check':'No power'):raid?.status==='eligible'?'Open':
          raid?.status==='queued'?'In line':raid?.status==='waiting'?'Holding':'Unconfirmed']],actions,command);
  } else if (!guarded) {
    const unknown = cover==='Unknown';
    const line = unknown ? 'No current hull report. Check the flagship before trusting the hold or planning a flight.'
      : cover==='Offline' ? 'The flagship is off. Review its power draw before restarting it. '+hold
      : cover==='Building' ? 'The flagship is still under construction. '+hold
      : 'No flagship is guarding the hold. Check the surviving escorts before you rebuild. '+hold;
    add('fleet','fleet',unknown?75:92,'Fleet',unknown?'Check the flagship':'Home without cover',
      line,[hull,defence,cargo],[deck(command),map],command);
  } else {
    const escorts = ship?.defenders?.length || 0;
    const guns = units.filter(s=>s.locationId===p.planetId && s.typeId===19 && s.built && s.online);
    add('fleet','fleet',visitor?74:26,'Fleet','On station',
      hold+(p.ore?' Sailing leaves that ore exposed.':' A sortie would leave the next ore exposed.')+
        (escorts?' Review the guards before sailing.':' No guards are assigned to the flagship.'),
      [hull,['Assigned',String(escorts)],['Cannons',String(guns.length)]],
      [deck(command),...(mine ? [sortie] : []),map],command);
  }
  const depleted = buried===0 || buried===undefined && (planet.status==='complete' ||
    rigs.some(r=>r.kind==='mine' && known(r) && r.phase==='empty'));
  if (mine && arrivedFrom && !depleted && !unread && !away && guarded &&
      !pending.length && rigs.every(r=>r.phase==='missing')) {
    const first=ground(p.ore?'refine':'mine'), other=ground(p.ore?'mine':'refine');
    add('arrival','home',79,'Landfall',p.ore?'Refine the cargo first?':'First cut on a new world',
      'You left '+displayName(arrivedFrom,'your old colony')+' behind. '+(p.ore?
        'You have ore to refine now. An extractor can wait.':'The hold is empty. Build an extractor to get ore for your refinery.'),
      [cargo,defence,['Buried',buried===undefined?'Unknown':buried+' ore']],[first,other,map]);
  }
  if (depleted) {
    const left = units.filter(s=>s.locationId===planet.id).length;
    const last=rigs.find(r=>r.kind==='refine' && known(r) && r.progress>0 && !r.step?.solvedToday);
    const line = away ? 'The fleet must return before departure. Review the cost of leaving the target.'
      : !p.online ? 'Restore power to explore. Leaving this planet will end every build and production run here.'
      : 'Your fleet, stored ore and Alpha travel. Departure ends every build here.'+
        (last?' '+(last.rig?.type?.defaultCosmeticName || 'Refinery')+' at '+last.progress+'/'+last.required+' · '+deadline(reset)+' to reset.':'');
    const stay=last?.rig && mine
      ? choice('/command/refine','Stay with '+machineName(last.rig.id,p,'the refinery'),
        last.progress+'/'+last.required+' complete · Check the next step')
      : p.ore ? ground('refine') : deck(command);
    add('departure','departure',away ? 62 : 81,'Last vein',p.ore?'Refine here or leave?':'The vein is empty',line,
      [cargo,['Vault',grams(p.alpha)],['Left behind',unread?'Checking sites':left+(left===1?' machine':' machines')]],
      [away ? sortie : !p.online ? trade : stay,map]);
  }
  for (const run of rigs) {
    const mining = run.kind==='mine';
    const id = mining?'mine':'rig', name = mining?'Extractor':'Refinery', output = mining?'ore':'Alpha';
    const machine = run.rig?.id, station = ground(run.kind,machine);
    const final = run.required === run.progress+1;
    const meter:[string,string] = mining ? ['Buried',buried===undefined?'Unknown':buried+' ore'] : cargo;
    const facts:[string,string][] = [meter];
    if (known(run)) facts.push(['Steps',run.progress+'/'+run.required],['Reset',deadline(reset)]);
    const offer = (priority:number,title:string,line:string,...actions:VoyageChoice[]) =>
      add(id,id,priority,name,title,line,facts,actions,machine);
    if (run.phase==='ordered') offer(37,name+' order sent','Check the order before committing the machine again.',queue,station);
    else if (run.phase==='building') offer(44,name+' under construction',
      'The building must finish before its first daily step.',station,mine?work:map);
    else if (run.phase==='missing' && unread) offer(23,'Checking the sites',
      'Waiting for a report from an occupied site. Check the colony before planning a build.',map,connection);
    else if (run.phase==='missing') {
      if (depleted && mining) continue;
      const reason = away ? 'Bring the fleet home before building.' : !guarded || !p.online ?
        'Check the flagship and grid before building.' : 'Review free sites and power before building.';
      offer(away || !guarded || !p.online || !mining && !p.ore ? 28 : mining ? 66 : 73,
        mining?'The first cut':'A place to refine',
        (mining?'An extractor lifts one ore':'A refinery turns one ore into a gram of Alpha')+' in '+run.required+' daily steps. '+reason,
        station,away?sortie:map);
    } else if (!known(run) || run.phase==='sync' || (mining && run.phase==='empty' && !depleted)) offer(23,'Reading the next step',
      'Waiting for the current production window. Check the rig before acting.',station,connection);
    else if (run.phase==='done') {
      const drill = mine && machine && machineId.test(machine)
        ? choice('/mastery/'+(mining?'mine-blaster':'machine-chemical-romance')+'/'+machine,'Play the drill','Practice on this machine')
        : map;
      offer(24,'Today’s step is in',run.progress?'Restart in the next window to keep this run alive.':
        'Today’s credit is in. A fresh run can begin after reset.',station,drill);
    }
    else if (run.phase==='empty') {
      if (!mining) offer(31,'The refinery needs ore',
        depleted?'Nothing left to mine here. Review a sortie or a new home.':'Mine the next ore here or bring it back with the fleet.',
        depleted ? sortie : ground('mine'),map);
    } else if (run.phase==='power') {
      const draw = run.rig?.type?.passiveDraw;
      if (draw && p.online && load+BigInt(draw)>supply) {
        const need = load+BigInt(draw)-supply;
        offer(72,'Make room on the grid','Free '+watts(need)+' or add supply to run the '+name.toLowerCase()+
          '. Its full draw is '+watts(BigInt(draw))+'.',trade,station);
      } else offer(59,'Check the '+name.toLowerCase(),run.detail,station,trade);
    }
    else if (run.phase==='blocked') offer(59,'Step on hold',run.detail+'. Check the rig before retrying.',station,map);
    else {
      const blocked = visitor || run.phase==='held';
      const active = run.phase==='running' || run.phase==='held';
      const words = active ? 'This step is active.' : 'Ready for step '+(run.progress+1)+' of '+run.required+'.';
      const stakes = blocked ? 'Work can continue. Clear orbit to finish.' : final ?
        (mining?'Finish before reset to lift one ore into the hold.':'Finish before reset to turn one ore into 1 g of Alpha in the vault.')
        : run.progress ? 'Missing the deadline resets this run.' : 'Get the first credit before reset.';
      offer(final?84:active?50:68,final?'One step from '+output:active?name+' working':name+' ready',
        words+' '+stakes,station,blocked?map:mine && active?work:deck(machine));
    }
  }
  const building = units.find(s=>s.locationId===fleet.id && !s.built && s.materialized && s.id!==command);
  if (building) add('yard','yard',51,'Shipyard','A hull in the yard',
    'Construction is underway. Give the crew time to finish before you sail.',
    [['Ship',machineName(building.id,p,'Ship')],['Layer',building.ambit]],[deck(building.id),mine?work:map],building.id);
  if (changes.length && !scenes.some(s=>s.id==='arrival')) {
    // The consequence uses the latest state. A stale refinery report must not
    // announce that submission is safe just because a fleet has left.
    const resume=rigs.filter(r=>known(r) && ['ready','running'].includes(r.phase) && !r.step!.underRaid &&
      r.step!.submissionBlocker!=='under_raid').sort((a,b)=>Number(b.progress+1===b.required)-Number(a.progress+1===a.required))[0];
    const summary=changes.slice(0,3).join(' · ');
    const facts:VoyageBeat['facts']=[cargo,['Vault',grams(p.alpha)],defence];
    if (turn?.cleared && !visitor && p.online && resume) {
      const machine=resume.kind==='mine'?'Extractor':'Refinery';
      const active=resume.phase==='running';
      const site=ground(resume.kind,resume.rig!.id);
      add('arrival','home',86,'Home orbit','Orbit clear',
        machine+' at '+resume.progress+'/'+resume.required+'. '+(active?
          'The visitor is gone. Finish this step before reset.':
          'The visitor is gone. Review the next step before reset.'),
        [['Reset',deadline(reset)],cargo,defence],
        active && mine?[work,site,map]:[site,map],resume.rig!.id);
    } else if (turn?.returned && guarded)
      add('arrival','fleet',76,'Fleet','Back on station',flagship+' is home. '+hold+' Check the hulls before choosing another destination.',
        [hull,cargo,defence],[deck(command),map],command);
    else if (turn?.gainedOre && p.ore && !visitor)
      add('arrival','home',72,'Cargo','More ore in the hold',hold+' Refining moves value out of the raidable hold. Check the refinery’s next step.',
        facts,[ground('refine',rigs[0].rig?.id),map]);
    else if (turn?.gainedAlpha)
      add('arrival','home',71,'Vault','Alpha balance up',summary+'. Check the record before planning another run.',
        facts,[mine?queue:deck(),map]);
    else add('arrival','home',58,'Colony log',turn?.restored && p.online?'Grid back online':'Since the last reading',
      summary,facts,[map,mine?queue:deck()]);
  }
  return scenes.sort((a,b)=>b.priority-a.priority);
}

interface Snapshot {
  planet: string;
  name?: string;
  arrivedFrom?: string;
  fleet: string;
  location: string;
  visitors: number;
  front: string;
  power?: boolean;
  ore: number;
  alpha: string;
  buried?: number;
  command?: string;
  hull?: number;
  cover: string;
  mineId?: string;
  mine?: number;
  refineId?: string;
  refine?: number;
  building: string[];
}
interface Saved { height:number; at:number; data:Snapshot }
const latest = new Map<string,Saved>();
const logKey=(p:PlayerState)=>'xyz.voyage.v1:'+LCD_URL+':'+p.playerId;

// A landing decision can outlive its first report or a browser reload.
// End it on the first occupied site, even if that building is later lost.
export function landingSource(p:PlayerState) {
  const d=latest.get(logKey(p))?.data;
  return d && d.planet===p.planetId && typeof d.arrivedFrom==='string' ? d.arrivedFrom.slice(0,38) : undefined;
}

function prior(key:string) {
  const cached = latest.get(key);
  if (cached) return cached;
  try {
    const saved:Saved = JSON.parse(localStorage.getItem(key) || 'null');
    const d = saved?.data;
    if (d && positive(saved.height) && positive(saved.at) && worldId.test(d.planet) && worldId.test(d.location) &&
      /^9-[1-9]\d*$/.test(d.fleet) && count(d.visitors) && count(d.ore) && (d.power===undefined || typeof d.power==='boolean') &&
      typeof d.alpha==='string' && /^\d{1,78}$/.test(d.alpha) && Array.isArray(d.building)) return saved;
  } catch { /* first visit or storage unavailable */ }
}

/** Only observations, never receipts. Call when the player can see this report.
 * Compare values, not just block numbers. GRASS can patch a read in place and
 * many successive blocks have no material change. */
export function observeVoyage(p:PlayerState, changed?:(turn:VoyageChange)=>void):string[] {
  if (globalThis.document?.hidden) return [];
  const point = voyagePosition(p);
  if (!point || !count(p.ore) || typeof p.alpha !== 'bigint' || p.alpha<0n) return [];
  const {planet,fleet,visitors,buried,ship} = point;
  const key = logKey(p);
  const previous = prior(key);
  if (previous && (previous.height>p.readHeight || previous.at>p.readAt)) return [];
  const old = previous?.data;
  const data:Snapshot = {planet:planet.id,name:planet.name?.trim().slice(0,38),fleet:fleet.id,location:fleet.locationId,visitors,front:planet.locationListStart || '',
    power:p.gridPending?old?.power:p.online,ore:p.ore,alpha:String(p.alpha),buried,command:ship?.id,hull:ship?.health,cover:point.cover,building:[]};
  for (const s of p.structs.values()) {
    if (s.destroyed || (s.locationId!==planet.id && s.locationId!==fleet.id)) continue;
    if (s.materialized && !s.built) data.building.push(s.id);
    const step = p.steps.get(s.id);
    if (s.locationId===planet.id && s.built && step && stepMatches(p,s.id,s.typeId,step)) {
      if (step.kind===1) { data.mineId=s.id; data.mine=step.progress; }
      if (step.kind===2) { data.refineId=s.id; data.refine=step.progress; }
    }
  }
  data.building.sort();
  if (old && !AMBITS.some(a=>planet[a]?.some(Boolean)) &&
      ![...p.structs.values()].some(s=>!s.destroyed && s.locationId===planet.id)) {
    const origin=old.planet===planet.id ? old.arrivedFrom : displayName(old.name,'your old colony');
    if (typeof origin==='string') data.arrivedFrom=origin.slice(0,38);
  }
  const next = {height:p.readHeight,at:p.readAt,data};
  latest.set(key,next);
  if (old && JSON.stringify(data)===JSON.stringify(old)) return [];
  try { localStorage.setItem(key,JSON.stringify(next)); } catch { /* continue in memory */ }
  if (!old) return [];
  const lines:string[] = [];
  const same = old.planet===data.planet;
  const delta = (label:string,a?:number,b?:number) => {
    if (a!=null && b!=null && count(a) && count(b) && a!==b) lines.push(label+' '+a+' → '+b);
  };
  if (!same) lines.push('Settled '+displayName(data.name,'a new world')+' · '+data.ore+' ore in the hold');
  if (old.fleet===data.fleet && old.location!==data.location && (same || data.location!==data.planet))
    lines.push(data.location===data.planet ? 'Fleet back home' : 'Fleet in orbit over '+worldName(data.location,p));
  if (same) {
    if (old.visitors===0 && data.visitors>0) lines.push(data.visitors===1?'A fleet entered orbit':data.visitors+' fleets entered orbit');
    else if (old.visitors>0 && data.visitors===0 && reading(planet.locationListCount)===0) lines.push('Orbit clear');
    else delta('Visitors',old.visitors,data.visitors);
    if (old.front && data.front && old.front!==data.front) lines.push('New fleet at the front');
  }
  if (data.command && data.command===old.command) delta('Flagship HP',old.hull,data.hull);
  if (same && old.fleet===data.fleet && old.location===data.location && data.cover!==old.cover &&
      old.cover && ![old.cover,data.cover].includes('Unknown')) lines.push('Home cover · '+data.cover);
  if (old.power!=null && old.power!==data.power) lines.push(data.power?'Grid back online':'Grid offline');
  delta('Stored ore',old.ore,data.ore);
  const alpha = p.alpha-BigInt(old.alpha);
  if (alpha) lines.push('Alpha '+(alpha>0n?'+':'')+grams(alpha));
  if (same) {
    delta('Buried ore',old.buried,data.buried);
    if (data.mineId===old.mineId) delta('Mining steps',old.mine,data.mine);
    if (data.refineId===old.refineId) delta('Refining steps',old.refine,data.refine);
    for (const id of old.building.slice(0,64)) {
      const unit = p.structs.get(id);
      if (unit?.built && !unit.destroyed && machineId.test(id)) lines.push(machineName(id,p,'Construction')+' complete');
    }
  }
  if (lines.length) changed?.({
    cleared:same && old.visitors>0 && data.visitors===0 && reading(planet.locationListCount)===0,
    returned:same && old.fleet===data.fleet && old.location!==data.location && data.location===data.planet,
    gainedOre:data.ore>old.ore, gainedAlpha:alpha>0n, restored:old.power===false && !!data.power,
  });
  return lines;
}
