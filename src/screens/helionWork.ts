import { live } from '../chain/live';
import { confirmBox, h, toast } from '../core/dom';
import { blocksToDuration, cap, fmtDuration } from '../core/util';
import { controls, currentReading, orderLabel, orderStatus } from '../game/bridge';
import { empire, type PlayerState } from '../game/empire';
import { pow, type PowTask } from '../pow/pow';
import { passes } from '../pow/work';
import { keepFocus } from '../ui/keepFocus';
import { txq } from '../wallet/queue';
import { wallet } from '../wallet/wallet';

const tag=(label:string)=>h('span',{class:'hl-tag'},label);
const button=(key:string,label:string,run:()=>void)=>h('button',{class:'hl-tool','data-k':key,onclick:run},label);
const row=(label:string,detail:string,action?:HTMLElement)=>h('div',{class:'hl-row ho-job'},
  h('span',null,label,h('small',null,detail)),action);
const canSubmit=(t:PowTask)=>!!t.best && ['idle','hashing'].includes(t.status) && !t.held &&
  passes(t.best.score,pow.limitAt(t)) && pow.secondsLeft(t)>0 && (t.holdUntil || 0)<=live.height;

function taskLabel(p:PlayerState,t:PowTask) {
  if (t.kind==='raid') return 'Raid';
  const s=p.structs.get(t.objectId);
  const site=s?.ambit?cap(s.ambit)+(s.id===p.fleet?.commandStruct?'':' '+(s.slot+1)):'';
  const step=t.kind==='build'?'Building':(t.kind==='mine'?'Mining':'Refining')+' '+t.step+'/'+t.steps;
  return [step,s?.type?.defaultCosmeticName,site].filter(Boolean).join(' · ');
}

function taskStatus(t:PowTask) {
  if (t.status==='submitting') return txq.paused?'Waiting for orders to resume':'Finishing…';
  if (t.held==='under_raid') return 'Drive off the raider to finish';
  if (t.held==='no_ore') return 'Waiting for ore';
  if (t.held==='offline') return 'Restore power to finish';
  if (t.held) return 'Restart the machine';
  const delay=(t.holdUntil || 0)-live.height;
  if (delay>0) return 'Retry in ~'+blocksToDuration(delay);
  const wait=pow.blocksUntil(t);
  if (!Number.isFinite(wait)) return 'Waiting for an update';
  if (wait>0) return 'Earliest finish in ~'+blocksToDuration(wait);
  if (t.error || t.status==='failed') return 'Interrupted · Check recent orders';
  if (pow.solved(t)) return 'Ready';
  return t.status==='hashing'?'Working':'Waiting';
}

/** The queue can contain other players' orders. Bind the drawer and each
 * callback to the same active player, account and signing address. */
export function showWork(aside:HTMLElement,p:PlayerState,vault:()=>void) {
  const {playerId,account,address}=p;
  const list=h('div');
  aside.append(list);
  let busy=false,last='';
  const current=()=>{
    const a=empire.commander;
    return aside.isConnected && a && controls(a) && a.playerId===playerId && a.account===account && a.address===address?a:null;
  };
  async function act(run:(a:PlayerState)=>void,all?:[string,string]) {
    if (!current() || busy || document.hidden) return;
    if (!wallet.unlocked) {vault();return;}
    busy=true;
    try {
      if (all && !await confirmBox(all[0]+'?',all[1],all[0])) return;
      const a=current();
      if (a && wallet.unlocked && !document.hidden) run(a);
    } finally {busy=false;}
  }
  const paint=()=>{
    const a=current();
    if (!a) {
      last='';
      list.replaceChildren(h('p',null,'Choose your commander to see your orders.'),button('sign-in','Choose commander',vault));
      return;
    }
    const tasks=pow.active.filter(t=>t.playerId===playerId && t.account===account);
    const jobs=txq.jobs.filter(j=>j.playerId===playerId && j.account===account && (!j.signer || j.signer===address))
      .sort((x,y)=>y.updatedAt-x.updatedAt).slice(0,40);
    const nodes:HTMLElement[]=[];
    if (!wallet.unlocked) nodes.push(button('unlock','Unlock to resume work',vault));
    if (txq.paused) nodes.push(row('Orders paused','All commanders on this device.',button('resume','Resume',()=>act(
      ()=>txq.setPaused(false),['Resume orders','This sends pending orders for every commander on this device.']))));
    if (!pow.settings.enabled) nodes.push(row('Work paused','Construction, raids and production.',button('enable','Resume',()=>act(
      ()=>pow.save({enabled:true}),['Resume work','All commanders on this device will resume work.'+(pow.settings.autoSubmit?' Tasks finish automatically.':'')]))));
    if (tasks.length) {
      nodes.push(tag('In progress'));
      if (pow.settings.enabled) nodes.push(h('p',null,'Keep Helion open while work is underway.'+(pow.settings.autoSubmit?'':' Finish each task here when ready.')));
    }
    for (const t of tasks) {
      const left=pow.secondsLeft(t);
      const text=taskStatus(t)+(Number.isFinite(left)?' · '+(left>0?fmtDuration(left)+' to reset':'Day ended'):'');
      const send=!pow.settings.autoSubmit && canSubmit(t) && currentReading(a);
      nodes.push(row(taskLabel(a,t),text,send?button('submit-'+t.id,'Finish',()=>act(fresh=>{
        if (currentReading(fresh) && pow.active.includes(t) && canSubmit(t) && !pow.settings.autoSubmit) pow.submit(t);
        else toast('Work changed. Check the latest progress.','warn');
      })):undefined));
    }
    nodes.push(tag('Recent orders'));
    if (!jobs.length) nodes.push(h('p',null,'No recent orders.'));
    for (const j of jobs) {
      nodes.push(row(orderLabel(a,j),orderStatus(j),['queued','waiting'].includes(j.status)?button('cancel-'+j.id,'Cancel',()=>act(()=>{
        if (txq.jobs.some(x=>x.id===j.id && x.playerId===playerId && x.account===account && (!x.signer || x.signer===address) &&
            ['queued','waiting'].includes(x.status))) txq.cancel(j.id);
      })):undefined));
    }
    const signature=nodes.map(n=>n.outerHTML).join('');
    if (last!==signature) {last=signature; keepFocus(list,()=>list.replaceChildren(...nodes));}
  };
  const off=[pow.onChange(paint),txq.onChange(paint),live.onBlock(paint),wallet.onChange(paint),empire.onChange(paint)];
  return ()=>off.forEach(f=>f());
}
