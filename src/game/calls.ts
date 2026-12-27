import type { Entry, Operation } from './campaign';

/** Requests are answered by the requested station at the requested world.
 * Other replies still belong in the story. Two shifts can answer in parallel. */
export function answers(op: Operation, call: Entry): Entry[] {
  return op.entries.filter(e => e.parent === call.id && e.role === call.request && e.world === call.world);
}

export function openCalls(op: Operation): Entry[] {
  return op.closed ? [] : op.entries.filter(e => e.request && !answers(op, e).length).reverse();
}

/** Trace a particular thread without treating nearby events or matching names
 * as evidence. Follow a real reply back to the root, then follow its newest
 * branch forward. A different reply can be selected at any fork. */
export function thread(op: Operation, focus: Entry) {
  const seen = new Set([focus.id]);
  const path = [focus];
  const lookup = new Map(op.entries.map(e => [e.id, e]));
  let p = focus;
  while (p.parent && lookup.has(p.parent) && !seen.has(p.parent)) {
    p = lookup.get(p.parent)!;
    path.unshift(p);
    seen.add(p.id);
  }
  let newest = focus;
  for (;;) {
    const replies = op.entries.filter(e => e.parent === newest.id && !seen.has(e.id));
    const next = replies.at(-1);
    if (!next) break;
    seen.add(next.id);
    path.push(next);
    newest = next;
  }
  return path;
}
