import { AMBIT_NAME, type Ambit } from '../data/catalogue';
import type { PowTask } from '../pow/pow';
import type { TxJob } from '../wallet/queue';
import type { VaultAccount } from '../wallet/vault';
import { empire, type PlayerState } from './empire';
import { displayName, machineName, pilotName, worldName } from './helionNames';
import { orderLabel } from './orderLabel';

export function taskLabel(p:PlayerState|undefined,t:PowTask) {
  if (t.kind==='raid') return 'Raid '+worldName(t.planetId || '',p);
  const s=p?.structs.get(t.objectId);
  const site=s?.ambit && Object.hasOwn(AMBIT_NAME,s.ambit) && AMBIT_NAME[s.ambit as Ambit];
  const unit=machineName(t.objectId,p,t.kind==='build'?'Unit':'Rig');
  const step=t.kind==='build'?'Building':(t.kind==='mine'?'Mining':'Refining')+' '+t.step+'/'+t.steps;
  return [unit,step,site].filter(Boolean).join(' · ');
}

/** Shared queues mix pilots. The assigned key can belong to another pilot,
 * and a later key at the same index must never take credit for an old order. */
export function workLabel(item:PowTask|TxJob,accounts:VaultAccount[]) {
  const owner=item.playerId || '', p=empire.players.get(owner);
  const address='signer' in item && item.signer;
  const signer=accounts.find(a=>a.index===item.account && (!address || a.address===address));
  const name=(id:string,fallback:string)=>displayName(empire.players.get(id)?.name,pilotName(id,fallback));
  const pilot=name(owner,displayName(accounts.find(a=>a.playerId===owner)?.label,'Unknown pilot'));
  const via=signer?.playerId===owner?'':' · via '+name(signer?.playerId || '',displayName(signer?.label,'Unknown key'));
  return 'For '+pilot+via+' · '+('msgs' in item?orderLabel(p,item):taskLabel(p,item));
}
