import '../../styles/watch-readiness.css';
import { h } from '../../core/dom';
import { blocksToDuration, cap } from '../../core/util';
import { typeOf, weaponField, weaponLabel } from '../../data/catalogue';
import { pilotName, worldName } from '../../game/helionNames';
import { empire } from '../../game/empire';
import { friendlyRoster, raidAssessment, weaponForLayer } from '../../game/targets';
import { callReason, holdReasons, station, type Brief, type HoldReason } from '../../game/watch/brief';
import { followHold } from '../../game/watch/follow';
import { counterFits, type Proposal } from '../../game/watch/shift';
import { changes, pendingMove, reviewCurrent, type Sighting } from '../../game/watch/scout';
import { txq } from '../../wallet/queue';
import { action, buttons, label, link, note, observed, panel, stamp, symbol } from './kit';

export type Plan = Proposal | undefined;

/** A later target reading can explain what happened to a hold. It cannot
 * attest to an escort being built or conditions back at the base. */
export function afterHold(call: Extract<Brief, { role: 'captain' }>, s: Sighting, shared: boolean) {
  const update = followHold(call, s);
  if (!update) return;
  const { title, role, detail } = update, post = station[role];
  return h('section', { class: 'gw-after ' + role, 'aria-label': 'After the hold' },
    h('div', { class: 'gw-row' }, label((shared ? 'Shared hold' : 'Local hold') +
      (call.reason ? ' · ' + callReason(call) : '')), h('time', null, stamp(call.at))),
    h('h2', null, title), note(detail),
    h('div', { class: 'gw-row' }, h('b', null, symbol(post.glyph), 'Next · ' + post.name),
      h('span', null, 'Scans · ', observed(call.sight), ' → ', observed(s))));
}

export function proposalView(plan: Proposal, s: Sighting, shared: boolean) {
  const fits = counterFits(plan, s);
  const reason = plan.layer !== s.target.layer ? 'Recheck the layer' : 'Concealed · match the layer';
  return note((shared ? 'Shared proposal' : 'Last blueprint') + ' · ' + typeOf(plan.hull).type +
    (fits ? ' covers ' + cap(plan.layer) : ' · ' + reason), !fits);
}

export function assess(s: Sighting, plan: Plan, before?: Sighting, prepare?: (reason: HoldReason) => void) {
  const t = s.target, p = empire.commander;
  const moving = !!p && pendingMove(txq.active, p.playerId);
  const { ships, escorts, hold, visitors, leaving, at, here } = raidAssessment(p, t, moving, friendlyRoster()(t.playerId, t.guildId));
  const fresh = reviewCurrent(s);
  const call = !fresh ? 'Check again' : hold.length ? 'Hold position' : !p ? 'Check your fleet' : 'Request review';
  const risk = panel(h('div', { class: 'gw-verdict' + (hold.length || !fresh ? ' wait' : '') },
    symbol(hold.length ? 'shield' : 'eye', 25), h('div', null, label('Suggested call'), h('h2', null, call))));
  for (const reason of hold) risk.append(note(reason, true));
  const warnings = before ? changes(before, s).filter(c => c.danger) : [];
  if (warnings.length) risk.append(note('Watch changed · ' + warnings.map(c => c.label).join(', '), true));
  if (leaving) risk.append(note('Sailing ends your visit to ' + worldName(leaving, p || undefined) + '.', true));
  if (t.guards) risk.append(note(t.guards + (t.guards === 1 ? ' guard link' : ' guard links') +
    ' · Readiness unknown. Same-layer guards may block. Others may counter.', true));
  else if (p && fresh && !hold.length) risk.append(note(t.defence === 'armed'
    ? 'The flagship blocks the raid clock. Verify escort range on arrival.'
    : 'The clock can start at the front. Watch for the flagship’s return.'));
  if (t.queued && !here && t.visitors < t.capacity) risk.append(note('You would join behind ' + t.visitors + ' visiting fleet' + (t.visitors === 1 ? '.' : 's.'), true));
  if (prepare && fresh && (hold.length || t.guards || warnings.length || leaving)) {
    const reasons: HoldReason[] = [];
    if (!here && t.visitors >= t.capacity) reasons.push('slot');
    if (visitors || p?.ore) reasons.push('home');
    if (p?.online && at && t.defence === 'armed' && !escorts.length) reasons.push('escort');
    if (!reasons.length || t.guards || !t.ore || !t.firstBlock || warnings.length) reasons.push('intel');
    const choices = reasons.map(reason =>
      action(holdReasons[reason], 'prepare-' + reason, () => prepare(reason)));
    risk.append(h('div', { class: 'gw-prepare' }, label('Choose a reason for a hold'), buttons(...choices)));
  }
  if (p) {
    const where = here ? 'At target' : leaving ? 'Away' : 'Home';
    const fleet = h('div', { class: 'gw-roster' }, label((p.fleetId ? 'Fleet' : 'Fleet unconfirmed') + ' · ' + pilotName(p.playerId)),
      h('b', null, at ? where + ' · ' + worldName(at, p) : 'Location unknown'),
      note(!p.online ? 'Grid offline' : !at ? 'Verify the fleet at your base.' : ships.length + ' online' + (t.layer ? ' · ' + escorts.length +
        (escorts.length === 1 ? ' escort can hit ' : ' escorts can hit ') + cap(t.layer) : ' · no layer confirmed')));
    const fits = plan && counterFits(plan, s);
    const match = fits && p.online && at && escorts.find(e => e.typeId === plan.hull);
    if (plan && !match) {
      const unit = [...p.structs.values()].find(e => e.locationId === p.fleetId && e.typeId === plan.hull && !e.destroyed);
      const why = !fits ? 'revise the plan' : !at || !p.online ? 'check your fleet' :
        !unit ? 'absent from fleet' : !unit.built ? 'under construction' : !unit.online ? 'offline' : 'out of range';
      fleet.append(note(typeOf(plan.hull).type + ' · ' + why, true));
    }
    for (const e of escorts) {
      const ws = weaponForLayer(e, t.layer, t.hidden);
      if (!e.type || !ws) continue;
      fleet.append(h('div', { class: 'gw-row' + (match === e ? ' maker' : '') },
        h('b', null, e.type.type + (match === e ? ' · Matches plan' : '')),
        h('span', null, e.type.defaultCosmeticName + ' · ' + cap(e.ambit) + ' → ' + cap(t.layer)),
        h('span', null, weaponLabel(e.type, ws) + ' · ' + weaponField(e.type, ws, 'Charge') + ' charge')));
    }
    risk.append(fleet);
  } else risk.append(note('Connect a commander to check your firepower and ore at home.'));
  if (t.firstBlock) risk.append(note('Earliest raid attempt · about ' + blocksToDuration(t.firstBlock) + ' after shields fall.'));
  risk.append(buttons(moving && link('Check orders', '/ops/queue'),
    p && (hold.length || leaving || visitors) ? link('Review base', '/command/' + p.playerId) : null,
    t.guards || here ? link(t.guards ? 'Inspect guards' : 'View planet', '/planet/' + t.planetId) : null,
    t.layer ? link('Design a counter', '/watch/maker/' + t.planetId) : null));
  return risk;
}
