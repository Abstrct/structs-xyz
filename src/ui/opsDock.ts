/* The ops dock: a console that slides up over any screen — the transaction queue and the
 * proof-of-work engine, live. The full-page version lives at #/ops; this is the glance. */
import { h, copyText } from '../core/dom';
import { notices, notify } from '../core/notices';
import { audio } from '../core/audio';
import { txq, type TxJob } from '../wallet/queue';
import { pow, type PowTask } from '../pow/pow';
import { OPENING_BITS } from '../pow/work';
import { wallet } from '../wallet/wallet';
import { live } from '../chain/live';
import { ago, formatInt } from '../core/util';
import { openVault } from './vault';
import { goTo } from '../core/nav';
import { icon } from './icons';

export function jobRow(j: TxJob, compact = false): HTMLElement {
  const acct = wallet.account(j.account);
  const state: Record<string, string> = { queued: 'Waiting to send', waiting: 'Waiting', signing: 'Signing', pending: 'Sending…', success: 'Done ✓', failed: 'Didn’t work', cancelled: 'Cancelled' };
  const meta = h('div', { class: 'meta t-tiny c-hint' },
    h('span', { class: 'chip ' + (j.status === 'success' ? 'player' : j.status === 'failed' ? 'enemy' : j.status === 'waiting' || j.status === 'queued' ? 'warn' : '') }, state[j.status]),
    j.waitReason && (j.status === 'waiting' || j.status === 'queued') ? h('span', null, j.waitReason) : null,
    !compact && acct && wallet.accounts.length > 1 ? h('span', null, acct.label) : null,
    j.lane === 'action' ? h('span', { class: 'c-warn' }, `⚡${j.chargeCost ?? '?'}`) : null,
    j.source !== 'you' ? h('span', { class: 'c-secondary' }, j.source) : null,
    j.height ? h('span', { class: 'x-only' }, `#${formatInt(j.height)}`) : null,
    h('span', null, ago(Date.now() - j.updatedAt)));
  const acts = h('div', { class: 'acts' });
  // Each control is keyed to its move (data-k), so a repaint puts the cursor back on THIS move's
  // button, never on whichever move now sits in the same place (src/ui/keepFocus.ts).
  const k = (what: string) => `job:${j.id}:${what}`;
  if (j.status === 'queued' || j.status === 'waiting') {
    if (!compact) { acts.append(h('button', { class: 'btn ghost mini', title: 'Earlier', 'aria-label': 'Earlier', 'data-k': k('up'), onclick: () => txq.move(j.id, -1) }, '↑'), h('button', { class: 'btn ghost mini', title: 'Later', 'aria-label': 'Later', 'data-k': k('down'), onclick: () => txq.move(j.id, 1) }, '↓')); }
    acts.append(h('button', { class: 'btn ghost mini', title: 'Cancel', 'aria-label': `Cancel ${j.label}`, 'data-k': k('cancel'), onclick: () => { txq.cancel(j.id); audio.play('deny'); } }, '×'));
  }
  // A send that may have landed is never offered again; neither is one prepared for an older chain.
  if (j.status === 'failed' && j.unknown) acts.append(h('span', { class: 'chip warn', title: 'It may have landed: check your balances before doing it again. It is kept here as a record.' }, '?'));
  else if ((j.status === 'failed' || j.status === 'cancelled') && txq.canRetry(j)) acts.append(h('button', { class: 'btn ghost mini', title: 'Try again', 'aria-label': `Try ${j.label} again`, 'data-k': k('retry'), onclick: () => { txq.retry(j.id); audio.play('select'); } }, '↻'));
  return h('div', { class: `job ${j.status}` },
    h('i', { class: 'ic' }),
    h('div', { class: 'col', style: 'gap:3px; min-width:0' },
      h('div', { class: 't-body', style: 'font-size:13px' }, j.label),
      meta,
      j.error && j.status === 'failed' ? h('div', { class: 'err' }, j.error) : null,
      j.hash ? h('div', { class: 'hash x-only', title: 'Copy tx hash', onclick: () => copyText(j.hash!, 'Hash copied') }, j.hash.slice(0, 16) + '…') : null),
    acts);
}

