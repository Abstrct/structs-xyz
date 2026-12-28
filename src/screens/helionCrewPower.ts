/** Inspect a guildmate's actual station inside their original call. Quoting
 * a feed, connecting one and earning a shift are three separate actions. */
import { confirmBox, h } from '../core/dom';
import { leader } from '../core/leader';
import { blocksToDuration } from '../core/util';
import { live } from '../chain/live';
import { displayName, pilotName } from '../game/helionNames';
import { chooseFeed, supplyCheck, type Rescue, type SupplyCheck } from '../ui/economy/crewPower';
import { marginText, nextPilot, tradePower as watts } from '../ui/economy/crewShare';
import { txq } from '../wallet/queue';

const note=(text:string)=>h('p',null,text);
const button=(id:string,text:string,onclick:()=>void)=>h('button',{class:'hl-tool','data-k':'supply-'+id,onclick},text);
const row=(...items:HTMLElement[])=>h('div',{class:'hc-actions'},items);
function balance(text:string,margin:bigint,draw:bigint) {
  const fill=margin<0n ? Number((draw+margin)*1000n/draw)/10 : 100;
  return h('div',{class:'hc-balance','data-short':String(margin<0n)},text,
    h('div',{'aria-hidden':'true'},h('i',{style:{width:fill+'%'}})));
}

export function crewPower(r:Rescue,active:()=>boolean,paint:()=>void,reading:(text:string,deadline:number)=>void) {
  let report:SupplyCheck|undefined, message='',busy=false;
  const ready=(s:SupplyCheck)=>active() && Date.now()-s.at<45000 && (!s.n.rig || live.now()<s.n.rig.deadline);
  async function refresh() {
    if (busy || !active()) return;
    busy=true;report=undefined;message='Checking the station…';paint();
    try {
      const next=await supplyCheck(r);
      if (ready(next)) {
        report=next;message='';
        if (next.n.rig) reading(next.n.rig.text,next.n.rig.deadline);
      } else message='Reading expired. Check the station again.';
    } catch { message='Couldn’t verify the colony and its station. Check the call again.'; }
    finally {busy=false;paint();}
  }

  function render() {
    const box=h('div',{class:'hc-rig hc-power',role:'status'});
    const s=report;
    if (message) box.append(note(message));
    if (busy) return box;
    const again=row(button('refresh','Check supply again',refresh));
    if (!s || !ready(s)) {
      if (s) box.append(note('Power reading expired.'));
      box.append(again);
      return box;
    }
    const {n,routes}=s;
    const share=watts(n.target.share),same=r.home===n.target.id;
    const station=displayName(n.target.name,same?'Shared station':'Station serving '+n.name);
    box.append(h('strong',null,station),
      note(n.target.connections+' connected · '+share+' each'+(same?' · You share this station':'')),
      note(n.name+' · '+watts(n.local)+' local + '+share+' from the station · '+watts(n.load)+' in use'),
      balance((n.extra?'With the rig drawing '+watts(n.extra):'Current balance')+' · '+marginText(n.margin),n.margin,n.load+n.extra));
    if (n.rig?.step.activationBlocker==='no_ore') box.append(note('The rig also needs ore.'));
    if (n.margin<0n) box.append(note(n.needed===null?'The station limit prevents a full recovery.':
      'The whole station needs '+watts(n.needed)+' more to cover that gap.'));
    if (!routes) box.append(note('Couldn’t check your feeds.'));
    else {
      for (const f of routes.connected) box.append(note('Your '+watts(f.power)+' feed is connected here.'));
      if (!routes.canRoute) box.append(note('You need permission to connect a feed.'));
      else if (!leader.isLeader) box.append(note('Open the call where you unlocked your commander to connect power.'));
      else if (!routes.choices.length && n.margin<0n) box.append(note('You have no idle feed that can help this shift.'));
      else for (const choice of routes.choices) {
        const {f,forecast,lease}=choice;
        const amount=watts(f.power);
        const source=lease?lease.name+' · ~'+blocksToDuration(lease.end-routes.height)+' of rental left':
          (f.type==='dynamic'?'Variable':'Fixed')+' feed'+(f.sourceObjectId===r.playerId?' from your colony':'');
        const effect=share+' → '+watts(forecast.share)+' each · '+marginText(forecast.margin)+' for '+n.name;
        // Compare against the same initial station. The feed belongs to the
        // whole grid and is added only once in each projection.
        const next=nextPilot(n.target,n.margin,f.power);
        const after=next?'If another pilot connects · '+watts(next.share)+' each · '+marginText(next.margin)+' for '+n.name:'';
        const send=async()=>{
          if (busy || !leader.isLeader || !ready(s) || report!==s) return;
          const title='Connect '+amount;
          const term=lease?'Your rental keeps running at the same price.':'This uses your existing feed until it is disconnected.';
          const details=[r.playerId,r.address,f.id+' → '+n.target.id,r.owner,r.call.world,r.call.rig].filter(Boolean).join(' · ');
          if (!await confirmBox(title+'?',pilotName(r.playerId,'Commander')+' · '+source+' → '+station+'. '+
              effect+'. '+(after?after+'. ':'')+term+' You can’t use this feed elsewhere while connected.'+
              (n.extra?' '+n.name+' still needs to start the rig.':'')+
              (n.rig?.step.underRaid?' The raid still blocks this step.':''),title,'player',details)) return;
          if (busy || report!==s) return;
          busy=true;report=undefined;message='Checking the call and the station…';paint();
          try {
            const {msgs,review}=await chooseFeed(r,s,choice,()=>leader.isLeader && active());
            if (!active() || !leader.isLeader) throw Error('Call changed');
            const job=txq.enqueue(msgs,{account:r.account,playerId:r.playerId,source:'you',review,label:'Connect '+amount+' to '+station});
            message='Connection pending…';paint();
            await txq.waitFor(job.id);
            if (!active()) return;
            busy=false;
            await refresh();
          } catch {
            message='Connection unconfirmed. Check the call and the feed again.';
          } finally {busy=false;paint();}
        };
        box.append(note('Forecast · '+source),balance(effect,forecast.margin,n.load+n.extra));
        if (after) box.append(note(after));
        box.append(row(button('route-'+f.id,'Review '+amount,send)));
      }
    }
    box.append(again);
    return box;
  }
  return {refresh,render};
}
