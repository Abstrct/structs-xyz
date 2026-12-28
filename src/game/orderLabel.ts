import type { TxJob } from '../wallet/queue';
import { empire, type PlayerState } from './empire';
import { AMBIT_NAME, type Ambit, typeOf } from '../data/catalogue';
import { displayName, machineName, pilotName, reportText, worldName } from './helionNames';
import { formatDecimal } from './economy';

/** Use the same names as the playfield, even when the queue's diagnostic
 * label contains addresses or a unit that is no longer in the colony. */
export function orderLabel(p:PlayerState|undefined,j:TxJob) {
  // Older, batched or specialist orders can carry a diagnostic label. Never
  // pass account addresses or application references through to the HUD.
  const fallback=()=>{
    const text=reportText(j.label || '',p).replace(/\b(land|water|air|space) (?:slot )?\d+\b/gi,'$1');
    if (text && !/\b(?:\d+-\d+|slot \d+|proofs?|hashing|nonce|structs1\w*|Msg[A-Z]\w+|[\w]{32,})\b/i.test(text)) return text;
    const kind=j.msgs?.at(-1)?.typeUrl || '';
    if (kind.includes('MsgGuild')) return 'Guild order';
    if (/Msg(?:Agreement|Provider|Substation|Allocation)/.test(kind)) return 'Power order';
    return j.msgs?.length>1?'Group order':'Order';
  };
  if (j.msgs?.length!==1) return fallback();
  const {typeUrl,value:v}=j.msgs[0];
  const name=(id:unknown)=>id?machineName(String(id),p,''):'';
  const unit=name(v.structId) || 'unit';
  const site=(a:unknown)=>typeof a==='string' && Object.hasOwn(AMBIT_NAME,a)?' · '+AMBIT_NAME[a as Ambit]:'';
  switch (typeUrl.split('.').pop()) {
    case 'MsgStructBuildInitiate': {
      const type=typeOf(Number(v.structTypeId));
      return 'Build '+(type?.defaultCosmeticName || 'unit')+site(v.operatingAmbit);
    }
    case 'MsgStructBuildComplete': return 'Finish '+(name(v.structId) || 'construction');
    case 'MsgStructBuildCancel': return 'Cancel '+(name(v.structId) || 'construction');
    case 'MsgStructOreMinerComplete': return 'Finish mining step';
    case 'MsgStructOreRefineryComplete': return 'Finish refining step';
    case 'MsgPlanetRaidComplete': return 'Finish raid';
    case 'MsgFleetMove': return j.review?.kind==='return' || v.destinationLocationId===p?.planetId?'Recall fleet':
      'Raid '+worldName(String(v.destinationLocationId),p);
    case 'MsgStructAttack': return 'Fire from '+(name(v.operatingStructId) || 'fleet');
    case 'MsgStructDefenseSet': return (name(v.defenderStructId) || 'Guard')+' protects '+(name(v.protectedStructId) || 'ally');
    case 'MsgStructDefenseClear': return 'Stand down '+(name(v.defenderStructId) || 'guard');
    case 'MsgStructMove': return 'Move '+unit+site(v.ambit);
    case 'MsgStructActivate': return j.review?.kind==='mine'?'Start mining':j.review?.kind==='refine'?'Start refining':'Power up '+unit;
    case 'MsgStructDeactivate': return 'Power down '+unit;
    case 'MsgStructStealthActivate': return 'Hide '+unit;
    case 'MsgStructStealthDeactivate': return 'Reveal '+unit;
    case 'MsgStructTrash': return 'Scrap '+unit;
    case 'MsgPlanetExplore': return 'Explore a new world';
    case 'MsgPlanetUpdateName': return 'Name homeworld · '+displayName(v.name,'New name');
    case 'MsgPlayerUpdateName': return 'Rename commander · '+displayName(v.name,'New name');
    case 'MsgSubstationAllocationConnect': return 'Connect power';
    case 'MsgGuildMembershipRequestApprove': return 'Approve '+pilotName(String(v.playerId),'new recruit');
    case 'MsgGuildMembershipRequestDeny': return 'Deny '+pilotName(String(v.playerId),'new recruit');
    case 'MsgVaultSend': {
      const coin=Array.isArray(v.amount) && v.amount.length===1 && v.amount[0];
      const recipient=String(v.recipientOwnerId);
      if (coin?.denom!=='ualpha' || !/^\d+$/.test(coin.amount) || !recipient.startsWith('1-')) return fallback();
      const to=empire.players.get(recipient)?.name;
      return 'Send '+formatDecimal(BigInt(coin.amount),6)+' g to '+displayName(to,pilotName(recipient,'another pilot'));
    }
    default: return fallback();
  }
}
