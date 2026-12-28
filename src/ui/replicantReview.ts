/** Shared confirmation gates for the foundry, rule editor and palette. */
import { confirmBox, toast } from '../core/dom';
import { typeOf } from '../data/catalogue';
import { currentReading } from '../game/bridge';
import { empire } from '../game/empire';
import { LOADOUTS, freshHelperIndex, replicants, sameAccount, type Doctrine, type Role } from '../game/replicants';
import { preview } from '../game/replicantPlan';
import type { VaultAccount } from '../wallet/vault';
import { wallet } from '../wallet/wallet';

export const loadout = (role: Role) => LOADOUTS[role].map(([id]) => typeOf(id)?.type || id).join(', ');
export const recurring = (d: Doctrine, player: string) =>
  `Productive helpers repeatedly send all alpha above ${d.sweepAbove} to ${player} when the excess exceeds 0.1 alpha. Raiders ${d.rally ? 'rally at ' + d.rally : 'return home'}.`;
export const job = (r: Role, d: Doctrine, player: string) => r === 'bait' ? 'Mines and holds ore as bait.'
  : r === 'raider' ? (d.rally ? 'Sails to ' + d.rally + '.' : 'Returns home.')
    : `Repeatedly sends alpha above ${d.sweepAbove} to ${player} when the excess exceeds 0.1 alpha.`;

export function operator() {
  const owner = wallet.primary;
  if (!owner?.playerId || !sameAccount(wallet.active, owner)) throw new Error('Select the primary commander in Vault.');
  if (!wallet.unlocked) throw new Error('Unlock the vault first.');
  return owner;
}

/** Never transfer a confirmation to another operator or changed terms. */
export async function review(owner: VaultAccount, title: string, message: string, accept: string, confirm = confirmBox) {
  const before = JSON.stringify(replicants.doctrine);
  if (!sameAccount(operator(), owner) || !(await confirm(title, message, accept))) return false;
  if (!sameAccount(operator(), owner) || before !== JSON.stringify(replicants.doctrine)) throw new Error('Commander or rules changed. Review again.');
  return true;
}

export async function reviewBirth(role: Role) {
  const owner = operator(), d = replicants.doctrine;
  const cmdr = empire.players.get(owner.playerId!);
  const guild = cmdr?.guildId, next = wallet.nextIndex();
  if (!cmdr || !guild || !currentReading(cmdr)) throw new Error('Wait for a live reading of your commander and guild.');
  const index=await freshHelperIndex(owner);
  if (JSON.stringify(d)!==JSON.stringify(replicants.doctrine)) throw Error('Rules changed. Review again.');
  const scope = d.delegate ? `Grant ${cmdr.playerId} full permissions on this helper. Pausing cannot revoke the grant.` : 'No permission grant.';
  const message = `Derive key ${index}, register with guild ${guild}, claim a planet and set a portrait. ${scope} Helper orders ${d.enabled ? 'ON' : 'OFF'}. When on, it builds, powers up and leaves spent planets. ${job(role, d, cmdr.playerId)} Commander autopilot stays ${d.commanderAutopilot ? 'on' : 'off'}.`;
  if (!await review(owner, 'Create ' + role + ' helper?', message, d.delegate ? 'Create & grant' : 'Create helper')) return false;
  const current = empire.players.get(cmdr.playerId);
  if (!current || !currentReading(current) || current.guildId !== guild || next !== wallet.nextIndex()) throw new Error('Guild or roster changed. Review again.');
  await replicants.replicate(role, owner, d.delegate, index);
  return true;
}

export async function reviewRules(patch: Partial<Doctrine>) {
  const owner = operator(), d = { ...replicants.doctrine, ...patch };
  if ((d.rally && !/^2-[1-9]\d*$/.test(d.rally)) || !Number.isFinite(d.sweepAbove) || d.sweepAbove < 0)
    throw new Error('Use a planet ID such as 2-8 or leave it empty for home. Keep must be nonnegative.');
  const roster = () => replicants.roster.map(a => a.address + ':' + a.role + ':' + replicants.paused(a)).join(',');
  const before = roster();
  const scope = patch.delegate !== undefined
    ? (d.delegate ? `Each new helper will grant full permissions to ${owner.playerId}. Other tools can then act for it. Pausing cannot revoke this.` : 'Future helpers will skip the grant. Existing grants remain.')
    : patch.commanderAutopilot !== undefined
      ? `Commander ${owner.playerId} autopilot ${d.commanderAutopilot ? 'ON. It can power machines and abandon spent planets automatically.' : 'OFF. Existing moves remain.'}`
      : `Shared orders ${d.enabled ? 'ON' : 'OFF'} for unpaused helpers, including future ones. When on, they build, power up and leave spent worlds. ${recurring(d, owner.playerId!)} Pauses and queued moves remain.`;
  if (!await review(owner, 'Review standing orders', scope, 'Apply rules')) return;
  if (roster() !== before) throw new Error('Helpers changed. Review again.');
  replicants.set(owner, patch);
  toast('Rules saved', 'player');
}

export async function reviewRole(owner: VaultAccount, a: VaultAccount, role: Role) {
  const next = () => preview(replicants, a, role).decision.text;
  const text = next(), d = replicants.doctrine;
  const detail = `${a.playerId || a.label} · ${loadout(role)}. With orders on, ${job(role, d, owner.playerId!)} Next decision if running · ${text}. Already queued moves remain.`;
  if (!await review(owner, 'Change job to ' + role + '?', detail, 'Change job')) return;
  if (!replicants.roster.some(x => sameAccount(x, a)) || text !== next()) throw new Error('Helper changed. Review again.');
  wallet.setAccount(a.index, { role });
}
