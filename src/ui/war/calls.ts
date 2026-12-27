import '../../styles/calls.css';
import { goTo } from '../../core/nav';
import { MAX_ENTRIES, type Entry } from '../../game/campaign';
import { playInvite } from '../../game/warTurn';
import { compose } from './author';
import { btn, fail, shortRole, stations, type Table } from './kit';
import { markSeen } from './signals';

export const writable = (table: Table) => !table.preview && !table.op.closed && table.op.entries.length < MAX_ENTRIES;
export function fly(table: Table, e: Entry) {
  const path = playInvite({ code: e.turn!, author: e.author, choice: e.choice,
    ...(writable(table) && { op: table.op.id, entry: e.id }) });
  if (path) goTo(path);
  else fail(Error('This flight recorder could not be read.'));
}

function take(table: Table, e: Entry) {
  if (!writable(table) || !e.request) return;
  markSeen(table.scope, table.op, e);
  if (e.request === 'pilot' && e.turn) return fly(table, e);
  compose(table, e, e.request, { answering: true });
}

export function answerButton(table: Table, e: Entry) {
  const title = e.turn && e.request === 'pilot' ? 'Fly the order' : 'Answer as ' + shortRole[e.request!];
  return btn('answer', title, stations[e.request!].glyph, () => take(table, e), true);
}

// Lazy-load the bulletin and after-action presentation together. A late
// import cannot interrupt a different campaign, modal or selection.
function board(table: Table, focus?: Entry) {
  const { op, world } = table;
  const dialog = document.querySelector('.wt-dialog');
  return import('./board').then(ui => {
    if (table.valid() && table.op === op && table.world === world &&
        dialog === document.querySelector('.wt-dialog') && (!focus || op.entries.includes(focus))) return ui;
  }).catch(fail);
}

export function calls(table: Table, focus?: Entry) {
  void board(table, focus).then(ui => ui?.calls(table, focus));
}

export function debrief(table: Table, focus: Entry) {
  void board(table, focus).then(ui => ui?.debrief(table, focus));
}
