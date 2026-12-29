/** On-demand evidence for the owner of a power call. A promise, a higher
 * share, and today's production credit cannot identify a supplier. */
import { LCD_URL, lcd } from '../../chain/lcd';
import { live } from '../../chain/live';
import { validId } from '../../game/depotId';
import { displayName } from '../../game/helionNames';
import { demand, readFeed, verifyDelivery, type Rescue } from './crewPower';

const route='/structs.structs.MsgSubstationAllocationConnect';
type Message={'@type':string;creator:string;allocationId:string;destinationId:string};
type Tx={body?:{messages?:Message[]}};
type Receipt={txhash:string;height:string;code:number|string;timestamp:string;tx?:Tx};

// Look at one bounded page on request only. An empty page is never proof
// that nobody connected a feed. Ignore batches and ambiguous identities.
async function recent(r:Rescue) {
  const query=encodeURIComponent("message.action='"+route+"'");
  const res=await fetch(LCD_URL+'/cosmos/tx/v1beta1/txs?query='+query+'&order_by=ORDER_BY_DESC&limit=16',{
    cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)
  });
  if (!res.ok) throw Error('Recent connections unavailable');
  const {tx_responses:rows,txs}:{tx_responses:Receipt[];txs?:Tx[]}=await res.json();
  if (!Array.isArray(rows) || !r.call.openedAt) return;
  const seen=new Set<string>(), matches:Message[]=[];
  for (const [i,row] of rows.slice(0,16).entries()) {
    if (!row || (row.code!==0 && row.code!=='0') || typeof row.txhash!=='string' || !/^[a-f\d]{64}$/i.test(row.txhash) ||
        typeof row.timestamp!=='string' || !/^[1-9]\d*$/.test(row.height) || !Number.isSafeInteger(Number(row.height))) continue;
    const time=Date.parse(row.timestamp);
    if (!(time>=r.call.openedAt && time<r.call.until && time<=live.now()+5000)) continue;
    const messages=(row.tx ?? (Array.isArray(txs) && txs.length===rows.length?txs[i]:undefined))?.body?.messages;
    if (!Array.isArray(messages)) continue;
    for (const m of messages) {
      if (m?.['@type']!==route || !validId(m.allocationId,'6-') || seen.has(m.allocationId)) continue;
      seen.add(m.allocationId);
      if (messages.length===1 && m.destinationId===r.home && typeof m.creator==='string' &&
          /^[a-zA-Z0-9_-]{1,128}$/.test(m.creator)) matches.push(m);
    }
    if (matches.length>2) break;
  }
  return {candidates:matches.slice(0,2),partial:matches.length>2 || rows.length>=16};
}

async function connected(r:Rescue,m:Message) {
  const key=await lcd.address(m.creator);
  if (key.address!==m.creator || !validId(key.playerId,'1-') || key.playerId===r.owner) return;
  const [{Player:p},feed]=await Promise.all([lcd.player(key.playerId),readFeed(key.playerId,m.allocationId)]);
  if (p.id!==key.playerId || p.guildId!==r.guild || !feed.power || feed.sourceObjectId===r.home ||
      feed.destinationId!==r.home || !['static','dynamic','providerAgreement'].includes(feed.type)) return;
  return {name:displayName(p.name,'A guildmate'),feed};
}

export async function receivedPower(r:Rescue,active:()=>boolean) {
  const at=Date.now();
  const valid=()=>active() && r.playerId===r.owner && validId(r.home,'4-') && r.call.need==='Power needed' &&
    !r.call.closed && r.call.until>Date.now() && at<=Date.now() && Date.now()-at<45000;
  if (!valid()) throw Error('Call changed');
  const [n,page]=await Promise.all([demand(r),recent(r).catch(()=>undefined)]);
  if (!valid() || n.target.id!==r.home) throw Error('Station changed');
  const checks=await Promise.all((page?.candidates || []).map(m=>connected(r,m).catch(()=>undefined)));
  const verified=checks.filter(x=>x!==undefined);
  if (!valid()) throw Error('Call changed');
  await verifyDelivery(r,n,verified.map(x=>x.feed),valid);
  if (!valid() || n.rig && n.rig.deadline<=live.now()) throw Error('Call expired');
  const deliveries=verified.map(({name,feed:{power,id,controller}})=>({name,power,id,controller}));
  return {n,at,deliveries,routes:null,partial:!!page?.partial};
}
