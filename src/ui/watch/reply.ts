import { h } from '../../core/dom';
import { roles, station, type Brief, type Role } from '../../game/watch/brief';
import { replyStation } from '../../game/watch/shift';
import type { Sighting } from '../../game/watch/scout';
import { action, label, note, stamp, symbol, type Page } from './kit';
import { reportTitle } from './reports';
import { scanPair } from './compare';
import '../../styles/watch-reply.css';

/** Keep the original immutable and visible while the reader chooses a role.
 * A role change is local. It may reuse a fresh check on this page only. */
export function replyTo(b: Brief, page: Page, select: (job: Role) => void) {
  const from = station[b.role];
  const source = h('div', { class: 'gw-sender ' + b.role },
    label(from.name + ' · unverified'), reportTitle(b, page),
    h('time', null, 'Original briefing · ' + stamp(b.at)));
  const menu = h('div', { class: 'gw-reply', role: 'group', 'aria-label': 'Respond as' });
  const hint = h('div', { class: 'gw-suggestion', role: 'status' });
  const root = h('section', null, source, note('Anyone can edit a link. Verify conditions before acting.', true));
  if (b.role === 'maker' && b.depot) root.append(note('A pilot needs this design. Check whether the depot is still buying before you build. No sale is guaranteed.'));
  if (b.role === 'scout' && b.prior) root.append(scanPair(b.prior, b.sight));
  const choices = roles.map(role => {
    const job = station[role];
    const btn = action('', 'reply-' + role, () => select(role));
    btn.classList.add(role);
    btn.append(symbol(job.glyph), job.name);
    menu.append(btn);
    return btn;
  });
  if (b.sight) root.append(hint, menu);
  return { root, menu, update(role: Role, checked?: Sighting) {
    const next = replyStation(b, checked);
    const job = station[next];
    const task = next === 'maker' ? 'Fit an escort' : next === 'captain' ? 'Check readiness' : 'Update the sighting';
    hint.className = 'gw-suggestion ' + next;
    hint.replaceChildren(label('Suggested · ' + job.name), h('span', null, task));
    choices.forEach((button, i) => button.setAttribute('aria-pressed', String(roles[i] === role)));
  } };
}
