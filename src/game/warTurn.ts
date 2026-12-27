import { challengePath, MAX_TURN_CODE, turnPath } from './turnLinks';

/** A local handoff between screens. The order is a zero-based index into
 * openTurn(code). No moves, player identity or outcomes are authoritative. */
export type TurnInvite = {
  code: string;
  op?: string;
  entry?: string;
  choice?: number;
  author?: string;
};

const validId = (id: string) => typeof id === 'string' && /^[\w-]{1,36}$/.test(id);

// Fixed slots keep omitted fields unambiguous, including a choice of zero.
// Bound/validate the envelope here so the router needn't load the simulator.
function pack({ code, op, entry, choice, author }: TurnInvite) {
  if (typeof code !== 'string' || !challengePath(turnPath(code), '/')
    || op !== undefined && !validId(op)
    || entry !== undefined && (!op || !validId(entry))
    || choice !== undefined && ![0, 1, 2].includes(choice)
    || author !== undefined && (typeof author !== 'string' || !author.trim() || [...author].length > 48 ||
      /[\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(author))) return '';
  return [code, op, entry, encodeURIComponent(author ?? ''), choice].join(',');
}

export function playInvite(x: TurnInvite): string {
  const body = pack(x);
  return body && '/turn#crew=' + body;
}

/** The review screen never receives the other player's display name. */
export function answerPath({ code, op, entry, choice }: TurnInvite): string {
  const body = pack({ code, op, entry, choice });
  return body && '/war#reply=' + body;
}

export function readInvite(hash: string): TurnInvite | null {
  if (hash.length > MAX_TURN_CODE + 670 || !/^#(?:crew|reply)=/.test(hash)) return null;
  const body = hash.slice(hash.indexOf('=') + 1);
  const [code, op, entry, name, choice] = body.split(',');
  if (!code || (name && hash.startsWith('#reply='))) return null;
  const x: TurnInvite = { code };
  if (op) x.op = op;
  if (entry) x.entry = entry;
  if (name) {
    try { x.author = decodeURIComponent(name); } catch { return null; }
  }
  if (choice) x.choice = Number(choice);
  return pack(x) === body ? x : null;
}
