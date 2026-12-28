import { comms } from '../../chat/matrix';
import { h, confirmBox, copyText, toast } from '../../core/dom';
import { goTo, routeUrl } from '../../core/nav';
import { openCalls } from '../../game/calls';
import { decodeOp, encodeOp, MAX_CODE, MAX_ENTRIES, MAX_LIBRARY, mergeOps, readLibrary, removeOp, type Entry, type Operation } from '../../game/campaign';
import { channel, postBrief } from '../watch/chat';
import { action, assignment, btn, crest, date, effects, fail, glyph, label, name, nightfall, row, sim, stations, text, type Table } from './kit';
import { create } from './author';
import { authored, canCatchUp, catchUp, crew, forgetMarks, incoming, invitation, lead } from './signals';

const dispatches = (n: number, prefix = '') => n + ' ' + prefix + (n === 1 ? 'dispatch' : 'dispatches');
const callsigns = (n: number) => n + (n === 1 ? ' callsign' : ' callsigns');
const theatre = (op: Operation) => (sim(op.world) ? 'Exercise' : 'Network planets') + ' · ' + dispatches(op.entries.length);
export const mine = (table: Table, entry: Entry, op = table.op) => authored(table.scope, op, entry);

export function share(table: Table) {
  const { op } = table;
  const url = routeUrl('/war') + encodeOp(op);
  const field = h('textarea', { class: 'wt-url', readOnly: true, rows: 2, 'aria-label': 'Campaign link', onclick: () => field.select() });
  field.value = url;
  const summary = theatre(op) + ' · ' + callsigns(new Set(op.entries.map(e => e.author)).size);
  let submitted = false;
  const post = btn('post', 'Review guild post', 'chat', async () => {
    post.disabled = true;
    try {
      const status = await postBrief(crew, 'War Table · ' + op.title, url, () => post.isConnected && table.valid() && table.op === op,
        dest => confirmBox('Post campaign?', dest.player + ' · ' + dest.guild + ' · ' + dest.alias + '\n' +
          op.title + ' · ' + summary + '. This lobby may be public. Anyone with the link can read, edit or forward all dispatches, coordinates and battle data.', 'Send to lobby'));
      if (!post.isConnected || !table.valid() || table.op !== op) return;
      if (typeof status === 'object') {
        submitted = true;
        post.querySelector('span')!.textContent = 'Posted';
        post.setAttribute('aria-label', 'Posted to ' + status.alias);
        table.celebrate(true);
        toast('Posted to ' + status.alias, 'player');
      }
      else if (status !== 'cancelled') toast('Check the active commander and lobby before posting.', 'warn');
    } catch { if (post.isConnected) toast('Check the lobby before trying again.', 'warn'); }
    finally { post.disabled = submitted; }
  });
  const lobby = channel(crew);
  table.modal('Pass the watch', row(crest(op.emblem), h('strong', null, op.title)), label(summary),
    text('Anyone with this copy can read and forward the full history, including planet IDs, observations, callsigns and any simulated orders or battle seeds.'),
    field, row(btn('copy', 'Copy link', 'copy', () => copyText(url, 'Campaign link copied'), true),
      lobby ? post : btn('chat', 'Open chat', 'chat', () => goTo('/comms'))),
    text(lobby ? 'Review a post to ' + lobby.alias + '. A guild lobby can be public.' : 'Join your guild lobby in Chat to post from here.'),
    text('Each link is a snapshot. Ask the next shift to share their copy back, then merge their dispatches in Campaigns.'));
}

// Count unmerged work without treating room receipts or typing as new dispatches.
export function updatesFor(op: Operation) {
  const ids = new Set(op.entries.map(e => e.id));
  const news = new Set<string>();
  for (const p of incoming()) {
    if (p.op.id !== op.id || !mergeOps(op, p.op)) continue;
    for (const e of p.op.entries) if (!ids.has(e.id)) news.add(e.id);
  }
  return news.size;
}

/** Recheck the source both on opening a lobby item and on accepting it.
 * A revoked message or a new session sends the player back to the library. */
