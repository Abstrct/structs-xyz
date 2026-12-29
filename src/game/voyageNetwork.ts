/** The people in a voyage are linked by fleet positions, receipts or a
 * forwarded campaign. The rendered galaxy cannot establish proximity.
 * A player's current guild is neither historical membership nor intent. */
import { live, type LiveTx } from '../chain/live';
import type { RawShot } from '../chain/combat';
import { store } from '../chain/store';
import type { RawFleet, RawPlanet } from '../chain/lcd';
import { wallet } from '../wallet/wallet';
import { validId } from './depotId';
import type { PlayerState } from './empire';
import type { PulseEvent } from './watch/pulse';
import { sourceWindow } from './watch/visits';
import { displayName, machineName, worldName, reportText } from './helionNames';
import { typeOf } from '../data/catalogue';
import type { Signal } from '../ui/war/signals';

export interface VoyageSignal {
  id: string;
  playerId?: string;
  /** A visitor can move independently of the guildmate hosting it. */
  fleetId?: string;
  name: string;
  pfp?: string;
  title: string;
  line: string;
  source: string;
  /** Milliseconds, or 0 for unclocked roster positions and backfilled news. */
  at: number;
  height?: number;
  path: string;
  label: string;
  planetId?: string;
  urgent: boolean;
  settled?: boolean;
  marker?: string;
  /** Receipt relative to this pilot. The permanent account names both
   * pilots, even when the live bridge can address the commander as you. */
  cargo?:{amount:string;loss:boolean};
}
export function cargoLine({name,line,cargo}:VoyageSignal) {
  if (!cargo) return line;
  const {amount,loss}=cargo;
  if (amount==='0') return (loss?name:'You')+' left without ore.';
  return loss ? name+' took '+amount+' ore from you.' : 'You took '+amount+' ore from '+name+'.';
}
export interface VoyageNetwork {
  guild: string;
  memberCount: number;
  crew: VoyageSignal[];
  rigCalls?: {id:string; world:string; rig:string; day:string; until:number; status:string}[];
  nearby: VoyageSignal[];
}

