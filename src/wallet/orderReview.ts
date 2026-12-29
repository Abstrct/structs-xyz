/** These fields stay in the local queue and never enter the protocol message.
 * A reviewed activation is for one day and attempt. A return is from one
 * particular orbit. Check them again after any delay, reload or retry. */
import { lcd } from '../chain/lcd';
import { stepStillReady } from './productionReview';
export { inactiveStep, stepStillReady } from './productionReview';
import type { VaultAccount } from './vault';
import type { TxJob } from './queue';

export interface StepReview {
  operator?:string;
  /** Only an explicit start at the rig may accept a known blockade. */
  visitor?:string;
  kind:'mine'|'refine'; player:string; home:string; id:string;
  day:string; deadline:string; height?:string; attempt:string; progress:number; required:number;
}
export interface ReturnReview {
  kind:'return'; player:string; home:string; id:string;
  from:string; flagship:string; guild:string; visitor:string;
}
export interface TacticalReview {
  kind:'operation'; player:string; order:import('../game/bridgeOrders').Operation;
  key:string;
}
export interface SweepReview {
  kind:'sweep'; operator:string; player:string; target:string; amount:string; balance:string;
}
type TradeReview = (import('../ui/economy/deliveryReview').DeliveryReview | import('../ui/economy/depotData').DepotReview) & {operator:string};
export type OrderReview = import('../game/guildMove').GuildMove | import('../game/homeName').NameReview | StepReview | ReturnReview | TacticalReview | SweepReview | import('../game/helionCrew').MembershipReview | TradeReview;

// Active commander, selected market key and an explicitly managed helper can
// be three different accounts. In every case verify the exact signing key.
export function reviewActor(job:TxJob, signer:VaultAccount|null, active:VaultAccount|null, primary:VaultAccount|null) {
  const r=job.review;
  if (!r || !signer || !job.signer || signer.index!==job.account || signer.address!==job.signer ||
      !job.playerId || signer.playerId!==job.playerId || r.player!==job.playerId) return false;
  if (r.kind==='delivery' || r.kind==='sale')
    return job.source==='you' && signer.address===r.address && !!r.operator && active?.address===r.operator;
  if (r.kind==='sweep') return job.source==='replicant' && signer.index>0 && (!signer.role || signer.role==='productive') &&
    !!primary && primary.address===r.operator && primary.playerId===r.target && r.target!==r.player;
  if ((r.kind==='mine' || r.kind==='refine') && r.operator) {
    if (r.operator!==primary?.address || !primary.playerId) return false;
    if (job.source==='autopilot') return signer.index===0 && signer.address===primary.address;
    return (job.source==='replicant' || job.source==='armada' && active?.address===primary.address) &&
      signer.index>0 && signer.role!=='key' && signer.playerId!==primary.playerId;
  }
  return active?.index===signer.index && active.playerId===signer.playerId && active.address===signer.address;
}

export async function matchesReview(job:TxJob) {
  const r=job.review, msg=job.msgs[0];
  if (r?.kind==='delivery') {
    if (!job.signer || job.signer!==r.address || job.playerId!==r.player || !job.msgs.length ||
        job.msgs.some(m=>m.value.creator!==job.signer)) return false;
    return (await import('../ui/economy/deliveryReview')).deliveryReady(r,job.msgs);
  }
  if (!r || job.msgs.length!==1 || job.playerId!==r.player || !job.signer || msg.value.creator!==job.signer) return false;
  if (r.kind==='sweep') {
    const {ownerId,recipientOwnerId,amount}=msg.value;
    if (job.source!=='replicant' || msg.typeUrl!=='/structs.structs.MsgVaultSend' || ownerId!==r.player ||
        recipientOwnerId!==r.target || !Array.isArray(amount) || amount.length!==1 ||
        amount[0]?.denom!=='ualpha' || amount[0].amount!==r.amount) return false;
    // A manual withdrawal can leave enough to send, but less than the
    // reserve this helper promised to keep. Require the observed balance.
    const {Player,playerInventory}=await lcd.player(r.player);
    return Player.id===r.player && playerInventory?.rocks?.denom==='ualpha' && playerInventory.rocks.amount===r.balance;
  }
  if (r.kind==='world-name') return (await import('../game/homeName')).nameStillReady(r,job);
  if (r.kind==='sale') return (await import('../ui/economy/depotData')).saleStillReady(r,msg);
  if (r.kind==='guild-move') return job.source==='you' && (await import('../game/guildMove')).guildMoveReady(r,msg);
  if (r.kind==='membership') return (await import('../game/helionCrew')).membershipStillReady(r,msg);
  if (r.kind==='operation') {
    return (await import('../game/bridgeOrders')).verifyQueued(job,r);
  }
  if (r.kind==='mine' || r.kind==='refine')
    return msg.typeUrl==='/structs.structs.MsgStructActivate' && msg.value.structId===r.id &&
      (r.visitor===undefined || job.source==='you' && !r.operator) && stepStillReady(r);
  if (r.kind!=='return' || !msg.typeUrl.endsWith('.MsgFleetMove') || msg.value.fleetId!==r.id ||
      msg.value.destinationLocationId!==r.home) return false;
  const [{Player:p},f,{Planet:w}]=await Promise.all([lcd.player(r.player),lcd.fleet(r.id),lcd.planet(r.home)]);
  return p.id===r.player && p.planetId===r.home && p.fleetId===r.id && p.guildId===r.guild &&
    f.owner===p.id && f.id===r.id && f.status==='away' && f.locationId===r.from && f.commandStruct===r.flagship &&
    w.id===r.home && w.owner===p.id && ['active','0'].includes(w.status) && (w.locationListStart || '')===r.visitor;
}
