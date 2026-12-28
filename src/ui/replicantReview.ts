/** Shared confirmation gates for the foundry, rule editor and palette. */
import { confirmBox, toast } from '../core/dom';
import { typeOf } from '../data/catalogue';
import { currentReading } from '../game/bridge';
import { empire } from '../game/empire';
import { store } from '../chain/store';
import { displayName, machineName, pilotName, worldName } from '../game/helionNames';
import { LOADOUTS, freshHelperIndex, replicants, sameAccount, type Doctrine, type Role } from '../game/replicants';
import { preview, roleOf } from '../game/replicantPlan';
import type { VaultAccount } from '../wallet/vault';
import { wallet } from '../wallet/wallet';

export const loadout = (role: Role) => LOADOUTS[role].map(([id]) => typeOf(id)?.defaultCosmeticName || 'Machine').join(', ');
export const roleNames={productive:'Producer',bait:'Bait',raider:'Raider'} as const;
export function helperName(a:VaultAccount) {
  const p=a.playerId && empire.players.get(a.playerId);
  return displayName(p && p.address===a.address && p.name,pilotName(a.playerId || '',displayName(a.label,'Replicant')));
}

/** Orders and comparisons retain the original references. The bridge uses
 * callsigns and place names, with exact targets in the review disclosure. */
export function helperText(text:string) {
  return text.replace(/\b(space|air|land|water) (?:slot )?\d+\b/gi,'$1').replace(/(?<![\w-])[012459]-\d+(?![\w-])/g,id=>{
    if (id[0]==='1') {
      const actor=wallet.accounts.find(a=>a.playerId===id);
      return actor?helperName(actor):displayName(empire.players.get(id)?.name,pilotName(id,'Pilot'));
    }
    if (id[0]==='2') return worldName(id);
    if (id[0]==='0') return displayName(store.guildName(id),'your guild');
    if (id[0]==='4') return 'the station';
    if (id[0]==='9') return 'fleet';
    const p=[...empire.players.values()].find(a=>a.structs.has(id));
    return machineName(id,p,'machine');
  });
}
export const recurring = (d: Doctrine, player: string) =>
  `Producers keep ${d.sweepAbove} g. They send the excess to ${player} each time it exceeds 0.1 g. Raiders ${d.rally ? 'rally at ' + d.rally : 'return home'}.`;
export const job = (r: Role, d: Doctrine, player: string) => r === 'bait' ? 'Mines and holds ore as bait.'
  : r === 'raider' ? (d.rally ? 'Sails to ' + d.rally + '.' : 'Returns home.')
    : `Keeps ${d.sweepAbove} g and sends the excess to ${player} each time it exceeds 0.1 g.`;

export function operator() {
  const owner = wallet.primary;
  if (!owner?.playerId || !sameAccount(wallet.active, owner)) throw new Error('Select the primary commander in Vault.');
  if (!wallet.unlocked) throw new Error('Unlock the vault first.');
  return owner;
}

/** Never transfer a confirmation to another operator or changed terms. */
export async function review(owner: VaultAccount, title: string, message: string, accept: string, confirm = confirmBox, identities?: string) {
  const before = JSON.stringify(replicants.doctrine);
  const text=helperText(message);
  if (!sameAccount(operator(), owner) || !(await confirm(title, text, accept, 'enemy',identities || (text===message?undefined:message)))) return false;
  if (!sameAccount(operator(), owner) || before !== JSON.stringify(replicants.doctrine)) throw new Error('Commander or rules changed. Review again.');
  return true;
}

/** Pause only affects future decisions. Resuming can restart recurring
 * transfers, so keep the selected actors and terms visible until approval. */
export async function reviewPause(owner: VaultAccount, picked: VaultAccount[], pause: boolean,
                                  active: () => boolean = () => true) {
  if (!picked.length || !active() || !sameAccount(wallet.active, owner)) return;
  if (!pause) {
    const d=replicants.doctrine;
    const who=picked.map(a=>(a.playerId || a.label)+' · '+roleNames[roleOf(a)]).join(', ');
    if (!await review(owner,'Resume selected helpers?',
      `${who} · shared orders ${d.enabled ? 'ON' : 'OFF'}. When on, helpers can build, power up and leave spent worlds. ${recurring(d, owner.playerId!)}`, 'Resume')) return;
  }
  if (active()) return replicants.setPaused(owner, picked, pause);
}

export async function reviewBirth(role: Role, active: () => boolean = () => true) {
  const owner = operator(), d = replicants.doctrine;
  const cmdr = empire.players.get(owner.playerId!);
  const guild = cmdr?.guildId, next = wallet.nextIndex();
  if (!cmdr || !guild || !currentReading(cmdr)) throw new Error('Wait for a live reading of your commander and guild.');
  const index=await freshHelperIndex(owner);
  if (!active()) return false;
  if (JSON.stringify(d)!==JSON.stringify(replicants.doctrine)) throw Error('Rules changed. Review again.');
  const scope = d.delegate ? `Grant ${cmdr.playerId} full permissions on this helper. Pausing cannot revoke the grant.` : 'No permission grant.';
  const message = `Your helper gets a vault key, joins ${guild} and puts in orders for a planet and portrait. ${scope} Shared orders ${d.enabled ? 'ON' : 'OFF'}. When on, it builds, powers up and leaves spent planets. ${roleNames[role]} · ${job(role, d, cmdr.playerId)} Commander autopilot stays ${d.commanderAutopilot ? 'on' : 'off'}.`;
  const identity=`Commander ${cmdr.playerId} · Guild ${guild} · Vault key index ${index}`+(d.rally && role==='raider'?' · Rally '+d.rally:'');
  if (!await review(owner, 'Create a ' + roleNames[role] + '?', message, d.delegate ? 'Create & grant' : 'Create helper',confirmBox,identity)) return false;
  const current = empire.players.get(cmdr.playerId);
  if (!active() || !current || !currentReading(current) || current.guildId !== guild || next !== wallet.nextIndex()) throw new Error('Guild or roster changed. Review again.');
  await replicants.replicate(role, owner, d.delegate, index);
  return true;
}

export async function reviewRules(patch: Partial<Doctrine>, active: () => boolean = () => true,
  saved: () => void = () => toast('Rules saved', 'player')) {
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
  if (!active() || roster() !== before) throw new Error('Helpers changed. Review again.');
  replicants.set(owner, patch);
  saved();
}

export async function reviewRole(owner: VaultAccount, a: VaultAccount, role: Role, active: () => boolean = () => true) {
  const next = () => preview(replicants, a, role).decision.text;
  const text = next(), d = replicants.doctrine;
  const detail = `${a.playerId || a.label} · ${loadout(role)}. Job · ${job(role, d, owner.playerId!)} Next with orders on · ${text}. Queued orders remain.`;
  if (!await review(owner, 'Change job to ' + roleNames[role] + '?', detail, 'Change job')) return;
  if (!active() || !replicants.roster.some(x => sameAccount(x, a)) || text !== next()) throw new Error('Helper changed. Review again.');
  wallet.setAccount(a.index, { role });
  if (!sameAccount(wallet.account(a.index),{...a,role})) throw new Error('Job was not saved. Check the colony.');
  return true;
}
