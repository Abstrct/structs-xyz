import { buttons, tag } from './helionTools';
import '../styles/helionWork.css';
import { live } from '../chain/live';
import { confirmBox, h, toast } from '../core/dom';
import { blocksToDuration, fmtDuration } from '../core/util';
import { controls, currentReading, orderLabel, orderStatus } from '../game/bridge';
import { empire, type PlayerState } from '../game/empire';
import { taskLabel, workLabel } from '../game/taskLabel';
import { pow, type PowTask } from '../pow/pow';
import { keepFocus } from '../ui/keepFocus';
import { settingsError, storageError, txq } from '../wallet/queue';
import { wallet } from '../wallet/wallet';

const button=buttons('');
const row=(label:string,detail:string,action?:HTMLElement,state='')=>h('div',{class:'hl-row ho-job','data-state':state},
  h('span',null,label,h('small',null,detail)),action);

function taskStatus(t:PowTask) {
  if (t.status==='submitting') {
    const order=txq.jobs.find(j=>j.id===t.jobId);
    if (order?.status==='waiting' || order?.status==='queued') return txq.paused?'Waiting for orders to resume':orderStatus(order);
    return 'Finishing…';
  }
  if (t.error===storageError) return storageError;
  if (t.held==='under_raid') return 'Drive off the raider to finish';
  if (t.held==='no_ore') return 'Waiting for ore';
  if (t.held==='checking_power') return 'Checking station power';
  if (t.held==='checking_shift') return 'Checking the current shift';
  if (t.held==='offline') return 'Restore power to finish';
  if (t.held) return 'Restart the machine';
  if (!pow.settings.enabled && !pow.canFinish(t)) return 'Work paused';
  const delay=(t.holdUntil || 0)-live.height;
  if (delay>0) return 'Retry in ~'+blocksToDuration(delay);
  const wait=pow.blocksUntil(t);
  if (!Number.isFinite(wait)) return 'Waiting for an update';
  if (wait>0) return 'At least '+blocksToDuration(wait)+' remaining';
  if (t.error || t.status==='failed') return 'Interrupted · Check recent orders';
  if (pow.solved(t)) return 'Ready to finish';
  return t.status==='hashing'?'Working':wallet.unlocked && !txq.signerHere?'Check the first tab you unlocked':'Waiting';
}

/** The queue can contain other players' orders. Bind the drawer and each
 * callback to the same active player, account and signing address. */
export function showWork(aside:HTMLElement,p:PlayerState,vault:()=>void,inspect?:(id:string)=>void,battle?:(planet:string)=>void) {
  const {playerId,account,address}=p;
  const list=h('div',{class:'ho-orders'});
  aside.append(list);
  let busy=false,last='',closed=false;
  const current=()=>{
    const a=empire.commander;
    return !closed && aside.isConnected && a && controls(a) && a.playerId===playerId && a.account===account && a.address===address?a:null;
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
    const tasks=pow.active.filter(t=>pow.assigned(a,t));
    const locate=(key:string,id:unknown)=>{
      if (!inspect || typeof id!=='string') return;
      const unit=a.structs.get(id);
      if (!unit || unit.destroyed || ![a.planetId,a.fleetId].includes(unit.locationId)) return;
      return button('inspect-'+key+'-'+id,'Inspect',()=>{
        if (current() && !document.hidden) inspect(id);
      });
    };
    const jobs=txq.display.filter(j=>pow.ownsOrder(a,j)).slice(0,40);
    const nodes:HTMLElement[]=[];
    if (!wallet.unlocked) nodes.push(button('unlock','Unlock to resume work',vault));
    if (txq.paused) nodes.push(row('Orders paused',txq.sharedPauseFailed?'This tab only. Other tabs may send orders.':'All commanders on this device.',button('resume','Resume orders',()=>act(
      ()=>txq.setPaused(false) || toast(settingsError,'warn'),['Resume orders','This sends pending orders for every commander on this device.'])),'held'));
    if (!pow.settings.enabled) nodes.push(row('Work paused','Construction, raids and production.',button('enable','Resume work',()=>act(
      ()=>pow.save({enabled:true}) || toast(settingsError,'warn'),['Resume work','All commanders on this device will resume work.'+(tasks.every(t=>pow.automatic(t)) && pow.settings.autoSubmit?' Tasks finish automatically.':'')])),'held'));
    if (tasks.length) {
      nodes.push(tag(pow.settings.enabled?'In progress':'Unfinished work'));
      if (pow.settings.enabled) nodes.push(h('p',null,'Keep Helion open while work is underway.'+(tasks.some(t=>!pow.automatic(t))?' Finish pending work here when ready.':'')));
    }
    for (const t of tasks) {
      const left=pow.secondsLeft(t);
      const text=taskStatus(t)+(Number.isFinite(left)?' · '+(left>0?fmtDuration(left)+' left today':'Day ended'):'');
      const own=t.playerId===playerId;
      const canSend=(pilot:PlayerState)=>{
        const target=own?pilot:empire.players.get(t.playerId);
        return target && !target.workPending && currentReading(target) && pow.assigned(pilot,t) && !pow.automatic(t) && pow.canFinish(t);
      };
      const fight=t.kind==='raid'?t.planetId:t.held==='under_raid'?a.planetId:'';
      const send=canSend(a);
      const action=send?button('submit-'+t.id,'Finish',()=>act(fresh=>{
        if (pow.active.includes(t) && canSend(fresh)) pow.submit(t);
        else toast('Work changed. Check the latest progress.','warn');
      })):!own?undefined:battle && fight?button('fight-'+t.id+'-'+fight,t.kind==='raid'?'Follow raid':'Defend',()=>{
        if (current() && !document.hidden && pow.active.includes(t)) battle(fight);
      }):locate(t.id,t.objectId);
      nodes.push(row(own && t.account===account?taskLabel(a,t):workLabel(t,wallet.accounts),text,action,send?'ready':t.held?'held':'work'));
    }
    nodes.push(tag('Recent orders'));
    if (!jobs.length) nodes.push(h('p',null,'No recent orders.'));
    for (const j of jobs) {
      const v=j.msgs?.length===1?j.msgs[0].value:undefined;
      const cancellable=['queued','waiting'].includes(j.status);
      const status=txq.paused && cancellable?'Waiting for orders to resume':orderStatus(j);
      const label=j.account===account && j.playerId===playerId?orderLabel(a,j):workLabel(j,wallet.accounts);
      nodes.push(row(label,status,cancellable?button('cancel-'+j.id,'Cancel',()=>act(fresh=>{
        if (txq.jobs.some(x=>x.id===j.id && pow.ownsOrder(fresh,x) &&
            ['queued','waiting'].includes(x.status)) && !txq.cancel(j.id)) toast('Couldn’t cancel. Check your orders.','warn');
      })):locate(j.id,v?.structId || v?.operatingStructId || v?.defenderStructId),j.unknown || j.status==='failed'?'held':j.status));
    }
    const signature=nodes.map(n=>n.outerHTML).join('');
    if (last!==signature) {last=signature; keepFocus(list,()=>list.replaceChildren(...nodes));}
  };
  const off=[pow.onChange(paint),txq.onChange(paint),live.onBlock(paint),wallet.onChange(paint),empire.onChange(paint)];
  return ()=>{closed=true;off.forEach(f=>f());};
}
