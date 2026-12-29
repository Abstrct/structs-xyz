import type { PlayerState } from './empire';
import { homePosition, visitorCount, type Arrival } from './homeworld';
import { ordersFor, rigRun, type Track } from './landfall';
import type { TxJob } from '../wallet/queue';
import { machineName, worldName } from './helionNames';

export type Lead = {
  focus: Track | 'orbit' | 'power';
  title: string;
  detail: string;
  action: string;
  urgent?: boolean;
  finalStep?: boolean;
  drill?: string;
};

/** Keep a place for the crew, even on a busy planet. A second call can
 * displace a routine job but never the last step or an immediate threat. */
export function shiftOrder(home: Lead[], calls: number) {
  const first = home[0], second = home[1];
  const important = (v?: Lead) => v?.urgent || v?.finalStep;
  const seats = !first ? 3 : important(second) ? 1 : 2;
  return { crew: Math.min(seats, calls), homeFirst: !calls || !!important(first) };
}

/** Rank observations, without issuing commands or changing the selected station.
 * A fleet in the visitor list alone doesn't establish a raid or an ore loss. */
export function colonyLeads(p: PlayerState, arrival: Arrival | undefined, queue: TxJob[], now: number): Lead[] {
  const f = p.fleet;
  if (!f || !homePosition(p) || !p.readHeight || !p.readAt) return [];
  const pending = ordersFor(p, queue);
  const runs = [rigRun(p, 'refine', pending, now), rigRun(p, 'mine', pending, now)];
  const result: Lead[] = [];
  const raid = runs.some(v => v.phase === 'held');
  const visitors = visitorCount(p);
  if (raid || visitors) result.push({
    focus:'orbit', title:raid ? 'Production under raid' : visitors === 1 ? 'Visitor in orbit' : visitors + ' visitors in orbit',
    detail:raid ? 'A step cannot clear until the raid ends. Check the fleet above your colony.' :
      (p.ore ? p.ore + ' ore exposed. ' : '') + (f.status === 'away' ? 'Your fleet is away. Inspect the visitors.' : 'Identify the visitors before leaving home.'),
    action:'Inspect orbit', urgent:true,
  });
  if (!p.online) result.push({ focus:'power', title:'Your grid is offline', detail:'Check supply and draw before restarting the colony.', action:'Check grid', urgent:true });
  if (f.status === 'away') result.push({ focus:'raid', title:'Fleet over ' + worldName(f.locationId,p),
    detail:'Take command at the target or review a return home.', action:'View fleet' });
  const reset = () => new Date(Number(p.day!.deadline)*1000)
    .toLocaleString(undefined, {weekday:'short', hour:'numeric', minute:'2-digit'});
  const work = runs.filter(r => r.phase === 'ready' || r.phase === 'running');
  for (const v of work.sort((a,b) => (a.required-a.progress) - (b.required-b.progress))) {
    const mine = v.kind === 'mine', last = v.progress + 1 === v.required;
    const rig = mine ? 'Extractor' : 'Refinery';
    const title = v.phase === 'running' ? rig + ' running' :
      last ? 'One step from ' + (mine ? 'ore' : 'alpha') : rig + ' ready';
    result.push({focus:v.kind, finalStep:last, title, action:rig,
      detail:'Step ' + (v.progress+1) + ' of ' + v.required + ' · Reset ' + reset()});
  }
  const built = arrival?.commissioned.map(id => p.structs.get(id)).find(s => s?.built && !s.destroyed &&
    (s.locationId === f.id || s.typeId === 14 || s.typeId === 15));
  if (built) {
    const focus = built.typeId === 14 ? 'mine' : built.typeId === 15 ? 'refine' : 'depot';
    if (!result.some(r => r.focus === focus)) result.push({focus, title:(built.type?.type || 'Struct') + ' built',
      detail:built.online ? 'Online and ready for duty.' : 'Check the power draw before you switch it on.',
      action:focus === 'depot' ? 'Shipyard' : 'Visit rig'});
  }
  if (p.ore && !result.some(v => v.focus === 'refine')) result.push({ focus:'refine', title:p.ore + ' ore held',
    detail:runs[0].phase === 'missing' ? 'Build a refinery to turn exposed ore into safe alpha.' :
      'Check your refinery. Raiders can take stored ore.', action:'Refinery' });
  if (!result.length && arrival?.returned) result.push({focus:'raid', title:'Fleet back home', detail:'Check your escorts before the next sortie.', action:'View fleet'});
  if (!result.length && runs[1].phase === 'missing') result.push({focus:'mine', title:'Build your extractor', detail:'Choose a site on land or water to start production.', action:'Choose site'});
  // A quiet shift can still use the commander's own machine. Only a
  // confirmed step in the current production window earns this invitation.
  const done = runs.find(v => v.phase === 'done');
  if (!result.length && done?.rig) {
    const mine = done.kind === 'mine';
    result.push({focus:done.kind, title:(mine ? 'Extractor' : 'Refinery') + ' step secured',
      detail:'Daily drill on ' + machineName(done.rig.id,p,'your rig') + ' · Production resets ' + reset(),
      drill:'/mastery/' + (mine ? 'mine-blaster' : 'machine-chemical-romance') + '/' + done.rig.id,
      action:mine ? 'Mine Blaster' : 'Refinery drill'});
  }
  return result;
}
