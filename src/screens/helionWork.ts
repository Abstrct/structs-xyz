import { live } from '../chain/live';
import { confirmBox, h, toast } from '../core/dom';
import { controls, currentReading } from '../game/bridge';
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
const canSubmit=(t:PowTask)=>!!t.best && ['idle','hashing'].includes(t.status) && !t.held && t.status!=='submitting' &&
  passes(t.best.score,pow.limitAt(t)) && pow.secondsLeft(t)>0 && (t.holdUntil || 0)<=live.height;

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
  async function review(title:string,line:string,run:()=>void) {
    if (!current() || busy) return;
    if (!wallet.unlocked) {vault();return;}
    busy=true;
    try {
      if (await confirmBox(title+'?',line,title) && current() && wallet.unlocked && !document.hidden) run();
    } finally {busy=false;}
  }
  const paint=()=>{
    const a=current();
    if (!a) {
      list.replaceChildren(h('p',null,'Only the active commander can see private orders and proofs.'),button('sign-in','Choose commander',vault));
      return;
    }
    const proof=pow.active.filter(t=>t.playerId===playerId && t.account===account);
    const jobs=txq.jobs.filter(j=>j.playerId===playerId && j.account===account && (!j.signer || j.signer===address))
      .sort((x,y)=>y.updatedAt-x.updatedAt).slice(0,40);
    const nodes:HTMLElement[]=[tag('Work · '+playerId)];
    if (!wallet.unlocked) nodes.push(button('unlock','Unlock to resume work',vault));
    if (txq.paused) nodes.push(row('Queue paused','All accounts on this device.',button('resume','Resume',()=>review(
      'Resume queue','Resume pending orders for all accounts in this queue.',()=>txq.setPaused(false)))));
    if (!pow.settings.enabled) nodes.push(row('Proof engine off','Builds, raids and daily steps need proofs.',button('enable','Enable',()=>review(
      'Enable proof engine','Resume proof work for this browser’s configured accounts. '+(pow.settings.autoSubmit?'Solved proofs will submit automatically.':'Auto-submit is off.'),()=>pow.save({enabled:true})))));
    else nodes.push(h('p',null,'Proof engine on · '+(pow.settings.autoSubmit?'Automatic submission':'Manual submission')+'. Keep the game open while work is running.'));
    if (!proof.length) nodes.push(h('p',null,'No active proof tasks.'));
    for (const t of proof) {
      const wait=pow.blocksUntil(t);
      const text=t.held || t.error || (t.status==='submitting'?'Submitting':wait>0?'Opens in '+wait+' blocks':pow.solved(t)?'Solved':
        t.status==='hashing'?'Working · '+Math.round(t.rate/1000).toLocaleString()+' kH/s':'Waiting');
      const send=!pow.settings.autoSubmit && canSubmit(t) && currentReading(a);
      nodes.push(row(t.label+' · '+t.objectId,text,send?button('submit-'+t.id,'Submit',()=>review('Submit proof',
        'Submit '+t.label+' for '+t.objectId+' on '+playerId+'.',()=>{
          const fresh=current();
          if (fresh && currentReading(fresh) && pow.active.includes(t) && canSubmit(t) && !pow.settings.autoSubmit) pow.submit(t);
          else toast('Proof status changed. Check the latest report.','warn');
        })):undefined));
    }
    nodes.push(tag('Recent orders'));
    if (!jobs.length) nodes.push(h('p',null,'No orders on this device for this commander.'));
    for (const j of jobs) {
      const why=j.unknown?'Outcome unknown':j.status==='failed'?j.error:j.status==='waiting'?j.waitReason:'';
      const status=[j.status,why,j.height?'#'+j.height:'',j.hash?.slice(0,12)].filter(Boolean).join(' · ');
      nodes.push(row(j.label,status,['queued','waiting'].includes(j.status)?button('cancel-'+j.id,'Cancel',()=>review(
        'Cancel order',j.label+' has not been sent.',()=>{
          if (txq.jobs.some(x=>x.id===j.id && x.playerId===playerId && x.account===account && ['queued','waiting'].includes(x.status))) txq.cancel(j.id);
        })):undefined));
    }
    const signature=nodes.map(n=>n.outerHTML).join('');
    if (last!==signature) {last=signature; keepFocus(list,()=>list.replaceChildren(...nodes));}
  };
  const off=[pow.onChange(paint),txq.onChange(paint),live.onBlock(paint),wallet.onChange(paint),empire.onChange(paint)];
  return ()=>off.forEach(f=>f());
}
