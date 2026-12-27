import { comms } from '../../chat/matrix';
import { h, confirmBox, copyText, toast } from '../../core/dom';
import { goTo, routeUrl } from '../../core/nav';
import { empire } from '../../game/empire';
import { decodeOp, encodeOp, MAX_CODE, MAX_LIBRARY, mergeOps, readLibrary, removeOp, type Entry, type Operation } from '../../game/campaign';
import { wallet } from '../../wallet/wallet';
import { channel, postBrief } from '../watch/chat';
import { action, btn, crest, date, fail, glyph, label, name, nightfall, row, sim, stations, text, type Table } from './kit';
import { create } from './author';

const crew = { comms, empire, wallet };
const theatre = (op: Operation) => (sim(op.world) ? 'Exercise' : 'Network planets') + ' · ' + op.entries.length + ' dispatches';
export const mine = (table: Table, entry: Entry, op = table.op) => {
  try { return localStorage.getItem('xyz.authored:' + table.scope + ':' + op.id + ':' + entry.id) === String(entry.at); }
  catch { return false; }
};

export function share(table: Table) {
  const { op } = table;
  const url = routeUrl('/war') + encodeOp(op);
  const field = h('textarea', { class: 'wt-url', readOnly: true, rows: 2, 'aria-label': 'Campaign link', onclick: () => field.select() });
  field.value = url;
  const summary = theatre(op) + ' · ' + new Set(op.entries.map(e => e.author)).size + ' callsigns';
  let submitted = false;
  const post = btn('post', 'Review guild post', 'chat', async () => {
    post.disabled = true;
    try {
      const status = await postBrief(crew, 'War Table · ' + op.title, url, () => post.isConnected && table.valid() && table.op === op,
        dest => confirmBox('Post campaign?', dest.player + ' · ' + dest.guild + ' · ' + dest.alias + '\n' +
          op.title + ' · ' + summary + '. This lobby may be public. Anyone with the link can read, edit or forward all dispatches, coordinates and battle data.', 'Send to lobby'));
      if (!post.isConnected || !table.valid()) return;
      if (typeof status === 'object') {
        submitted = true;
        post.querySelector('span')!.textContent = 'Posted';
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

type Proposal = { op: Operation; hash: string; sender: string; edited: boolean };
const prefix = 'Guild Watch · War Table · ';

/** Read only plain-text posts to the current joined lobby. Use the decoded
 * title and header, never the message caption. Each update is independent. */
function incoming() {
  const room = channel(crew)?.room;
  const results: Proposal[] = [];
  const ids = new Set<string>();
  const base = routeUrl('/war');
  for (const m of room?.timeline.slice(-100).reverse() || []) {
    if (typeof m.id !== 'string' || !m.id.startsWith('$') || ids.has(m.id)) continue;
    ids.add(m.id);
    if (m.kind !== 'text' || m.msgtype && m.msgtype !== 'm.text' || m.html !== undefined || m.replyTo || m.stamp ||
        m.local || m.pending || m.failed || typeof m.sender !== 'string' || !m.sender.trim() || typeof m.body !== 'string' || m.body.length > MAX_CODE + base.length + 160) continue;
    const lines = m.body.split('\n');
    const url = lines.at(-1)!;
    if (lines.length > 2 || lines.length === 2 && !lines[0].startsWith(prefix) || !url.startsWith(base + '#op=')) continue;
    const hash = url.slice(base.length);
    if (results.some(item => item.hash === hash)) continue;
    const op = decodeOp(hash);
    if (op) results.push({ op, hash, sender: m.sender, edited: !!m.edited });
    if (results.length >= 10) break;
  }
  return results;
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

/** A text-only glance first. The imported map can be explored in read-only
 * mode. Only Follow/merge writes it to the active player's local library. */
export function review(table: Table, copy: Operation, source = 'Shared link') {
  const current = readLibrary(table.scope).find(o => o.id === copy.id) || (copy.id === nightfall.id ? nightfall : undefined);
  const combined = current ? mergeOps(current, copy) : copy;
  const added = copy.entries.filter(e => !current?.entries.some(m => m.id === e.id));
  const actions = row(table.op === copy ? null : btn('preview', 'View map', 'explore', () => goTo('/war' + encodeOp(copy))));
  const personal = current && combined && added.find(v => current.entries.some(p => p.id === v.parent && mine(table, p, current)));
  if (combined) actions.append(btn('follow', current ? added.length ? 'Merge ' + added.length : 'Open local' : 'Follow campaign', 'check',
    () => table.save(combined, personal?.id || added.at(-1)?.id), true));
  table.modal('Campaign preview', label(source + ' · ' + theatre(copy)), row(crest(copy.emblem), h('strong', null, copy.title)), text(copy.goal),
    text('The crew wrote these reports. Names, dates and results are unverified. Check current conditions before acting.'),
    ...(personal ? [label(personal.author + ' answered your dispatch on ' + name(personal.world))] : []),
    combined ? label(added.length + ' new dispatches' + (current ? ' · Keep your local history' : ' · Save to this device')) :
      text('These histories conflict or exceed the campaign limit. Your local copy is unchanged.'),
    h('div', { class: 'wt-list' }, added.slice().reverse().map(e => h('div', { class: 'wt-record' },
      glyph(stations[e.role].glyph), h('div', null, h('b', null, e.author + ' · ' + name(e.world)),
        text([action(e), e.note].filter(Boolean).join(' · ')))))), actions);
}

export function library(table: Table) {
  const { op, scope } = table;
  const saved = readLibrary(scope);
  const pending = incoming();
  const list = h('div', { class: 'wt-list' });
  if (!saved.some(o => o.id === nightfall.id)) saved.push(nightfall);
  for (const item of saved) list.append(h('button', { class: 'wt-record wt-open', 'data-op': item.id,
    onclick: () => table.select(item) }, crest(item.emblem), h('div', null, h('b', null, item.title),
      text(theatre(item) + (item.closed ? ' · Archived' : '') + (item.id === op.id && !table.preview ? ' · Current' : '')))));
  const choices = h('div', { class: 'wt-list' });
  for (const p of pending) {
    const old = saved.find(o => o.id === p.op.id);
    const count = p.op.entries.filter(e => !old?.entries.some(m => m.id === e.id)).length;
    choices.append(h('button', { class: 'wt-record wt-incoming', onclick: () => {
      const live = incoming().find(r => r.hash === p.hash && r.sender === p.sender);
      if (!live) return library(table);
      review(table, live.op, live.sender + (live.edited ? ' · Edited' : ''));
    } }, glyph('chat'), h('div', null, h('b', null, p.op.title + ' · ' + count + ' new'),
      text(comms.nameOf(p.sender) + ' · ' + p.sender + (p.edited ? ' · Edited' : '')))));
  }
  const link = h('input', { class: 'wt-import', placeholder: 'Paste a campaign link', maxLength: MAX_CODE + 1024, 'aria-label': 'Campaign link' });
  const actions = row(btn('create', 'New campaign', 'flag', () => create(table), true), btn('watch', 'Guild Watch', 'eye', () => goTo('/watch')));
  const local = !table.preview && op !== nightfall && saved.some(o => o.id === op.id);
  const manage = row();
  if (local) manage.append(btn('archive', op.closed ? 'Reopen' : 'Archive', 'book', () => table.save({ ...op, closed: !op.closed })),
    btn('forget', 'Remove', 'back', async () => {
      if (!await confirmBox('Remove local copy?', 'Remove ' + op.title + ' from this device? Shared copies will still work.', 'Remove')
          || !manage.isConnected || !table.valid()) return;
      removeOp(scope, op.id);
      try {
        for (const e of op.entries) localStorage.removeItem('xyz.authored:' + scope + ':' + op.id + ':' + e.id);
      } catch { /* Storage may be blocked. */ }
      table.select(readLibrary(scope)[0] || nightfall);
    }));
  const modal = table.modal('Campaigns', actions, row(link, btn('import-go', 'Preview', 'link', () => {
    const url = link.value.trim(), base = routeUrl('/war');
    const op = decodeOp(url.startsWith(base) ? url.slice(base.length) : url);
    if (op) review(table, op); else fail(Error('Paste a complete campaign link from this site.'));
  })), label('Guild lobby · ' + pending.length), choices,
    label('On this device · ' + (saved.includes(nightfall) ? saved.length - 1 : saved.length) + ' / ' + MAX_LIBRARY), list, manage);
  if (!pending.length) choices.append(text(channel(crew) ? 'No campaigns in recent messages.' : 'Connect your guild lobby in Chat to see shared campaigns.'));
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
  table.modal('Crew honours', label(op.title + ' · ' + people.size + ' callsigns'), text(op.goal), roll,
    text('Follow a callsign to the moment they helped. Honours belong to this story and are based on player reports.'));
}
