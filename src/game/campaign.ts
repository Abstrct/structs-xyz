/** A War Table is a player-authored story. Names, events and attributions
 * are claims, never identity, authority, proof of a raid or instructions. */
import { AMBITS, type Ambit } from '../data/catalogue';
import { validId } from './depotId';
import { challengePath, MAX_TURN_CODE, turnPath } from './turnLinks';
import { pack, unpack, type Brief } from './watch/brief';

export type Station = 'scout' | 'maker' | 'captain' | 'pilot';
export type Entry = {
  id: string; at: number; author: string; role: Station; world: string; note: string;
  parent?: string; brief?: string; turn?: string; choice?: number;
  call?: 'hold' | 'review'; hull?: number; layer?: Ambit; attack?: string;
  /** Ask the specified station for a reply on this world. */
  request?: Station;
  /** Optional acknowledgement by the replying player. */
  effect?: 'changed' | 'confirmed' | 'tested';
};
export type Operation = {
  id: string; title: string; goal: string; emblem: number; at: number;
  world: string; entries: Entry[]; closed?: boolean;
};

export const MAX_TITLE = 48, MAX_GOAL = 160, MAX_AUTHOR = 36, MAX_NOTE = 240;
export const MAX_ENTRIES = 48, MAX_CODE = 48 * 1024, MAX_LIBRARY = 24;
const prefix = '#op=';
const validKey = (id: unknown) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,36}$/.test(id);
const validTime = (at: number) => Number.isSafeInteger(at) && at > 0 && at <= Date.now() + 300_000;
const validWorld = (world: string) => validId(world, '2-') ||
  (typeof world === 'string' && /^sim-[1-9]\d{0,5}$/.test(world));
const byId = (a: { id: string }, b: { id: string }) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