function clean(text: unknown, max = 36) {
  if (typeof text !== 'string') return '';
  const s = text.replace(/[<>\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/gu,' ').replace(/\s+/g,' ').trim();
  return s.length <= max ? s : s.slice(0,max-1).trimEnd() + '…';
}
function person(playerId: string) {
  const row = store.players.get(playerId);
  return { playerId, name: displayName(clean(row?.name),'Unknown pilot'), pfp: row?.pfpClientRenderAttributes };
}
const world = (id?: string) => validId(id,'2-') ? id : undefined;
const actor = (id?: string) => validId(id,'1-') ? id : undefined;
const guild = (p: PlayerState) => validId(p.guildId,'0-') ? p.guildId : '';
const route = (planetId: string) => '/planet/' + planetId;
const atPlanet = (f: RawFleet) => f.status === 'away' && f.locationType === 'planet' && !!world(f.locationId);
export function ownerMatches(f: Pick<RawFleet,'owner'|'id'>) {
  const pilot = store.players.get(f.owner);
  return actor(f.owner) && validId(f.id,'9-') && (!pilot || pilot.id === f.owner && (!pilot.fleetId || pilot.fleetId === f.id));
}
function myWatch(p: PlayerState) {
  const account = wallet.active;
  return p.account >= 0 && account?.index === p.account && !!p.address &&
    account.address === p.address && account.playerId === p.playerId;
}

// A queue and a roster can update several frames apart. Stop at the first
// mismatch. Never give a stale fleet a name by guessing from its number.
function queue(w: RawPlanet, p: PlayerState, visit: (fleet: RawFleet, first: boolean) => void, limit = 8) {
  let next = w.locationListStart, previous = '';
  const visited = new Set<string>();
  while (validId(next,'9-') && !visited.has(next) && visited.size < limit) {
    const f = next === p.fleetId ? p.fleet : store.fleets.get(next);
    if (!f || f.id !== next || (next === p.fleetId) !== (f.owner === p.playerId) ||
        !atPlanet(f) || f.locationId !== w.id || !ownerMatches(f) ||
        f.owner === w.owner || (f.locationListForward || '') !== previous) break;
    visited.add(next);
    if (f.owner !== p.playerId) visit(f, !previous);
    previous = next;
    next = f.locationListBackward;
  }
}

export function firstVisitor(p: PlayerState): RawFleet | undefined {
  const home = p.planet?.Planet;
  if (!home || home.id !== world(p.planetId) || home.owner !== p.playerId) return;
  let first: RawFleet | undefined;
  queue(home,p,f=>{ first = f; },1);
  return first;
}

function report(e: PulseEvent, guildName: string, p:PlayerState): VoyageSignal {
  const who = e.playerId ? person(e.playerId) : {name:guildName};
  // Some paths point to a *current* home or fleet. Only pulse.context
  // vouches for the location of a past action.
  const planetId = world(e.context);
  const path = e.path || (e.playerId ? '/player/' + e.playerId : '/watch');
  const replay = path.startsWith('/combat/');
  const depot = path.startsWith('/economy/depot/');
  const label = replay ? 'Watch attack' : depot ? 'Inspect depot' :
    path.startsWith('/planet/') ? 'Inspect planet' : e.playerId ? 'View pilot' : 'Open guild';
  const subject = planetId || depot ? e.subject : e.subject?.replace(/(?:^| · )2-\d+$/, '');
  const message = replay ? 'Watch the firing order and the counters.' :
    depot ? 'Check the depot for remaining stock.' :
    planetId && e.title === 'Raid update' ? 'Check which fleets still hold orbit.' :
    planetId && e.title === 'Planet discovered' ? 'Survey the new world and its building slots.' :
    e.title === 'Ore mined' ? 'Check the stockpile and its guards.' :
    e.title === 'Fleet moved' ? 'Check where the fleet is stationed now.' :
    e.title === 'Construction started' ? 'Look for the new build in the current layout.' :
    planetId ? 'Check the planet for changes since this report.' :
    'Check the latest positions before making a plan.';
  return { ...who, id:'crew:'+e.id, title:e.title, planetId, urgent:false,
    line:[subject && reportText(subject,p), message].filter(Boolean).join(' · '), at:e.at, path, label,
    source:'Guild Watch' };
}

function dispatch(s: Signal): VoyageSignal {
  // War Table authors choose their own names. Keep requests separate from
  // public pilot records, including when the callsign matches a pilot.
  return { id:'call:'+s.id, name:clean(s.author), title:clean(s.title,64),
    line:clean([s.campaign,s.detail].join(' · '),144), urgent:false, at:s.at,
    source:s.kind === 'incoming' ? 'Guild lobby · Unverified' : 'War Table · Saved',
    path:s.path + (s.kind === 'impact' ? '#impact' : ''), label:s.kind === 'incoming' ? 'Review copy' : 'Read thread' };
}

// Unlike a feed headline, a shot or theft receipt identifies both sides.
// Keep only the relationship to the observed player, for this visit.
export function encounters(p: PlayerState, tx: LiveTx) {
  const rows: VoyageSignal[] = [];
  if (!Number.isSafeInteger(tx.height) || tx.height <= 0 || !/^[\da-f]{64}$/i.test(tx.hash)) return rows;
  const hash=tx.hash.toUpperCase(),height=tx.height;
  const source = 'Encounter', at = tx.time;
  let index = 0;
  for (const {type,data} of tx.events) {
    if (type === 'EventAttack') {
      const event = index++;
      const a = data?.eventAttackDetail ?? data;
      const attacker = actor(a?.attackerPlayerId);
      if (!attacker || !Array.isArray(a.eventAttackShotDetail)) continue;
      const incoming = attacker !== p.playerId;
      // Only the final projectile has the result of an Attack Run.
      const shot = (a.eventAttackShotDetail as RawShot[]).find((s,i,shots) => actor(s?.targetPlayerId) &&
        s.targetPlayerId !== attacker && (!incoming || s.targetPlayerId === p.playerId) &&
        !(s.targetStructId && shots[i+1]?.targetStructId===s.targetStructId && shots[i+1]?.targetPlayerId===s.targetPlayerId));
      if (!shot) continue;
      const target = typeOf(shot.targetStructTypeId)?.defaultCosmeticName || machineName(shot.targetStructId,p,'the target');
      const outcome = shot.targetDestroyed === true ? ' destroyed '+target :
        shot.blocked===true && shot.blockerDestroyed===true && validId(shot.blockedByStructId,'5-') ?
          ' destroyed '+(typeOf(shot.blockedByStructTypeId)?.defaultCosmeticName || machineName(shot.blockedByStructId,p,'the guard'))+' guarding '+target :
        shot.blocked === true ? ' fired on '+target+'. A guard blocked the shot' :
        shot.evaded === true || shot.evadedByPlanetaryDefenses === true ? ' fired on '+target+'. The shot missed' :
        ' fired on '+target;
      rows.push({...person(incoming ? attacker : shot.targetPlayerId), id:'shot:'+hash+':'+event, height,at,source,
        title:incoming ? 'Incoming fire' : 'Strike recorded', urgent:incoming,
        line:person(attacker).name+outcome+'.',
        path:'/combat/'+hash+'/event/'+event, label:'Replay exchange'});
    } else if (type === 'EventOreTheft') {
      const t = data?.eventOreTheftDetail ?? data;
      const thief = actor(t?.thiefPlayerId), victim = actor(t?.victimPlayerId);
      if (!thief || !victim || thief === victim || (thief !== p.playerId && victim !== p.playerId)) continue;
      const loss = victim === p.playerId;
      if (typeof t.amount!=='string' && !Number.isSafeInteger(t.amount)) continue;
      const amount = String(t.amount);
      if (!/^(0|[1-9]\d{0,19})$/.test(amount) || BigInt(amount)>18446744073709551615n) continue;
      const contact=person(loss?thief:victim);
      const self=displayName(clean(p.name),'') || person(p.playerId).name;
      const empty=amount==='0', who=loss?contact.name:self;
      rows.push({...contact, id:'theft:'+hash+':'+rows.length, height,at,source,
        title:empty?'Raid ended':loss?'Ore stolen':'Ore seized', urgent:loss && !empty,cargo:{amount,loss},
        line:empty?who+' left without ore.':who+' took '+amount+' ore from '+(loss?self:contact.name)+'.',
        path:!loss && !empty?'/command/refine':'/command/'+p.playerId, label:!loss && !empty?'Refine ore':'Review fleet'});
    }
  }
  return rows;
}

export function voyageNetwork(p: PlayerState, pulse: PulseEvent[] = [], calls: Signal[] = [], now = Date.now()): VoyageNetwork {
  const gid = guild(p);
  const guildName = gid ? displayName(clean(store.guildName(gid)),'Your guild') : '';
  const nearby: VoyageSignal[] = [];
  const crew: VoyageSignal[] = [];
  const links = new Set<string>();
  const home = p.planet?.Planet;
  const target = p.target?.Planet;
  const own = myWatch(p);
  const fresh = live.state === 'live' && p.readHeight > 0 && now >= p.readAt && now-p.readAt < 60_000 &&
    now >= live.lastBlockAt && now-live.lastBlockAt < 30_000;
  const here = home && (home.owner !== p.playerId || home.id !== p.planetId) ? undefined : world(p.planetId);
  const away = p.fleet && atPlanet(p.fleet) && validId(p.fleetId,'9-') && p.fleet.owner === p.playerId && p.fleet.id === p.fleetId &&
    p.fleet.locationId !== here ? p.fleet.locationId : undefined;
  const mate = (id: string) => {
    const pilot = store.players.get(id);
    return !!gid && pilot?.id === id && pilot.guildId === gid;
  };
  const position = (w: RawPlanet, local: boolean) => {
    queue(w,p,(fleet,first)=>{
      const who = person(fleet.owner);
      links.add(fleet.owner);
      const spot = first ? 'first in orbit over ' : 'waiting in orbit over ';
      const line = local ? 'Check their formation before leaving home.' :
        'Check the queue before deciding whether to stay.';
      nearby.push({...who, id:'orbit:'+w.id+':'+fleet.id, fleetId:fleet.id, planetId:w.id, title:local?'Visitor at home':'Sharing orbit',
        source:mate(fleet.owner)?'Guild fleet':'Visiting fleet',
        line:who.name+'’s fleet is '+spot+worldName(w.id,p)+'. '+line, urgent:local && first && own && fresh,
        at:p.readAt, path:route(w.id), label:'Inspect orbit'});
    });
  };
  if (here && home?.id === here && home.owner === p.playerId) position(home,true);
  if (away && target?.id === away && actor(target.owner) && target.owner !== p.playerId) {
    links.add(target.owner);
    nearby.push({...person(target.owner), id:'host:'+away+':'+target.owner, planetId:away,
      title:'At their world', line:(own?'Your':person(p.playerId).name+'’s')+' fleet is in orbit over '+worldName(away,p)+'. Check the defenses before striking.',
      source:mate(target.owner)?'Guild world':'Planet owner', at:p.readAt, urgent:false, path:route(away),label:'View world'});
    position(target,false);
  }

  // A reported raid names its planet. An attack's planet may instead be
  // inferred from a ship's current location, so link by pilot alone.
  for (let i=store.feed.length-1; i>=0 && nearby.length<7; i--) {
    const row = store.feed[i], id = actor(row.playerId);
    if (!id || id === p.playerId || !(row.height > 0)) continue;
    if (!row.replay && sourceWindow(row.at,now) !== 'chart') continue;
    const replay = row.kind === 'attack' && links.has(id) && row.hash && /^[\da-f]{64}$/i.test(row.hash);
    const planetId = row.kind === 'raid' ? world(row.planetId) :
      row.kind === 'fleet' && row.planetId === row.toPlanetId ? world(row.toPlanetId) : undefined;
    if (!replay && (!planetId || planetId !== here && planetId !== away)) continue;
    const key = 'contact:'+id+':'+row.kind+':'+row.height+':'+(row.hash || planetId);
    if (nearby.some(r=>r.id === key)) continue;
    nearby.push({...person(id),id:key,planetId,urgent:false,at:row.replay ? 0 : row.at,
      title:replay?'Contact’s attack':row.kind === 'raid'?'Raid report':'Fleet arrival',
      line:replay?'This pilot fired in a recorded exchange. Review the original targets.' :
        row.kind === 'raid' ? 'Raid activity at '+worldName(planetId!,p)+'. Check the shield and the remaining fleets.' :
        person(id).name+'’s fleet arrived at '+worldName(planetId!,p)+'. Check whether it is still there.',
      source:row.replay?'History':'Live report',
      path:replay?'/combat/'+row.hash!.toUpperCase()+'/by/'+id:route(planetId!),label:replay?'Watch attack':'View planet'});
  }

  if (own) crew.push(...calls.filter(c=>c.at > 0 && c.at <= now).slice(0,2).map(dispatch));
  if (gid) {
    const covered = new Set<string>();
    for (const e of pulse) {
      if (sourceWindow(e.at,now) !== 'chart' || covered.has(e.playerId || gid)) continue;
      if (e.playerId && (e.playerId === p.playerId || !actor(e.playerId) || !mate(e.playerId))) continue;
      if (!e.playerId && e.role !== 'guild') continue;
      covered.add(e.playerId || gid);
      crew.push(report(e,guildName,p));
      if (crew.length >= 6) break;
    }
    // A quiet guild can still share an orbit. Neither fleet location
    // nor roster membership proves an attack, distress call or presence.
    for (const f of store.fleets.list('away')?.values() || []) {
      if (crew.length >= 6) break;
      if (!atPlanet(f) || f.locationId === here || f.locationId === away || !ownerMatches(f) || f.owner === p.playerId) continue;
      const host = store.homeOf.get(f.locationId);
      const visiting = mate(f.owner);
      const id = visiting ? f.owner : host && mate(host) ? actor(host) : undefined;
      if (!id || id === p.playerId || covered.has(id)) continue;
      covered.add(id);
      crew.push({...person(id), id:'fleet:'+f.id+':'+f.locationId, fleetId:f.id, planetId:f.locationId,
        title:visiting?'Fleet away':'Visitor at a guild home', source:'Fleet roster',at:0,urgent:false,
        line:person(f.owner).name+'’s fleet is in orbit over '+worldName(f.locationId,p)+'. Check the other ships there.',
        path:route(f.locationId), label:'Inspect orbit'});
    }
    if (!crew.length) {
      // Even between reports there may be a guild layout worth visiting.
      for (const pilot of store.players.list(gid)?.values() || []) {
        if (pilot.guildId !== gid || pilot.id === p.playerId || !world(pilot.planetId)) continue;
        const f = store.fleets.get(pilot.fleetId);
        if (!f || f.owner !== pilot.id || !ownerMatches(f) || f.status !== 'onStation' ||
            f.locationType !== 'planet' || f.locationId !== pilot.planetId) continue;
        crew.push({...person(pilot.id), id:'station:'+f.id+':'+f.locationId, fleetId:f.id, planetId:f.locationId,
          title:'On station', source:'Fleet roster',at:0,urgent:false,
          line:person(pilot.id).name+'’s fleet is at home. Compare its formation with yours.',
          path:route(f.locationId), label:'View formation'});
        if (crew.length === 2) break;
      }
    }
  }
  return {guild:guildName,memberCount:gid?store.members(gid):0,crew,nearby:nearby.slice(0,7)};
}

/** Bind once per voyage. Advancing the empire snapshot does not restart
 * the existing watch or repeat its roster/history reads on every block. */
export function watchVoyageNetwork(initial: PlayerState, onChange: (v: VoyageNetwork) => void,
                                    onAttack?:(p:PlayerState,tx:LiveTx)=>void) {
  let p = initial, closed = false, scope = '', previous = '', generation = 0;
  let pulse: PulseEvent[] = [], calls: Signal[] = [];
  let receipts: VoyageSignal[] = [];
  let requests:((now:number)=>ReturnType<typeof import('./helionDispatch').dispatches>)|undefined;
  let stopPulse: (()=>void) | undefined, stopCalls: (()=>void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const shown = new Set<string>();
  let pending = false;
  const publish = () => {
    if (closed) return;
    pending = false;
    clearTimeout(timer); timer=undefined;
    const now = Date.now();
    const next = voyageNetwork(p,pulse,calls,now);
    if (myWatch(p) && requests) {
      const {chart,rigCalls}=requests(now);
      next.crew=[...chart,...next.crew];
      if (rigCalls.length) next.rigCalls=rigCalls;
    }
    if (receipts.length) {
      receipts = receipts.filter(r=>sourceWindow(r.at,now) === 'chart');
      const timely = myWatch(p) && live.state === 'live' && now >= live.lastBlockAt && now-live.lastBlockAt < 30_000;
      const direct = receipts.slice(0,3).map((r,i)=>{
        // A transfer closes this pair's earlier exchange. Another pilot
        // can still be shooting, and a later shot starts a new encounter.
        // Within a transaction the logs have an order. Separate transactions
        // at the same height may have reached us out of order.
        const past=r.id.startsWith('shot:') && receipts.some((t,j)=>t.playerId===r.playerId &&
          t.id.startsWith('theft:') && (t.height!>r.height! || j<i && t.id.split(':')[1]===r.id.split(':')[1]));
        const recent=timely && now>=r.at && now-r.at<60_000;
        return {...r,title:past?'Earlier exchange':r.title,urgent:!past && r.urgent && recent,
          settled:r.id.startsWith('theft:') && recent && now-r.at<30_000};
      });
      // The same transaction can reach us through the public wire.
      const others = next.nearby.filter(r=>!r.path.startsWith('/combat/') ||
        !direct.some(d=>d.playerId === r.playerId && d.path.startsWith(r.path.split('/by/')[0]+'/')));
      next.nearby = [...direct, ...others].sort((a,b)=>Number(b.urgent)-Number(a.urgent)).slice(0,7);
    }
    const key = JSON.stringify(next);
    if (previous === key) return;
    previous = key;
    shown.clear();
    for (const s of [...next.crew, ...next.nearby]) {
      if (s.playerId) shown.add(s.playerId);
      if (s.fleetId) shown.add(s.fleetId);
      if (s.planetId) shown.add(s.planetId);
    }
    onChange(next);
  };
  const schedule = () => {
    if (!timer && !closed) timer = setTimeout(publish,180);
  };
  // The roster and the positions already on screen should be ready for
  // the next draw. Let the whole transaction finish first so a pilot
  // changing guild and orbit appears just once, on the right side.
  const refresh = () => {
    if (closed || pending) return;
    pending = true;
    queueMicrotask(() => { if (pending) publish(); });
  };
  const bind = () => {
    if (closed) return;
    const gid = guild(p), own = myWatch(p);
    const key = [p.playerId, gid, own].join(':');
    if (scope !== key) {
      scope = key;
      const current = ++generation;
      stopPulse?.(); stopCalls?.();
      stopPulse = stopCalls = undefined;
      pulse = []; calls = []; receipts = []; requests=undefined;
      // The public orbit records render even if either optional source
      // is unavailable. A late chunk cannot attach to the next commander.
      if (gid) void import('./watch/pulse').then(({listenPulse}) => {
        if (closed || generation !== current) return;
        stopPulse = listenPulse(gid, rows => {
          if (generation === current) { pulse = rows; schedule(); }
        });
      },()=>{});
      if (own && typeof window !== 'undefined') void Promise.all([import('../ui/war/signals'),import('./helionDispatch')]).then(([{signals,watchSignals,crew},{dispatches}]) => {
        if (closed || generation !== current) return;
        const refresh = () => {
          if (closed || generation !== current) return;
          calls = myWatch(p) ? signals() : [];
          schedule();
        };
        requests=now=>dispatches(crew,gid,now);
        const stops=[watchSignals(refresh),crew.comms.onChange(schedule),crew.comms.onState(schedule)];
        stopCalls=()=>stops.forEach(f=>f());
        refresh();
      },()=>{});
    }
    publish();
  };
  const off = [
    store.onCore(refresh), store.onFeed(schedule), store.onChange(({kind,id}) => {
      if (shown.has(id)) return refresh();
      if (kind === 'fleet') {
        const f = store.fleets.get(id), gid = guild(p);
        if (f && atPlanet(f) && (f.locationId === p.planetId || f.locationId === p.target?.Planet?.id ||
          gid && (store.players.get(f.owner)?.guildId === gid ||
            store.players.get(store.homeOf.get(f.locationId) || '')?.guildId === gid))) return refresh();
      }
      schedule();
    }),
    live.onTx(tx=>{
      const fresh = encounters(p,tx);
      if (!fresh.length || receipts.some(r=>r.id===fresh[0].id)) return;
      if (fresh.some(r=>r.id.startsWith('shot:'))) onAttack?.(p,tx);
      receipts = [...fresh.reverse(),...receipts].sort((a,b)=>b.height!-a.height! || b.at-a.at).slice(0,12);
      schedule();
    }),
    live.onState(schedule), wallet.onChange(bind),
  ];
  const age = setInterval(schedule, 15_000);
  bind();
  return {
    get receipts() { return receipts; },
    update(next: PlayerState) { p = next; bind(); },
    close() {
      closed = true;
      clearInterval(age); clearTimeout(timer);
      stopPulse?.(); stopCalls?.();
      off.forEach(stop=>stop());
    },
  };
}
