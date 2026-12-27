import { h } from '../../core/dom';
import { formatPower } from '../../core/util';
import { typeOf, type Ambit } from '../../data/catalogue';
import { validDepot } from '../../game/depotId';
import { empire } from '../../game/empire';
import { DEFAULT_GUILD } from '../../guild/directory';
import type { Depot, Listing } from '../economy/depotData';
import { action, buttons, label, note, symbol } from './kit';
import { portrait } from './portrait';
import { share } from './reports';

interface Check { yard: Depot; before?: Depot; at: number; stale?: boolean }

// A block has only one answer per yard. The adapter normalizes both
// representations and rejects duplicate types before comparison.
function agrees(a: Depot, b: Depot) {
  return a.vault === b.vault && a.supply === b.supply && a.draw === b.draw &&
    a.powered === b.powered && a.closing === b.closing && a.rows.length === b.rows.length &&
    a.rows.every(r => b.rows.some(s => s.typeId === r.typeId && s.stock === r.stock && s.maximum === r.maximum &&
      s.ask === r.ask && s.bid === r.bid && s.sell === r.sell && s.take === r.take));
}

/** A public observation stays at this workbench. Never attach prices to a
 * report, reserve a ship or treat a depot fill as an account quote. */
export function supplyDesk(current: () => boolean, depot?: string) {
  const recent = new Map<string, Check>();
  const input = h('input', { class: 'input', autocomplete: 'off', spellcheck: false,
    'aria-label': 'Depot ID', 'data-k': 'gw-depot-id', placeholder: 'Depot ID' });
  input.value = depot || '12-' + (empire.commander?.guildId || DEFAULT_GUILD).slice(2);
  const result = h('div', { class: 'gw-supply-result', role: 'status' });
  const check = h('button', { type: 'submit', class: 'gw-btn', 'data-k': 'gw-supply' }, 'Check supply');
  const form = h('form', { class: 'gw-lookup' }, input, check);
  const otherYards = buttons();
  const panel = h('details', { class: 'gw-entry gw-supply', open: !!depot },
    h('summary', { 'data-k': 'gw-supply-open' }, symbol('market'), h('span', null, 'Depot supply')), form, otherYards, result);
  const id = () => input.value.trim();
  let pending: AbortController | undefined;
  let timer = 0, reason = '';
  let render = () => {};
  function cancel() {
    clearTimeout(timer);
    pending?.abort();
    pending = undefined;
    check.removeAttribute('aria-disabled');
  }
  function pause() {
    if (pending && !reason) reason = 'Check cancelled. Try again when ready.';
    cancel();
    for (const seen of recent.values()) if (document.hidden || seen.yard.id === id()) seen.stale = true;
    const focused = result.contains(document.activeElement);
    const listing = '[data-k=gw-listing]';
    const restore = document.activeElement?.matches(listing);
    render();
    if (focused) {
      const target = restore ? result.querySelector<HTMLElement>(listing) : null;
      (target || check).focus({ preventScroll: document.hidden });
    }
  }
  function edit() {
    cancel();
    reason = '';
    otherYards.replaceChildren(...[...recent.keys()].filter(key => key !== id()).map(key =>
      action('Recall ' + key, 'recent-' + key, () => {
        input.value = key;
        edit();
        check.focus();
      })));
    render();
  }
  input.oninput = edit;
  panel.ontoggle = () => { if (!panel.open && pending) pause(); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (pending || !panel.open || !current()) return;
    const key = id(), seen = recent.get(key);
    cancel();
    const job = pending = new AbortController();
    check.setAttribute('aria-disabled', 'true');
    timer = window.setTimeout(() => { reason = 'Timed out. Try again.'; pause(); }, 12000);
    reason = '';
    if (seen) seen.stale = true;
    render();
    try {
      if (!validDepot(key)) { reason = 'Enter a depot ID like 12-5.'; return; }
      const { supplyAt } = await import('../economy/depotData');
      if (!panel.isConnected || !panel.open || !current() || pending !== job) return;
      const yard = await supplyAt(key, job.signal);
      if (pending !== job || !current() || !panel.isConnected || !panel.open || key !== id()) return;
      if (seen && yard.height < seen.yard.height) { reason = 'Older block ignored.'; return; }
      if (seen && yard.height === seen.yard.height && !agrees(yard, seen.yard)) {
        reason = 'Conflicting reports for one block. Recheck shortly.';
        return;
      }
      recent.delete(key);
      if (recent.size === 3) recent.delete(recent.keys().next().value!);
      recent.set(key, { yard, before: seen?.yard.height === yard.height ? seen.before : seen?.yard, at: Date.now() });
    } catch {
      if (pending === job) reason = 'Cannot verify this depot. Check its ID and try again.';
    } finally {
      if (pending === job) {
        if (reason) { cancel(); render(); }
        else edit();
      }
    }
  };
  function select(hull: number, layer: Ambit, others: number[], swap: (id: number) => void, listing: (id: string) => HTMLElement) {
    cancel();
    reason = '';
    render = () => {
      const seen = recent.get(id());
      result.replaceChildren(pending ? note('Checking supply…') : reason ? note(reason, true) :
        note(seen ? 'Snapshot only. Get a fresh quote at the depot.' : 'Enter a depot ID to check both sides of the market.'));
      check.textContent = seen ? 'Recheck' : 'Check supply';
      if (!seen) { delete result.dataset.stale; return; }
      const { yard, before, at } = seen;
      const age = Date.now() - at, stale = seen.stale || age < 0 || age >= 30000;
      result.dataset.stale = String(stale);
      if (!stale) timer = window.setTimeout(pause, 30000 - age);
      const find = (d: Depot) => d.rows.find(r => r.typeId === hull);
      const row = find(yard), last = before && find(before);
      const state = yard.closing ? 'Closing' : yard.powered ? 'Powered' : 'Offline';
      result.append(label((stale ? 'Past check · ' : '') + state + ' · Guild ' + yard.guildId),
        note('#' + yard.height + ' · ' + new Date(at).toISOString().slice(11, 19) + ' UTC · ' + yard.denom),
        h('div', { class: 'gw-row' }, h('strong', null, typeOf(hull).type, row ? ' · Stock ' + row.stock + ' / ' + row.maximum : ' · No listing'),
          row && h('progress', { max: Number(row.maximum || 1n), value: Number(row.stock), 'aria-label': 'Stock vs intake limit',
            'aria-valuetext': row.stock + ' of ' + row.maximum })));
      if (row) {
        if (row.stock > row.maximum) result.append(note('Stock exceeds the new intake limit.'));
        else if (!stale && yard.powered && !row.take) result.append(note(row.stock === row.maximum && row.maximum
          ? 'Depot full. No room for deliveries.' : 'No open bid. Check again before building.', true));
        const side = (offer: string, fill: bigint, price: bigint, empty: string) =>
          h('section', null, h('b', null, offer + ' · ' + fill), price ? price + ' each' : empty);
        result.append(h('div', { class: 'gw-rounds' }, side('For sale', row.sell, row.ask, 'No ask'), side('Wanted', row.take, row.bid, 'No bid')));
        if (last && before) {
          const change = (key: keyof Omit<Listing, 'typeId'>, text: string) => {
            const n = row[key] - last[key];
            return n && text + ' ' + (n > 0n ? '+' : '') + n;
          };
          const changes = [change('stock', 'Stock'), change('maximum', 'Limit'), change('sell', 'For sale'), change('take', 'Wanted'),
            change('ask', 'Ask'), change('bid', 'Bid')].filter(Boolean);
          result.append(note('Since #' + before.height + ' · ' + (changes.join(' · ') || 'Unchanged')));
        }
      }
      const fresh = () => {
        const elapsed = Date.now() - at;
        if (elapsed < 0 || elapsed >= 30000) { pause(); return false; }
        return result.isConnected && !seen.stale && id() === yard.id && current();
      };
      const alternatives = stale ? [] : others.flatMap(n => {
        const available = yard.rows.find(r => r.typeId === n)?.sell;
        if (!available) return [];
        const t = typeOf(n);
        const replace = action('Use ' + t.type + ' · ' + formatPower(t.buildDraw) + ' · ' + available + ' for sale', 'source-' + n, () => {
          if (fresh()) swap(n);
        });
        replace.prepend(portrait(n));
        return [replace];
      });
      const request = !stale && !!row?.take && action('Request escort', 'request', () => {
        if (!request || !request.isConnected || !fresh()) return;
        // Only the design and yard leave the workbench, even when the
        // pilot started with a live sighting or someone else's briefing.
        const send = share({ role: 'maker', hull, layer, depot: yard.id, at: Date.now() });
        request.remove();
        result.append(note('Request ' + typeOf(hull).type + ' at ' + yard.id +
          '. Shares hull, layer, depot and time. No planet, price or reservation.'), send);
        send.querySelector('button')?.focus();
      });
      result.append(buttons(!!row && listing(yard.id), request, ...alternatives));
    };
    render();
    return panel;
  }
  return { select, cancel, pause };
}