function base64(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function uid() {
  return base64(crypto.getRandomValues(new Uint8Array(12)));
}

function check(ok: unknown, why = 'Check the campaign data and try again.'): asserts ok {
  if (!ok) throw Error(why);
}

function label(input: string, max: number, field: string, optional = false) {
  check(typeof input === 'string' && input.length <= MAX_CODE);
  const value = input.normalize('NFC').replace(/\s+/gu, ' ').trim();
  if (optional && !value) return '';
  check(/[^\s\p{Cf}\p{M}]/u.test(value) && !/[\p{Cc}\p{Cs}\p{Bidi_Control}<>]/u.test(value),
    'Use plain text for the ' + field + '.');
  check([...value].length <= max, 'Keep the ' + field + ' to ' + max + ' characters.');
  return value;
}

type Attachments = { reports: Map<string, Brief>; turns: Set<string> };

function cleanEntry(e: Entry, sim: boolean, checked: Attachments): Entry {
  check(e && validKey(e.id) && validTime(e.at));
  const { id, at, role, world, parent, brief, turn, choice, call, hull, layer, attack } = e;
  check(validWorld(world) && world.startsWith('sim-') === sim, 'Keep exercises and network planets separate.');
  check(['scout', 'maker', 'captain', 'pilot'].includes(role));
  const author = label(e.author, MAX_AUTHOR, 'callsign');
  const note = label(e.note, MAX_NOTE, 'dispatch', true);
  const out: Entry = { id, at, author, role, world, note };
  if (parent !== undefined) {
    check(validKey(parent));
    out.parent = parent;
  }
  if (brief !== undefined) {
    check(!sim && typeof brief === 'string');
    let report = checked.reports.get(brief);
    if (!report) {
      const parsed = unpack(brief);
      check(parsed && pack(parsed) === brief, 'Choose a valid Guild Watch report.');
      report = parsed;
      checked.reports.set(brief, report);
    }
    check(report.role === role, 'Choose a Guild Watch report for this station.');
    check(!report.sight || report.sight.target.planetId === world, 'Choose a report from this planet.');
    if (report.role === 'maker') {
      check(!report.depot, 'Keep depot orders separate from planet reports.');
      check(hull === undefined || (hull === report.hull && layer === report.layer));
    }
    if (report.role === 'captain') check(call === undefined || call === report.call);
    out.brief = brief;
  }
  if (turn !== undefined) {
    if (!checked.turns.has(turn)) {
      check(typeof turn === 'string' && turn.length <= MAX_TURN_CODE &&
        challengePath(turnPath(turn), '/') === turnPath(turn), 'Check the Turning Point link.');
      checked.turns.add(turn);
    }
    out.turn = turn;
  }
  if (choice !== undefined) {
    check(!!turn && [0, 1, 2].includes(choice));
    out.choice = choice;
  }
  if (call !== undefined) {
    check(role === 'captain' && (call === 'hold' || call === 'review'));
    out.call = call;
  }
  if (hull !== undefined || layer !== undefined) {
    check(role === 'maker' && hull !== undefined && Number.isInteger(hull) && hull >= 2 && hull <= 13 &&
      layer !== undefined && AMBITS.includes(layer), 'Choose a hull and a layer.');
    out.hull = hull;
    out.layer = layer;
  }
  if (attack !== undefined) {
    check(!sim && typeof attack === 'string' && attack.startsWith('/combat/') &&
      challengePath(attack, '/') === attack, 'Choose a recorded attack.');
    out.attack = attack;
  }
  if (e.request !== undefined) {
    check(['scout', 'maker', 'captain', 'pilot'].includes(e.request));
    check(note, 'Tell the next shift what you need.');
    out.request = e.request;
  }
  if (e.effect !== undefined) {
    check(parent && ['changed', 'confirmed', 'tested'].includes(e.effect), 'Choose a report to acknowledge.');
    out.effect = e.effect;
  }
  check(note || brief || turn || call || hull || attack, 'Add a dispatch or attach a report.');
  return out;
}

function clean(op: Operation): Operation {
  check(op && validKey(op.id) && validTime(op.at) && validWorld(op.world), 'Check the campaign and its starting planet.');
  check(Number.isInteger(op.emblem) && op.emblem >= 0 && op.emblem <= 31);
  check(op.closed === undefined || typeof op.closed === 'boolean');
  check(Array.isArray(op.entries) && op.entries.length <= MAX_ENTRIES, 'This campaign holds up to ' + MAX_ENTRIES + ' dispatches.');
  const title = label(op.title, MAX_TITLE, 'campaign name');
  const goal = label(op.goal, MAX_GOAL, 'objective');
  const checked: Attachments = { reports: new Map(), turns: new Set() };
  const entries = op.entries.map(e => cleanEntry(e, op.world.startsWith('sim-'), checked))
    .sort((a, b) => a.at - b.at || byId(a, b));
  const byKey = new Map(entries.map(e => [e.id, e]));
  check(byKey.size === entries.length, 'Two dispatches have the same ID.');
  for (const entry of entries) {
    let link = entry.parent, hops = 0;
    while (link) {
      check(byKey.has(link) && ++hops < entries.length, 'Check the chain of replies.');
      link = byKey.get(link)?.parent;
    }
  }
  return { id: op.id, title, goal, emblem: op.emblem, at: op.at, world: op.world, entries, ...(op.closed ? { closed: true } : {}) };
}

// One copy of each attachment, even when a whole squad answers the same
// challenge. No compression, external references or unbounded expansion.
function snapshot(op: Operation) {
  const items: string[] = [];
  function ref(value?: string) {
    if (!value) return null;
    const found = items.indexOf(value);
    return found < 0 ? items.push(value) - 1 : found;
  }
  const rows = op.entries.map(e => {
    const row = [e.id, e.at, e.author, e.role, e.world, e.note, e.parent, ref(e.brief),
      ref(e.turn), e.choice, e.call, e.hull, e.layer, ref(e.attack), e.request, e.effect];
    while (row.at(-1) == null) row.pop();
    return row;
  });
  const data = [1, op.id, op.title, op.goal, op.emblem, op.at, op.world, op.closed ? 1 : 0, items, rows];
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  check(prefix.length + Math.ceil(bytes.length * 4 / 3) <= MAX_CODE, 'This snapshot is too large. Start a new chapter for more dispatches.');
  return { data, bytes };
}

function restore(data: unknown) {
  check(Array.isArray(data) && data.length === 10 && data[0] === 1);
  const [, id, title, goal, emblem, at, world, closed, items, rows] = data;
  check(Array.isArray(items) && items.length <= MAX_ENTRIES * 3 && items.every(s => typeof s === 'string'));
  check(Array.isArray(rows) && rows.length <= MAX_ENTRIES);
  function deref(i: unknown) {
    if (i == null) return;
    check(typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < items.length);
    return items[i] as string;
  }
  const entries = rows.map(row => {
    check(Array.isArray(row) && row.length >= 6 && row.length <= 16);
    const [id, at, author, role, world, note, parent, brief, turn, choice, call, hull, layer, attack, request, effect] = row;
    return { id, at, author, role, world, note, parent: parent ?? undefined, brief: deref(brief),
      turn: deref(turn), choice: choice ?? undefined, call: call ?? undefined,
      hull: hull ?? undefined, layer: layer ?? undefined, attack: deref(attack), request: request ?? undefined, effect: effect ?? undefined };
  });
  return clean({ id, title, goal, emblem, at, world, closed: closed === 1, entries });
}

export function encodeOp(op: Operation) {
  return prefix + base64(snapshot(clean(op)).bytes);
}

export function decodeOp(hash: string): Operation | null {
  if (typeof hash !== 'string' || hash.length > MAX_CODE || !/^#op=[\w-]+$/.test(hash)) return null;
  try {
    const raw = atob(hash.slice(prefix.length).replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const op = restore(JSON.parse(json));
    // Reject noncanonical payloads, including unused items, trailing bytes
    // and fields that the active version would silently drop on re-share.
    return prefix + base64(snapshot(op).bytes) === hash ? op : null;
  } catch { return null; }
}

/** Union two snapshots of the very same campaign. Closing a campaign
 * belongs to the local player, even when importing a more recent chapter. */
export function mergeOps(mine: Operation, theirs: Operation): Operation | null {
  try {
    const a = clean(mine), b = clean(theirs);
    if (a.id !== b.id || a.title !== b.title || a.goal !== b.goal || a.emblem !== b.emblem ||
        a.at !== b.at || a.world !== b.world) return null;
    const all = new Map(a.entries.map(e => [e.id, e]));
    for (const e of b.entries) {
      const existing = all.get(e.id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(e)) return null;
      all.set(e.id, e);
    }
    const merged = clean({ ...a, entries: [...all.values()] });
    snapshot(merged);
    return merged;
  } catch { return null; }
}

export const libraryKey = (scope: string) => 'xyz.campaign.v1:' + scope;
// Only unsaved changes go here. A quota error must not hide a different
// campaign saved by another tab, or erase it when storage becomes available.
const pending = new Map<string, Map<string, Operation | null>>();

function library(scope: string) {
  const key = libraryKey(scope);
  const ops = new Map<string, Operation>();
  let writable = true;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      check(raw.length <= MAX_LIBRARY * MAX_CODE);
      const list: unknown = JSON.parse(raw);
      check(Array.isArray(list) && list.length <= MAX_LIBRARY);
      for (const data of list) {
        try {
          const op = restore(data);
          if (!ops.has(op.id) && JSON.stringify(data) === JSON.stringify(snapshot(op).data)) ops.set(op.id, op);
        } catch { /* One damaged record must not lock the other tables. */ }
      }
    }
  } catch { writable = false; }
  for (const [id, change] of pending.get(key) ?? []) {
    if (!change) { ops.delete(id); continue; }
    const saved = ops.get(id);
    const combined = saved ? mergeOps(change, saved) : change;
    if (!combined) writable = false;
    ops.set(id, combined ?? change);
  }
  return { key, ops, writable };
}

function write(lib: ReturnType<typeof library>, id: string, update: Operation | null) {
  const { key, ops, writable } = lib;
  if (update) ops.set(id, update);
  else ops.delete(id);
  if (writable && ops.size <= MAX_LIBRARY) {
    try {
      if (ops.size) localStorage.setItem(key, JSON.stringify([...ops.values()].map(op => snapshot(op).data)));
      else localStorage.removeItem(key);
      pending.delete(key);
      return 'saved';
    } catch { /* Private browsing or quota exhausted. Keep changes in this tab. */ }
  }
  const changes = pending.get(key) ?? new Map<string, Operation | null>();
  changes.set(id, update);
  pending.set(key, changes);
  return 'memory';
}

const latest = (op: Operation) => Math.max(op.at, op.entries.at(-1)?.at ?? 0);

export function readLibrary(scope: string): Operation[] {
  return [...library(scope).ops.values()].map(op => ({ ...op, entries: op.entries.map(e => ({ ...e })) }))
    .sort((a, b) => latest(b) - latest(a) || byId(a, b));
}

export function saveOp(scope: string, op: Operation): 'saved' | 'memory' | 'full' {
  const next = clean(op);
  snapshot(next);
  const lib = library(scope);
  const prior = lib.ops.get(next.id);
  if (!prior && lib.ops.size >= MAX_LIBRARY) return 'full';
  const combined = prior ? mergeOps(next, prior) : next;
  check(combined, 'This campaign changed. Open the latest copy before saving.');
  return write(lib, next.id, combined);
}

export function removeOp(scope: string, id: string): void {
  if (validKey(id)) write(library(scope), id, null);
}
