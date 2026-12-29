/* The ops dock: a console that slides up over any screen — the transaction queue and the
 * proof-of-work engine, live. The full-page version lives at #/ops; this is the glance. */
import { h, copyText, toast } from '../core/dom';
import { audio } from '../core/audio';
import { txq, storageError, settingsError, type TxJob } from '../wallet/queue';
import { pow, type PowTask } from '../pow/pow';
import { OPENING_BITS } from '../pow/work';
import { wallet } from '../wallet/wallet';
import { live } from '../chain/live';
import { ago, formatInt } from '../core/util';
import { openVault } from './vault';
import { goTo } from '../core/nav';
import { icon } from './icons';
import { fmtRate, kids } from './orderFormat';
import { workLabel } from '../game/taskLabel';

export function jobRow(j: TxJob, compact = false): HTMLElement {
  const accounts = wallet.accounts;
  const work = j.work || j.source === 'pow';
  const label = work ? workLabel(j, accounts) : j.label;
  const acct = !work && !compact && accounts.length > 1 && accounts.find(a => a.index === j.account);
  const state: Record<string, string> = { queued: 'Waiting to send', waiting: 'Waiting', signing: 'Signing', pending: 'Sending…', success: 'Done ✓', failed: 'Didn’t work', cancelled: 'Cancelled' };
  const meta = h('div', { class: 'meta t-tiny c-hint' },
    h('span', { class: 'chip ' + (j.status === 'success' ? 'player' : j.status === 'failed' ? 'enemy' : j.status === 'waiting' || j.status === 'queued' ? 'warn' : '') }, state[j.status]),
    j.waitReason && (j.status === 'waiting' || j.status === 'queued') ? h('span', null, j.waitReason) : null,
    acct ? h('span', null, acct.label) : null,
    j.lane === 'action' ? h('span', { class: 'c-warn' }, `⚡${j.chargeCost ?? '?'}`) : null,
    work ? h('span', { class: 'x-only' }, j.source+' · '+j.label) : j.source !== 'you' ? h('span', { class: 'c-secondary' }, j.source) : null,
    j.height ? h('span', { class: 'x-only' }, `#${formatInt(j.height)}`) : null,
    h('span', null, ago(Date.now() - j.updatedAt)));
  const acts = h('div', { class: 'acts' });
  // Each control is keyed to its move (data-k), so a repaint puts the cursor back on THIS move's
  // button, never on whichever move now sits in the same place (src/ui/keepFocus.ts).
  const k = (what: string) => `job:${j.id}:${what}`;
  if (j.status === 'queued' || j.status === 'waiting') {
    if (!compact) { acts.append(h('button', { class: 'btn ghost mini', title: 'Earlier', 'aria-label': 'Earlier', 'data-k': k('up'), onclick: () => txq.move(j.id, -1) || toast(storageError,'warn') }, '↑'), h('button', { class: 'btn ghost mini', title: 'Later', 'aria-label': 'Later', 'data-k': k('down'), onclick: () => txq.move(j.id, 1) || toast(storageError,'warn') }, '↓')); }
    acts.append(h('button', { class: 'btn ghost mini', title: 'Cancel', 'aria-label': `Cancel ${label}`, 'data-k': k('cancel'), onclick: () => {
      if (txq.cancel(j.id)) audio.play('deny');
      else toast('Couldn’t cancel. Check your orders.','warn');
    } }, '×'));
  }
  // A send that may have landed is never offered again; neither is one prepared for an older chain.
  if (j.status === 'failed' && j.unknown) acts.append(h('span', { class: 'chip warn', title: 'It may have landed: check your balances before doing it again. It is kept here as a record.' }, '?'));
  else if ((j.status === 'failed' || j.status === 'cancelled') && txq.canRetry(j)) acts.append(h('button', { class: 'btn ghost mini', title: 'Try again', 'aria-label': `Try ${label} again`, 'data-k': k('retry'), onclick: () => { if (txq.retry(j.id)) audio.play('select'); else toast(storageError,'warn'); } }, '↻'));
  return h('div', { class: `job ${j.status}` },
    h('i', { class: 'ic' }),
    h('div', { class: 'col', style: 'gap:3px; min-width:0' },
      h('div', { class: 't-body', style: 'font-size:13px; overflow-wrap:anywhere' }, label),
      meta,
      j.error && j.status === 'failed' ? h('div', { class: 'err' }, j.error) : null,
      j.hash ? h('div', { class: 'hash x-only', title: 'Copy tx hash', onclick: () => copyText(j.hash!, 'Hash copied') }, j.hash.slice(0, 16) + '…') : null),
    acts);
}