export function taskRow(t: PowTask): HTMLElement {
  // Eight cells, four zero bits each: lit is the best score in hand, outlined is what the chain asks
  // (a timed job before its gate: what it will ask when it opens).
  const need = Math.min(OPENING_BITS, pow.required(t)), best = pow.bits(t), solved = pow.solved(t);
  const cells = Math.ceil(need / 4);
  const zeros = h('div', { class: 'zeros', title: `best score ${best} zero bits · the chain asks for ${need}` },
    ...Array.from({ length: cells }, (_, i) => h('i', { class: (solved || i < Math.floor(best / 4) ? 'got' : '') + ' need' })));
  const next = live.height + 1;
  const opensIn = t.work ? 0 : pow.blocksUntil(t);
  const left = pow.secondsLeft(t);
  const waits = !!t.holdUntil && live.height < t.holdUntil;
  const heldWhy = t.held === 'under_raid' ? 'A raider is at your planet: the answer is kept and goes out once they are gone.' : t.held === 'no_ore' ? 'No ore for this step right now: the answer is kept until there is some.' : t.held === 'offline' ? 'You are out of power, so the chain can’t take this. The answer is kept and goes out once the power is back.' : t.held ? 'The chain can’t take this step: switch the machine off and on again.' : '';
  const eta = solved || t.status !== 'hashing' ? 0 : pow.eta(t, t.rate || pow.rate);
  // In plain words: where the puzzle stands. The card shows the short form (a clock and a time, or
  // a word); the sentence is on hover, and the numbers behind it are expert mode's.
  const plain = t.status === 'done' ? (t.won || !t.error ? 'Done ✓' : t.error) : t.status === 'submitting' ? 'Solved! Sending it now.'
    : heldWhy && solved ? heldWhy
    : waits ? (pow.settings.autoSubmit ? `Not accepted yet (see below). Trying again in about ${fmtSecs((t.holdUntil! - live.height) * live.blockTime)}.` : 'Not accepted yet (see below). Auto-submit is off, so it waits for you.')
    : solved ? (!pow.settings.autoSubmit ? 'Solved, but auto-submit is off: switch it on in the Proof Engine.' : opensIn ? `Solved early! It goes out when the puzzle opens, in about ${fmtSecs(opensIn * live.blockTime)}.` : 'Solved! It goes out with the next block.')
    : t.status === 'hashing' ? 'Your computer is guessing answers…' : opensIn ? `The puzzle opens in about ${fmtSecs(opensIn * live.blockTime)}, then gets easier.` : 'Waiting its turn.';
  const clock = (s: number) => h('span', { class: 'dc-num' }, h('span', { html: icon('clock', 13) }), fmtSecs(s));
  const short = t.status === 'done' || t.status === 'submitting' ? null
    : solved && t.held ? h('span', { class: 'c-warn' }, t.held === 'under_raid' ? 'Raider in the way' : t.held === 'no_ore' ? 'No ore' : t.held === 'offline' ? 'No power' : 'Restart it')
    : waits ? (pow.settings.autoSubmit ? clock((t.holdUntil! - live.height) * live.blockTime) : h('span', { class: 'c-warn' }, 'Auto-submit off'))
    : solved && !opensIn ? (pow.settings.autoSubmit ? h('span', { class: 'c-player' }, '✓ Solved') : h('span', { class: 'c-warn' }, 'Auto-submit off'))
    : opensIn ? clock(opensIn * live.blockTime) : eta && eta < 1e7 ? clock(eta) : null;
  return h('div', { class: `task ${t.status}${solved ? ' ready' : ''}`, title: plain },
    h('div', { class: 'spread' }, h('span', { class: 't-label ' + (t.kind === 'raid' ? 'c-enemy' : 'c-player') }, t.label),
      h('span', { class: 'chip ' + (t.status === 'hashing' ? 'neutral' : t.status === 'submitting' ? 'player' : t.status === 'done' ? 'player' : '') }, t.status === 'idle' ? (solved ? 'solved' : opensIn ? 'waiting' : 'queued') : t.status === 'hashing' ? 'solving' : t.status === 'submitting' ? 'sending' : t.status)),
    zeros,
    short ? h('div', { class: 't-tiny c-hint s-only' }, short) : null,
    h('div', { class: 'row t-tiny c-hint wrap x-only' },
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

/** Hashes per second, in the unit that reads best. */
export function fmtRate(r: number): string { return r >= 1e9 ? `${(r / 1e9).toFixed(2)} GH/s` : r >= 1e6 ? `${(r / 1e6).toFixed(2)} MH/s` : `${Math.round(r / 1e3)} kH/s`; }

/** Children without the gaps (replaceChildren would print "null"). */
export function kids(...xs: (Node | null | undefined | false)[]): Node[] { return xs.filter((x): x is Node => !!x); }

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
      const jobs = [...txq.jobs].reverse().slice(0, 40);
      body.replaceChildren(...kids(
        wallet.state !== 'unlocked' && txq.active.length ? h('div', { class: 'vault-alert', title: 'The vault is locked: queued moves wait until you unlock it.' }, h('span', { html: icon('lock', 14) }), h('span', { class: 't-tiny' }, 'Vault locked'), h('button', { class: 'btn mini', onclick: () => openVault() }, 'Unlock')) : null,
        ...(jobs.length ? jobs.map((j) => jobRow(j, true)) : [h('div', { class: 'pane-empty', title: 'Every move you make shows up here first.' }, 'No moves yet')]),
        h('div', { class: 'row' }, h('div', { class: 'grow' }), txq.jobs.some((j) => ['success', 'failed', 'cancelled'].includes(j.status)) ? h('button', { class: 'btn ghost mini', title: 'Clear finished moves', onclick: () => txq.clearDone() }, 'Clear') : null),
      ));
    } else {
      const tasks = [...pow.tasks.values()].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || pow.required(a) - pow.required(b));
      body.replaceChildren(
        h('div', { class: 'spread t-tiny c-hint' },
          h('span', { class: 'row', style: 'gap:10px', title: `${pow.settings.threads} CPU threads${pow.gpu.available ? ' + GPU' : ''}` },
            h('span', { class: 'dc-num' }, h('span', { html: icon('chip', 14) }), `${pow.settings.threads}${pow.gpu.available ? ' + GPU' : ''}`), h('span', { class: 'dc-num' }, h('span', { html: icon('gauge', 14) }), fmtRate(pow.rate))),
          h('button', { class: 'btn ghost mini', onclick: () => { pow.save({ enabled: !pow.settings.enabled }); paint(); } }, pow.settings.enabled ? 'Pause' : 'Resume')),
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

// History keeps only the outcome and a read-only destination. The signed
// job, detailed error and any retry controls stay in the queue.
const queue = { label: 'Queue', run: () => opsDock().open('queue') };
function receipt(text: string, hash?: string, attention = false) {
  const action = hash && /^[a-f0-9]{64}$/i.test(hash) ? { label: 'Replay', run: () => goTo('/combat/' + hash) } : queue;
  notify({ source: 'Orders', level: attention ? 'attention' : 'update', text, action });
}

/** One receipt for each landed or failed job, even when several settle together. */
let narrated = false;
export function narrateJobs() {
  if (narrated) return;
  narrated = true;
  let lastSound = 0;
  const audible = () => {
    if (notices.quiet || Date.now() - lastSound < 1500) return false;
    lastSound = Date.now();
    return true;
  };
  txq.onSettled((j) => {
    if (j.status !== 'failed' && j.status !== 'success') return;
    const action = j.source === 'pow' ? j.label.replace(/ · proof.*$/, '').replace(/ 5-\d+$/, '') : j.label;
    if (j.status === 'failed') {
      if (audible()) audio.play('deny', 0.6);
      return receipt((j.unknown ? 'Outcome unknown · ' : 'Order failed · ') + action, undefined, true);
    }
    const ev = j.events || [];
    const get = (type: string) => ev.filter((e) => e.type === type).map((e) => {
      // A typed event's attribute is its one field (…Detail); some payloads arrive still wrapped.
      const d = (e.data || {}) as Record<string, any>;
      const k = Object.keys(d);
      const inner = d[k[0]];
      return (k.length === 1 && /Detail$/.test(k[0]) && inner && typeof inner === 'object' && !Array.isArray(inner) ? inner : d) as Record<string, any>;
    });
    const attacks = get('EventAttack');
    if (attacks.length) {
      const shots = attacks.flatMap((a) => a.eventAttackShotDetail || []);
      const kills = shots.filter((x: any) => x.targetDestroyed).length;
      const dmg = shots.reduce((n: number, x: any) => n + Number(x.damage || 0), 0);
      const evaded = shots.filter((x: any) => x.evaded || x.evadedByPlanetaryDefenses).length;
      const lost = attacks.some((a) => a.recoilDamageDestroyedAttacker || a.planetaryDefenseCannonDamageDestroyedAttacker) || shots.some((x: any) => x.targetCounterDestroyedAttacker || x.postDestructionDamageDestroyedAttacker);
      if (audible()) audio.play(kills ? 'explosion' : dmg ? 'impact' : 'evade', 0.45);
      return receipt(`${kills ? `${kills} destroyed · ` : ''}${dmg} damage${evaded ? ` · ${evaded} evaded` : ''}${lost ? ' · your struct fell' : ''}`, j.hash, lost);
    }
    const raid = get('EventRaid')[0];
    if (raid && (raid.status === 'raidSuccessful' || String(raid.status) === '3')) {
      const seized = get('EventOreTheft').reduce((n, x) => n + Number(x.amount || 0), 0);
      if (audible()) audio.stinger('alpha', 0.65);
      return receipt(`Raid successful · ${seized} ore seized`);
    }
    const mined = get('EventOreMine')[0];
    const refined = get('EventAlphaRefine')[0];
    if (mined || refined) {
      if (audible()) audio.play('charge', 0.5);
      return receipt(mined ? `+${mined.amount} ore mined · Refine before raiders arrive` : `+${refined.amount} alpha refined`);
    }
    // A daily step that paid nothing yet: say how far the run has got (the last step's ore or alpha is above).
    const step = get('EventProduction').find((x) => x.action === 'credited');
    if (step && !step.payout) {
      const v = step.production || {}, mine = Number(v.kind) === 1;
      return receipt(`${mine ? 'Mining' : 'Refining'} step ${step.creditedStep}/${v.required} done. Switch on again after midnight UTC.`);
    }
    const hash = get('EventHashSuccess')[0];
    // A finished rig comes up switched off (v0.24): its first step waits for the player.
    if (hash?.category === 'build') {
      if (audible()) audio.play('shield', 0.5);
      const label = action.replace(/\bBuild /, '');
      return receipt(label + (/Ore (Extractor|Refinery)\b/.test(label) ? ' built · Switch on for today’s step' : ' built'));
    }
    receipt((j.source === 'pow' ? 'Finished · ' : 'Confirmed · ') + action);
  });
}
