import { notices, notify } from '../core/notices';
import { empire } from '../game/empire';
import { orderLabel } from '../game/orderLabel';
import { audio } from '../core/audio';
import { txq } from '../wallet/queue';
import { goTo } from '../core/nav';
import { toast } from '../core/dom';

// History keeps only the outcome and a read-only destination. The signed
// job, detailed error and any retry controls stay in the queue.
type ShowOrders = (player?:string, account?:number)=>boolean;
let showOrders:ShowOrders|undefined;

// Load the detailed console only when it is requested outside Helion.
// Recheck the destination after import in case the player changed screens.
export async function openOps(tab?:'queue',player?:string,account?:number) {
  if (showOrders?.(player,account)) return;
  try {
    const {opsDock}=await import('./opsDock');
    if (showOrders?.(player,account)) return;
    if (tab) opsDock().open(tab);
    else opsDock().toggle();
  } catch {toast('Could not open orders. Try again.','warn');}
}
function receipts(player:string|undefined, account:number) {
  const orders={label:'Orders',run:()=>void openOps('queue',player,account)};
  return (text:string,hash?:string,attention=false)=>{
    const action=hash && /^[a-f0-9]{64}$/i.test(hash)?{label:'Replay',run:()=>goTo('/combat/'+hash)}:orders;
    notify({source:'Orders',level:attention?'attention':'update',text,action});
  };
}

/** One receipt for each landed or failed job, even when several settle together. */
let narrated = false;
export function narrateJobs(open?:ShowOrders) {
  if (narrated) return;
  narrated = true;
  showOrders=open;
  let lastSound = 0;
  const audible = () => {
    if (notices.quiet || Date.now() - lastSound < 1500) return false;
    lastSound = Date.now();
    return true;
  };
  txq.onSettled((j) => {
    if (j.status !== 'failed' && j.status !== 'success') return;
    const owner = j.playerId ? empire.players.get(j.playerId) : undefined;
    const action = orderLabel(owner, j);
    const receipt = receipts(j.playerId,j.account);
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
      const label = action.replace(/^(Build |Finish )/, '');
      return receipt(label==='construction' ? 'Construction complete' :
        label + (/Lasersword|Greybox/.test(label) ? ' built · Check today’s shift' : ' built'));
    }
    receipt((j.source === 'pow' ? 'Finished · ' : 'Confirmed · ') + action);
  });
}