export function taskRow(t: PowTask): HTMLElement {
  const label = workLabel(t, wallet.accounts);
  // Eight cells, four zero bits each: lit is the best score in hand, outlined is what the chain asks
  // (a timed job before its gate: what it will ask when it opens).
  const need = Math.min(OPENING_BITS, pow.required(t)), best = pow.bits(t), solved = pow.solved(t);
  const cells = Math.ceil(need / 4);
  const zeros = h('div', { class: 'zeros', title: `best score ${best} zero bits · the chain asks for ${need}` },
    ...Array.from({ length: cells }, (_, i) => h('i', { class: (solved || i < Math.floor(best / 4) ? 'got' : '') + ' need' })));
  const next = live.height + 1;
  const opensIn = t.work ? 0 : pow.blocksUntil(t);
  const left = pow.secondsLeft(t);
  const auto = pow.automatic(t);
  const waits = !!t.holdUntil && live.height < t.holdUntil;
  const heldWhy = t.held === 'checking_shift' ? 'Checking shift' : t.held === 'checking_power' ? 'Checking power' : t.held === 'under_raid' ? 'Clear orbit to finish this step.' : t.held === 'no_ore' ? 'Waiting for ore.' : t.held === 'offline' ? 'Restore power to finish this step.' : t.held ? 'Switch the machine off and on again to restart this step.' : '';
  const eta = solved || t.status !== 'hashing' ? 0 : pow.eta(t, t.rate || pow.rate);
  // In plain words: where the puzzle stands. The card shows the short form (a clock and a time, or
  // a word); the sentence is on hover, and the numbers behind it are expert mode's.
  const plain = t.status === 'done' ? (t.won || !t.error ? 'Done ✓' : t.error) : t.status === 'submitting' ? 'Solved! Sending it now.'
    : heldWhy && solved ? heldWhy
    : waits ? (auto ? `Not accepted yet (see below). Trying again in about ${fmtSecs((t.holdUntil! - live.height) * live.blockTime)}.` : 'Not accepted yet (see below). Waiting for you to finish.')
    : solved ? (!auto ? 'Ready to finish when you are.' : opensIn ? `Solved early! It goes out when the puzzle opens, in about ${fmtSecs(opensIn * live.blockTime)}.` : 'Solved! It goes out with the next block.')
    : t.status === 'hashing' ? 'Your computer is guessing answers…' : opensIn ? `The puzzle opens in about ${fmtSecs(opensIn * live.blockTime)}, then gets easier.` : 'Waiting its turn.';
  const clock = (s: number) => h('span', { class: 'dc-num' }, h('span', { html: icon('clock', 13) }), fmtSecs(s));
  const short = t.status === 'done' || t.status === 'submitting' ? null
    : solved && t.held ? h('span', { class: 'c-warn' }, t.held.startsWith('checking_') ? heldWhy : t.held === 'under_raid' ? 'Raider in the way' : t.held === 'no_ore' ? 'No ore' : t.held === 'offline' ? 'No power' : 'Restart it')
    : waits ? (auto ? clock((t.holdUntil! - live.height) * live.blockTime) : h('span', { class: 'c-warn' }, 'Manual finish'))
    : solved && !opensIn ? (auto ? h('span', { class: 'c-player' }, '✓ Solved') : h('span', { class: 'c-warn' }, 'Manual finish'))
    : opensIn ? clock(opensIn * live.blockTime) : eta && eta < 1e7 ? clock(eta) : null;
  return h('div', { class: `task ${t.status}${solved ? ' ready' : ''}`, title: plain },
    h('div', { class: 'spread' }, h('span', { class: 't-label ' + (t.kind === 'raid' ? 'c-enemy' : 'c-player'), style: 'overflow-wrap:anywhere' }, label),
      h('span', { class: 'chip ' + (t.status === 'hashing' ? 'neutral' : t.status === 'submitting' ? 'player' : t.status === 'done' ? 'player' : '') }, t.status === 'idle' ? (solved ? 'solved' : opensIn ? 'waiting' : 'queued') : t.status === 'hashing' ? 'solving' : t.status === 'submitting' ? 'sending' : t.status)),
    zeros,
    !auto && pow.canFinish(t) ? h('button',{class:'btn mini','aria-label':'Finish · '+label,onclick:()=>{
      if (!document.hidden && wallet.unlocked && !pow.automatic(t)) pow.submit(t);
    }},'Finish') : short ? h('div', { class: 't-tiny c-hint s-only' }, short) : null,
    h('div', { class: 'row t-tiny c-hint wrap x-only' },
      h('span', null, t.label),
      h('span', null, `need ${pow.required(t)} bits`), h('span', null, `best ${best}`),
      t.rate ? h('span', { class: 'c-secondary' }, fmtRate(t.rate)) : null,
      pow.gpu.task === t.id ? h('span', { class: 'chip neutral' }, 'GPU') : null,
      t.workers ? h('span', null, `${t.workers} thr`) : null,
      opensIn ? h('span', null, `opens at #${next + opensIn} (${opensIn} blk, ~${fmtSecs(opensIn * live.blockTime)})`) : null,
      t.work ? h('span', null, `${Number(t.work / 1_000_000n)}M guesses expected`) : null,
      left < Infinity && left > 0 ? h('span', null, `due in ${fmtSecs(left)}`) : null,
      t.held ? h('span', { class: 'c-warn' }, t.held.replace(/_/g, ' ')) : null,
      eta && eta < 1e7 ? h('span', null, `luck ≈ ${fmtSecs(eta)}`) : null),
    t.best ? h('div', { class: 'hash-tape x-only' }, t.best.hash) : null,
    t.error && !t.won ? h('div', { class: 't-tiny c-enemy' }, t.error) : null);
}

