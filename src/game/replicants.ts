/* A replicant is a player derived from the vault's phrase. Standing orders
 * and the independent proof engine may both queue work for that player. */
import { wallet } from '../wallet/wallet';
import type { VaultAccount } from '../wallet/vault';
import { txq } from '../wallet/queue';
import { lcd } from '../chain/lcd';
import { live } from '../chain/live';
import { empire } from './empire';
import { explore, joinGuild } from './onboard';
import { safeEach } from '../core/util';
import { leader } from '../core/leader';

export type Role = 'productive' | 'bait' | 'raider';

export interface Doctrine {
  enabled: boolean;
  commanderAutopilot: boolean;
  /** Productive helpers send the excess to the primary player once it exceeds 0.1 alpha. */
  sweepAbove: number;
  /** Empty means return home. */
  rally: string;
  /** Full grant on each new helper only. */
  delegate: boolean;
}

export const LOADOUTS: Record<Role, [number, string[]][]> = {
  productive: [[14, ['land', 'water']], [15, ['land', 'water']], [20, ['land', 'water']]],
  bait: [[14, ['land', 'water']]],
  raider: [[3, ['space']], [5, ['air']], [9, ['land']], [12, ['water']]],
};

const CALLSIGNS = ['Vesper', 'Kestrel', 'Onyx', 'Halcyon', 'Rook', 'Tamsin', 'Cinder', 'Juno', 'Quill', 'Sable', 'Orrin', 'Wren', 'Lyra', 'Basalt', 'Ember', 'Nyx', 'Corvid', 'Talon', 'Mica', 'Ion'];
const KEY = 'structs.doctrine';
const defaults = (): Doctrine => ({ enabled: false, commanderAutopilot: false, sweepAbove: 2, rally: '', delegate: false });

export interface Birth { index: number; name: string; role: Role; steps: string[]; error?: string; done?: boolean; startedAt: number; owner?:string; address?:string }
export type HelperResult = { name: string; ok: boolean; text: string };

export function sameAccount(a: VaultAccount | null, b: VaultAccount) {
  return !!a && a.index === b.index && a.address === b.address && a.playerId === b.playerId && a.role === b.role;
}

/** Bind legacy settings to the vault present on upgrade. A different
 * primary key must never inherit an existing grant, rally or autopilot. */
function preferences(migrate = false) {
  const fallback = { doctrine: defaults(), paused: [] as string[] };
  try {
    const owner = wallet.primary?.address;
    if (!owner) return fallback;
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw) return fallback;
    if (migrate && raw.owner == null) {
      raw.owner = owner;
      localStorage.setItem(KEY, JSON.stringify(raw));
    }
    if (raw.owner !== owner || (raw.paused != null && !Array.isArray(raw.paused))) return fallback;
    const { enabled, commanderAutopilot, sweepAbove, rally, delegate } = raw;
    if (!Number.isFinite(sweepAbove) || sweepAbove < 0 || typeof rally !== 'string' || (rally && !/^2-[1-9]\d*$/.test(rally))) return fallback;
    const doctrine: Doctrine = { enabled: enabled === true, commanderAutopilot: commanderAutopilot === true, sweepAbove, rally, delegate: delegate === true };
    return { doctrine, paused: (raw.paused || []) as string[] };
  } catch { return fallback; }
}

// Removing a local row does not retire that player's address on the network.
// Find a fresh address before adding it to any standing order or reviewing a grant.
export async function freshHelperIndex(owner:VaultAccount) {
  // The vault is shared across tabs. The unlocked phrase belongs to this tab.
  if (!wallet.unlocked || owner.index!==0 || wallet.key(0).address!==owner.address)
    throw Error('The commander changed. Unlock the current vault before creating a helper.');
  const first=wallet.nextIndex();
  for (let i=first;i<first+32;i++) {
    if (!sameAccount(wallet.primary,owner) || !sameAccount(wallet.active,owner)) break;
    const address=wallet.key(i).address;
    const row=await lcd.address(address);
    if (row.address!==address || !sameAccount(wallet.primary,owner) || !sameAccount(wallet.active,owner) ||
        wallet.nextIndex()!==first || !wallet.unlocked || wallet.key(0).address!==owner.address) break;
    if ((!row.playerId || row.playerId==='1-0') && (!row.proofNonce || row.proofNonce==='0')) return i;
  }
  throw Error('No fresh helper key verified. Check the vault before trying again.');
}