export function reviewIncoming(table: Table, hash: string, sender?: string) {
  const dest = channel(crew), session = comms.session;
  const item = incoming().find(r => r.hash === hash && (!sender || sender === r.sender));
  if (!item || !dest) return library(table, true);
  review(table, item.op, item.sender + (item.edited ? ' · Edited' : ''), () => {
    const now = channel(crew);
    return !!now && comms.session === session && now.account === dest.account && now.guild === dest.guild &&
      now.me === dest.me && now.alias === dest.alias && now.room === dest.room && now.roomId === dest.roomId &&
      incoming().includes(item);
  });
}

/** A text-only glance first. The imported map can be explored in read-only
 * mode. Only Follow/merge writes it to the active player's local library. */
export function review(table: Table, copy: Operation, source = 'Shared link', valid?: () => boolean) {
  const local = () => readLibrary(table.scope).find(o => o.id === copy.id) || (copy.id === nightfall.id ? nightfall : undefined);
  const current = local();
  const combined = current ? mergeOps(current, copy) : copy;
  const added = copy.entries.filter(e => !current?.entries.some(m => m.id === e.id));
  const fromLobby = !current && !!valid;
  const next = fromLobby ? invitation(copy) : combined && lead(table.scope, combined, current);
  const check = () => {
    if (!table.valid()) return false;
    if ((!valid || valid()) && (!fromLobby || invitation(copy)?.e.id === next?.e.id) &&
        JSON.stringify(current) === JSON.stringify(local())) return true;
    library(table, true);
    return false;
  };
  const actions = row(table.op === copy ? null : btn('preview', 'View map', 'explore', () => {
    if (check()) goTo('/war' + encodeOp(copy));
  }));
  if (combined) actions.append(btn('follow', current ? added.length ? 'Merge ' + added.length : 'Open local' : 'Follow campaign', 'check',
    () => { if (check()) table.save(combined, next?.e.id || added.at(-1)?.id); }, true));
  const call = combined && combined.entries.length < MAX_ENTRIES && next?.e.request && openCalls(combined).includes(next.e) ? next.e : undefined;
  const role = call?.request;
  const records = added.filter(e => e.id !== call?.id).reverse().map(e => h('div', { class: 'wt-record' },
    glyph(stations[e.role].glyph), h('div', null, h('b', null, e.author + ' · ' + name(e.world)),
      text([action(e), e.effect && effects[e.effect], e.note].filter(Boolean).join(' · ')))));
  if (call && role) {
    const report = (call.hull || call.call || call.brief || call.attack || call.turn) && action(call);
    records.unshift(h('div', { class: 'wt-record wt-invite' },
      glyph(stations[role].glyph, 24), h('div', null, label(stations[role].name + ' needed · ' + name(call.world)),
        h('b', null, [call.author, report, call.effect && effects[call.effect], call.note].filter(Boolean).join(' · ')),
        text(assignment(role, call)))));
  }
  table.modal('Campaign preview', label(source + ' · ' + theatre(copy)), row(crest(copy.emblem), h('strong', null, copy.title)), text(copy.goal),
    h('p', { class: 'wt-caution' }, 'Crew reports are unverified. Check conditions before acting.'),
    ...(next?.source ? [label(next.e.author + (next.e.parent === next.source.id ? ' answered your dispatch on ' : ' continued your thread on ') + name(next.e.world))] : []),
    combined ? label(dispatches(added.length, 'new ') + (current ? ' · Keep your local history' : ' · Follow to save locally')) :
      text('These histories conflict or exceed the campaign limit. Your local copy is unchanged.'),
    h('div', { class: 'wt-list' }, records), actions);
}

