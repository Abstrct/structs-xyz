import { lcd } from '../chain/lcd';
import type { TxJob } from '../wallet/queue';
import { displayName } from './helionNames';

export interface NameReview {
  kind:'world-name'; address:string; player:string; world:string; previous:string; name:string;
}

// Count NFC code points like ValidatePlanetName, not UTF-16 code units.
// Reject labels which the bridge would mistake for an object reference.
export function homeNameProblem(value:string) {
  const name=value.normalize('NFC');
  if (name && !displayName(name,'')) return 'Choose a name that pilots can recognize on a chart.';
  if (/^ | $|  /.test(name)) return 'Use a name with single spaces between words.';
  if (!/^[\p{L}0-9_' -]+$/u.test(name)) return "Use letters, digits, spaces, hyphens, apostrophes or underscores.";
  if ([...name].length<3 || [...name].length>25) return 'Use 3 to 25 characters.';
  return '';
}

export async function nameStillReady(r:NameReview,job:TxJob) {
  const msg=job.msgs[0];
  if (job.source!=='you' || r.address!==job.signer || msg.typeUrl!=='/structs.structs.MsgPlanetUpdateName' ||
      msg.value.planetId!==r.world || msg.value.name!==r.name || typeof r.name!=='string' ||
      r.name!==r.name.normalize('NFC') || r.name===r.previous || homeNameProblem(r.name)) return false;
  const [{Player:p},{Planet:w},key]=await Promise.all([lcd.player(r.player),lcd.planet(r.world),lcd.address(r.address)]);
  return key.address===r.address && key.playerId===r.player && p.id===r.player && p.planetId===r.world &&
    w.id===r.world && w.owner===r.player && ['active','0'].includes(w.status) && (w.name || '')===r.previous;
}