export class Replicants {
  births: Birth[] = [];
  intents = new Map<string, string>();
  /** An exception before a queue entry exists is still relevant to the operator.
   * Keep it in this tab, scoped to the actor and the commander that ran it. */
  interruptions = new Map<string,{owner:string;actor:VaultAccount;at:number}>();
  benched = new Map<string, number>();
  private listeners = new Set<() => void>();
  private lastRun = 0;
  private running = false;

  constructor() {
    preferences(true);
    if (typeof window === 'undefined') return;
    window.addEventListener('storage', (e) => { if (e.key === KEY) this.emit(); });
    txq.onSettled((j) => {
      if (j.status === 'failed' && j.signer && (j.source === 'replicant' || j.source === 'autopilot')) this.benched.set(j.signer, live.height + 60);
    });
    live.onBlock((b) => { if (b.height - this.lastRun >= 2) { this.lastRun = b.height; void this.tick(); } });
  }

  onChange(f: () => void) { this.listeners.add(f); f(); return () => this.listeners.delete(f); }
  private emit() { safeEach(this.listeners, (f) => f()); }
  get doctrine() { return preferences().doctrine; }
  get roster() { return wallet.accounts.filter((a) => a.index > 0 && a.role !== 'key'); }
  paused(a: VaultAccount) { return a.index > 0 && preferences().paused.includes(a.address); }

  private save(owner: VaultAccount, doctrine: Doctrine, paused: string[]) {
    if (!owner.playerId || owner.index !== 0 || !sameAccount(wallet.active, owner)) throw new Error('Select your original commander first.');
    localStorage.setItem(KEY, JSON.stringify({ ...doctrine, owner: owner.address, paused }));
  }

  set(owner: VaultAccount, patch: Partial<Doctrine>) {
    if (!wallet.unlocked) throw new Error('Unlock the vault first.');
    const { doctrine, paused } = preferences();
    this.save(owner, { ...doctrine, ...patch }, paused);
    this.emit();
  }

  /** One local result per reviewed actor. Pausing is safe with a locked
   * vault. Removing a pause may restart transfers so needs an open vault. */
  setPaused(owner: VaultAccount, selected: VaultAccount[], pause: boolean): HelperResult[] {
    const results = selected.map((a) => {
      const name = a.playerId || a.label;
      try {
        if (!pause && !wallet.unlocked) throw new Error('Vault locked');
        if (!this.roster.some((x) => sameAccount(x, a))) throw new Error('Helper changed');
        const { doctrine, paused } = preferences();
        const next = new Set(paused);
        if (pause) next.add(a.address); else next.delete(a.address);
        this.save(owner, doctrine, [...next]);
        return { name, ok: true, text: pause ? 'Paused' : doctrine.enabled ? 'Resumed' : 'Pause removed · shared orders off' };
      } catch (e) { return { name, ok: false, text: (e as Error).message }; }
    });
    this.emit();
    return results;
  }