export function fmtSecs(s: number) {
  if (s < 90) return `${Math.round(s)}s`;
  if (s < 5400) return `${Math.round(s / 60)}m`;
  if (s < 172800) return `${(s / 3600).toFixed(1)}h`;
  return `${Math.round(s / 86400)}d`;
}

let dock: { el: HTMLElement; open: (tab?: 'queue' | 'work') => void; toggle: () => void } | null = null;

export function opsDock() {
  if (dock) return dock;
  let tab: 'queue' | 'work' = 'queue';
  const body = h('div', { class: 'ops-body scroll' });
  const tabs = h('div', { class: 'ops-tabs' });
  const el = h('div', { class: 'ops-dock panel player', role: 'dialog', 'aria-label': 'Moves in progress' },
    h('div', { class: 'panel-head' }, tabs, h('div', { class: 'row' },
      h('button', { class: 'btn ghost mini', title: 'Open Moves in Progress', onclick: () => { goTo('/ops/queue'); close(); } }, 'See all'),
      h('button', { class: 'btn ghost icon', 'aria-label': 'Close', onclick: () => close() }, '×'))),
    body);
  document.body.appendChild(el);
  const paint = () => {
    if (!el.classList.contains('open')) return;
    tabs.replaceChildren(
      h('button', { class: 'btn' + (tab === 'queue' ? ' active' : ''), title: 'Moves in progress', onclick: () => { tab = 'queue'; paint(); } }, h('span', { html: icon('queue', 14) }), `Moves ${txq.active.length || ''}`),
      h('button', { class: 'btn' + (tab === 'work' ? ' active' : ''), title: 'Proof puzzles', onclick: () => { tab = 'work'; paint(); } }, h('span', { html: icon('hash', 14) }), `Puzzles ${pow.active.length || ''}`));
    if (tab === 'queue') {
      const jobs = txq.display.slice(0, 40);
      body.replaceChildren(...kids(
        wallet.state !== 'unlocked' && txq.active.length ? h('div', { class: 'vault-alert', title: 'The vault is locked: queued moves wait until you unlock it.' }, h('span', { html: icon('lock', 14) }), h('span', { class: 't-tiny' }, 'Vault locked'), h('button', { class: 'btn mini', onclick: () => openVault() }, 'Unlock')) : null,
        ...(jobs.length ? jobs.map((j) => jobRow(j, true)) : [h('div', { class: 'pane-empty', title: 'Every move you make shows up here first.' }, 'No moves yet')]),
        h('div', { class: 'row' }, h('div', { class: 'grow' }), txq.jobs.some((j) => ['success', 'failed', 'cancelled'].includes(j.status)) ? h('button', { class: 'btn ghost mini', title: 'Clear finished moves', onclick: () => txq.clearDone() || toast(storageError,'warn') }, 'Clear') : null),
      ));
    } else {
      const {enabled}=pow.settings;
      const tasks = [...pow.tasks.values()].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || pow.required(a) - pow.required(b));
      body.replaceChildren(
        h('div', { class: 'spread t-tiny c-hint' },
          h('span', { class: 'row', style: 'gap:10px', title: `${pow.settings.threads} CPU threads${pow.gpu.available ? ' + GPU' : ''}` },
            h('span', { class: 'dc-num' }, h('span', { html: icon('chip', 14) }), `${pow.settings.threads}${pow.gpu.available ? ' + GPU' : ''}`), h('span', { class: 'dc-num' }, h('span', { html: icon('gauge', 14) }), fmtRate(pow.rate))),
          h('button', { class: 'btn ghost mini', onclick: () => { if (!pow.save({ enabled: !enabled })) toast(settingsError,'warn'); paint(); } }, enabled ? 'Pause' : 'Resume')),
        ...(tasks.length ? tasks.slice(0, 20).map(taskRow) : [h('div', { class: 'pane-empty', title: 'Build, mine or raid and your computer starts solving.' }, 'No puzzles')]),
      );
    }
  };
  const close = () => { el.classList.remove('open'); };
  const open = (t?: 'queue' | 'work') => { if (t) tab = t; el.classList.add('open'); paint(); };
  txq.onChange(() => paint());
  let powTimer = 0;
  pow.onChange(() => { if (tab === 'work' && !powTimer) powTimer = window.setTimeout(() => { powTimer = 0; paint(); }, 1000); });
  live.onBlock(() => { if (tab === 'work') paint(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  dock = { el, open, toggle: () => { if (el.classList.contains('open')) close(); else open(); audio.play('select'); } };
  return dock;
}