export function library(table: Table, changed = false) {
  const { op, scope } = table;
  const saved = readLibrary(scope);
  const list = h('div', { class: 'wt-list' });
  if (!saved.some(o => o.id === nightfall.id)) saved.push(nightfall);
  for (const item of saved) list.append(h('button', { class: 'wt-record wt-open', 'data-op': item.id,
    onclick: () => table.select(item) }, crest(item.emblem), h('div', null, h('b', null, item.title),
      text(theatre(item) + (item.closed ? ' · Archived' : '') + (item.id === op.id && !table.preview ? ' · Current' : '')))));
  const choices = h('div', { class: 'wt-list' });
  const heading = label('');
  const older = btn('earlier', 'Check earlier calls', 'refresh', async () => {
    const valid = () => older.isConnected && table.valid();
    older.disabled = true;
    older.querySelector('span')!.textContent = 'Checking…';
    try {
      const count = await catchUp(valid);
      if (valid()) show(count ? '' : 'No older calls found');
    } catch {
      if (valid()) show('Check the lobby and try again');
    } finally {
      older.disabled = false;
      older.querySelector('span')!.textContent = 'Check earlier calls';
    }
  });
  const show = (status = '') => {
    const pending = incoming();
    heading.textContent = 'Guild lobby · ' + pending.length + (status && ' · ' + status);
    older.hidden = !canCatchUp();
    choices.replaceChildren();
    for (const p of pending) {
      const old = saved.find(o => o.id === p.op.id);
      const count = p.op.entries.filter(e => !old?.entries.some(m => m.id === e.id)).length;
      choices.append(h('button', { class: 'wt-record wt-incoming', onclick: () => {
        reviewIncoming(table, p.hash, p.sender);
      } }, glyph('chat'), h('div', null, h('b', null, p.op.title + ' · ' + count + ' new'),
        text(comms.nameOf(p.sender) + ' · ' + p.sender + (p.edited ? ' · Edited' : '')))));
    }
    if (!pending.length) choices.append(text(channel(crew) ? 'No campaigns in recent messages.' : 'Connect your guild lobby in Chat to see shared campaigns.'));
  };
  heading.setAttribute('aria-live', 'polite');
  show();
  const link = h('input', { class: 'wt-import', placeholder: 'Paste a campaign link', maxLength: MAX_CODE + 1024, 'aria-label': 'Campaign link' });
  const actions = row(btn('create', 'New campaign', 'flag', () => create(table), true), btn('watch', 'Guild Watch', 'eye', () => goTo('/watch')));
  const local = !table.preview && op !== nightfall && saved.some(o => o.id === op.id);
  const manage = row();
  if (local) manage.append(btn('archive', op.closed ? 'Reopen' : 'Archive', 'book', () => table.save({ ...op, closed: !op.closed })),
    btn('forget', 'Remove', 'back', async () => {
      if (!await confirmBox('Remove local copy?', 'Remove ' + op.title + ' from this device? Shared copies will still work.', 'Remove')
          || !manage.isConnected || !table.valid()) return;
      removeOp(scope, op.id);
      forgetMarks(scope, op);
      table.select(readLibrary(scope)[0] || nightfall);
    }));
  const modal = table.modal('Campaigns', ...changed ? [h('p', { role: 'alert' }, 'Campaign or lobby changed. Review the latest copy.')] : [],
    actions, row(link, btn('import-go', 'Preview', 'link', () => {
    const url = link.value.trim(), base = routeUrl('/war');
    const op = decodeOp(url.startsWith(base) ? url.slice(base.length) : url);
    if (op) review(table, op); else fail(Error('Paste a complete campaign link from this site.'));
  })), row(heading, older), choices,
    label('On this device · ' + (saved.includes(nightfall) ? saved.length - 1 : saved.length) + ' / ' + MAX_LIBRARY), list, manage);
  if (local) manage.prepend(label(op.title));
  modal.dataset.library = '1';
}

export function roster(table: Table) {
  const { op } = table;
  const people = new Map<string, Entry[]>();
  for (const e of op.entries) {
    const list = people.get(e.author) ?? [];
    list.push(e);
    people.set(e.author, list);
  }
  const roll = h('div', { class: 'wt-roll' });
  for (const [who, entries] of people) {
    const replies = op.entries.filter(e => entries.some(a => a.id === e.parent));
    const paths = new Set(replies.map(r => r.author));
    const medals = [...new Set(entries.map(e => stations[e.role].medal))];
    if (!table.preview && entries.some(e => mine(table, e))) medals.unshift('You');
    const detail = h('details', null, h('summary', null, h('strong', null, who),
      text(medals.join(' · ') + (paths.size ? ' · Answered by ' + [...paths].join(', ') : ''))));
    for (const e of entries) detail.append(btn('credit', name(e.world) + ' · ' + action(e) + ' · ' + date(e.at),
      stations[e.role].glyph, () => table.jump(e.id)));
    roll.append(detail);
  }
  if (!people.size) roll.append(text('Log the first dispatch to put your callsign on the map.'));
  table.modal('Crew honours', label(op.title + ' · ' + callsigns(people.size)), text(op.goal), roll,
    text('Follow a callsign to the moment they helped. Honours belong to this story and are based on player reports.'));
}