  /** The reviewed authority is frozen even while the guild processes signup. */
  async replicate(role: Role, owner: VaultAccount, delegate: boolean, index=wallet.nextIndex()): Promise<void> {
    if (!wallet.unlocked || !sameAccount(wallet.active, owner) || owner.index !== 0) throw new Error('Unlock and select your commander first.');
    const cmdr = empire.players.get(owner.playerId || '');
    if (!cmdr?.guildId || cmdr.account !== 0 || cmdr.address !== owner.address) throw new Error('Join a guild with your commander first.');
    if (this.births.some(b => !b.done && !b.error)) throw new Error('Signup in progress.');
    const guild=cmdr.guildId;
    const callsign = `${CALLSIGNS[(index - 1) % CALLSIGNS.length]}-${index}`;
    const birth: Birth = { index, name: callsign, role, steps: [], startedAt: Date.now(),owner:owner.address };
    this.births.unshift(birth);
    const step = (s: string) => { birth.steps.push(s); this.emit(); };
    try {
      if (index!==await freshHelperIndex(owner) || !sameAccount(wallet.active,owner) ||
          wallet.key(0).address!==owner.address || empire.players.get(cmdr.playerId)?.guildId!==guild)
        throw Error('This key or guild changed. Review the helper again.');
      // Keep this key outside the automation roster until registration has
      // returned a new, empty player. Interruption leaves a manual key only.
      const account = wallet.addAccount(index, callsign, 'key');
      birth.address=account.address;
      step('New key ready');
      const pid = await joinGuild(index, guild, callsign, step, undefined, true);
      const {Player}=await lcd.player(pid);
      if (!wallet.unlocked || !sameAccount(wallet.active, owner) || !sameAccount(wallet.account(index), { ...account, playerId: pid }) ||
          empire.players.get(cmdr.playerId)?.guildId !== guild || pid === cmdr.playerId ||
          Player.id!==pid || Player.guildId!==guild || Player.primaryAddress!==account.address || Player.planetId) {
        throw new Error('Signup returned after control changed. Check this player before continuing.');
      }
      wallet.setAccount(index,{role});
      explore(index, pid);
      step('Planet claim queued');
      const roll = (n: number) => 1 + Math.floor(Math.random() * n);
      const pfp = { background: ({ productive: 2, bait: 4, raider: 5 })[role], body: roll(57), arms: roll(34), neck: roll(10), head: roll(87) };
      txq.enqueue({ typeUrl: '/structs.structs.MsgPlayerUpdatePfpClientRenderAttributes', value: { playerId: pid, pfpClientRenderAttributes: JSON.stringify(pfp) } },
        { account: index, playerId: pid, label: `${callsign} gets a face`, source: 'replicant' });
      if (delegate) {
        txq.enqueue({ typeUrl: '/structs.structs.MsgPermissionGrantOnObject', value: { objectId: pid, playerId: cmdr.playerId, permissions: 33554431 } },
          { account: index, playerId: pid, label: `${callsign} answers to ${cmdr.name}`, source: 'replicant' });
        step('Full grant queued');
      }
      void empire.refresh(pid);
      birth.done = true;
      step(`Player ${pid} registered · check Moves for results`);
    } catch (e) {
      birth.error = (e as Error).message;
      this.emit();
      throw e;
    }
  }

  resetDoctrine() {
    try { localStorage.removeItem(KEY); } catch { /* no vault */ }
    this.births = [];
    this.intents.clear();
    this.interruptions.clear();
    this.benched.clear();
    this.emit();
  }

  /** Load decision and dispatch code only for an operator who uses it. */
  async tick() {
    if (this.running || !wallet.unlocked || !leader.isLeader || txq.paused) return;
    const d = this.doctrine;
    if (!d.enabled && !d.commanderAutopilot) return;
    this.running = true;
    try {
      const owner = wallet.primary;
      if (!owner?.playerId) return;
      const { dispatchNext } = await import('./replicantPlan');
      for (const a of [owner, ...this.roster]) {
        if (!a.playerId || !sameAccount(wallet.primary, owner)) continue;
        try {
          const result = await dispatchNext(this, a);
          if (result) {
            this.intents.set(a.playerId, result);
            this.interruptions.delete(a.address);
          }
        } catch (e) {
          this.intents.set(a.playerId, 'Orders failed: ' + (e as Error).message);
          if (sameAccount(wallet.primary,owner) && sameAccount(wallet.account(a.index),a))
            this.interruptions.set(a.address,{owner:owner.address,actor:a,at:Date.now()});
        }
      }
      this.emit();
    } catch (e) { console.warn('[replicants]', e); }
    finally { this.running = false; }
  }
}

export const replicants = new Replicants();
