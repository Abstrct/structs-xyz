/** Inspect a guildmate's actual station inside their original call. Quoting
 * a feed, connecting one and earning a shift are three separate actions. */
import { confirmBox, h } from '../core/dom';
import { blocksToDuration } from '../core/util';
import { live, type LiveTx } from '../chain/live';
import { gridRecord } from '../chain/lcd';
import { typeOf } from '../data/catalogue';
import { readyStep } from '../game/bridge';
import { stationFlow } from '../game/economy';
import { empire, touchedIds } from '../game/empire';
import { displayName, pilotName } from '../game/helionNames';
import { rigChoice } from '../game/rigChoice';
import { chooseFeed, lacksOre, supplyCheck, type PowerRequest, type Rescue, type SupplyCheck } from '../ui/economy/crewPower';
import { receivedPower } from '../ui/economy/crewReceipt';
import { marginText, nextPilot, tradePower as watts } from '../ui/economy/crewShare';
import { txq } from '../wallet/queue';
import { inactiveStep } from '../wallet/productionReview';
import { buttons, note, row } from './helionTools';

const button=buttons('supply-');
function balance(text:string,margin:bigint,draw:bigint) {
  const fill=margin<0n ? Number((draw+margin)*1000n/draw)/10 : 100;
  return h('div',{class:'hc-balance','data-short':String(margin<0n)},text,
    h('div',{'aria-hidden':'true'},h('i',{style:{width:fill+'%'}})));
}

export type Start=(kind:'mine'|'refine',id:string,valid:()=>boolean)=>Promise<void>;
export function crewPower(r:PowerRequest,context:()=>Rescue['call']|true|undefined,paint:()=>void,host?:{start:Start;go:(path:string)=>void},
  observe?:(rig:NonNullable<SupplyCheck['n']['rig']>)=>void) {
  type Incoming=Awaited<ReturnType<typeof receivedPower>>;
  const managed='shift' in r, target=managed?r.shift:r.call;
  const mine=!managed && r.playerId===r.owner;
  const active=()=>!!context();
  const evidence=()=>{
    const c=context();
    return c===true || c && JSON.stringify(c.replies);
  };
  const pilot=managed?displayName(r.pilot,'Helper'):pilotName(r.playerId,'Commander');
  const whose=managed?pilot+'’s':'Your';
  // This review expires in the open drawer. It cannot wait in a paused
  // queue or follow the commander to another signing tab.
  const hold=()=>txq.paused?'Orders paused. Resume orders to connect power.':
    !txq.signerHere?'Connect power where you unlocked your commander.':'';
  const watch=new Set<string>();
  let report:SupplyCheck|Incoming|undefined,message='',busy=false,revision=0,auto=0,stationId=r.home;
  const ready=(s:SupplyCheck)=>active() && s.at<=Date.now() && Date.now()-s.at<45000 && (!s.n.rig || live.now()<s.n.rig.deadline);
  const feeds=(s:SupplyCheck|Incoming)=>'deliveries' in s?s.deliveries:s.routes?.connected || [];
  // An incoming feed isn't permission to run. Match the live commander,
  // shift and station to the report before offering the normal field order.
  function launch(s:Incoming) {
    const p=empire.commander,{n}=s,step=n.rig?.step;
    if (!mine || !s.deliveries.length || !p?.fleet || !step || !inactiveStep(step) ||
        p.playerId!==r.owner || p.substationId!==n.target.id || p.connectionCapacity!==n.target.share ||
        p.capacity!==n.local || p.load+p.structsLoad!==n.load || n.margin<0n) return;
    const plan=readyStep(p,step.kind===1?'mine':'refine',step.structId);
    if (plan && plan.attempt===step.attempt && plan.progress===step.progress && plan.required===step.required &&
        plan.day===target.day && Number(plan.deadline)*1000===n.rig!.deadline)
      return {...plan,compare:!!rigChoice(p,plan.id)};
  }
  async function refresh() {
    if (busy || !active()) return;
    const start=revision;
    busy=true;report=undefined;message='Checking the station…';paint();
    try {
      const next=mine?await receivedPower(r,active):await supplyCheck(r,active);
      if (start===revision && ready(next)) {
        report=next;message='';stationId=next.n.target.id;
        if (!mine && next.n.rig) observe?.(next.n.rig);
        watch.clear();
        for (const f of feeds(next)) {
          watch.add(f.id);watch.add(f.controller);
        }
        for (const {f} of next.routes?.choices || []) watch.add(f.id);
      } else message='Reading expired. Check the station again.';
    } catch { message='Couldn’t verify the colony and its station. Check again.'; }
    finally {busy=false;paint();}
  }

  // A new station connection can dilute a share without moving the feed.
  // Refresh an open recipient view on that change, never the caller list
  // or a helper's set of possible orders. A fresh quote takes a new tap.
  function changed(tx?:LiveTx) {
    if (!report && !busy) return;
    if (tx && !tx.events.some(e=>{
      if (e.type==='EventGrid') {
        const g=gridRecord(e.data);
        return g && (g.objectId===stationId || g.field==='power' && watch.has(g.objectId) ||
          g.objectId===r.owner && ['capacity','load','structsLoad','ore'].includes(g.field));
      }
      if (e.type==='EventOwnerReactorDiversity') return touchedIds(e.type,e.data).includes(r.owner);
      return /Allocation|Substation|Production|Raid|Player|Planet|Struct/.test(e.type) &&
        touchedIds(e.type,e.data).some(id=>id===stationId || id===target.rig || id===target.world || id===r.owner || watch.has(id));
    })) return;
    revision++;
    if (!report) return;
    report=undefined;
    message='The colony changed. Check the supply again.';
    if (mine && tx && Date.now()-auto>5000 && active()) {auto=Date.now();void refresh();}
    else paint();
  }

  function render() {
    const box=h('div',{class:'hc-rig hc-power',role:'status'});
    const s=report;
    if (message) box.append(note(message));
    if (busy) return box;
    const again=row(button('refresh','Check supply again',refresh));
    if (!s || !ready(s)) {
      if (s) box.append(note('Power reading expired.'));
      if (!mine && hold()) box.append(note(hold()));
      box.append(again);
      return box;
    }
    const {n,routes}=s;
    const share=watts(n.target.share),same=r.home===n.target.id;
    const station=displayName(n.target.name,same?'Shared station':'Station serving '+n.name);
    box.append(h('strong',null,station),
      note(n.target.connections+' connected · '+share+' each'+(!mine && same?' · '+(managed?pilot+' shares':'You share')+' this station':'')));
    const step=n.rig?.step;
    const rig=step && typeOf(13+step.kind)?.defaultCosmeticName;
    const start=(name:string)=>n.name+(managed && r.auto?' may start '+name+' automatically.':' still needs to start '+name+'.');
    const impact=(power:bigint)=>{
      const without=stationFlow(n.target,-power);
      if (without && without.change<0n && !step?.solvedToday)
        box.append(note('Without this feed · '+marginText(n.margin+without.change)));
    };
    if ('deliveries' in s) {
      if (!s.deliveries.length) box.append(note('No recent crew feed verified.'));
      for (const f of s.deliveries) {
        box.append(note(f.name+' connected a feed · '+watts(f.power)+' now'));
        impact(f.power);
      }
      if (s.partial) box.append(note('Only the latest connections were checked.'));
    } else box.append(note(n.name+' · '+watts(n.local)+' local + '+share+' from the station · '+watts(n.load)+' in use'));
    box.append(balance((n.extra?'With the rig drawing '+watts(n.extra):'Current balance')+' · '+marginText(n.margin),n.margin,n.load+n.extra));
    if (step && !step.solvedToday && lacksOre(step)) box.append(note('The rig also needs ore.'));
    else if (rig && n.extra && n.margin>=0n && step && inactiveStep(step)) {
      const plan='deliveries' in s && launch(s);
      if (plan && host) {
        const valid=()=>report===s && ready(s) && JSON.stringify(launch(s))===JSON.stringify(plan);
        box.append(row(button('start',plan.compare?'Mine or refine?':'Start '+rig+' · ⚡ '+plan.charge,async()=>{
          if (busy || report!==s) return;
          if (!valid()) {changed();return;}
          if (plan.compare) return host.go('/live/'+plan.player+'/'+plan.id);
          busy=true;message='Checking '+rig+'…';paint();
          try { await host.start(plan.kind,plan.id,valid); }
          finally {
            busy=false;report=undefined;message='';paint();
          }
        })));
      } else box.append(note('Power ready · '+(mine?'Check '+rig+' before starting.':start(rig))));
    }
    if (step?.underRaid && !step.solvedToday) box.append(note('The raid still blocks this step.'));
    // Round a suggested contribution up to a whole watt. Keep actual
    // deliveries, reviews and margins exact.
    if (n.margin<0n) box.append(note(n.needed===null?'The station limit prevents a full recovery.':
      'Another '+watts((n.needed+999n)/1000n*1000n)+' at '+station+' would cover the gap.'));
    if (mine || routes?.connected.length) {
      const next=nextPilot(n.target,n.margin);
      if (next && next.margin!==n.margin && !step?.solvedToday)
        box.append(note('If another pilot connects · '+watts(next.share)+' each · '+marginText(next.margin)));
    }
    if (mine) {box.append(again);return box;}
    if (!routes) box.append(note('Couldn’t check '+(managed?whose:'your')+' feeds.'));
    else {
      for (const f of routes.connected) {
        box.append(note(whose+' '+watts(f.power)+' feed is connected here.'));
        impact(f.power);
      }
      if (!routes.canRoute) box.append(note((managed?pilot+' needs':'You need')+' permission to connect a feed.'));
      else if (!routes.choices.length && n.margin<0n) box.append(note((managed?pilot+' has':'You have')+' no idle feed that can help this shift.'));
      else for (const choice of routes.choices) {
        const {f,forecast,lease}=choice;
        const amount=watts(f.power);
        const source=lease?lease.name+' · ~'+blocksToDuration(lease.end-routes.height)+' of rental left':
          (f.type==='dynamic'?'Variable':'Fixed')+' feed'+(!managed && f.sourceObjectId===r.playerId?' from your colony':'');
        const effect=share+' → '+watts(forecast.share)+' each · '+marginText(forecast.margin)+' for '+n.name;
        // Compare against the same initial station. The feed belongs to the
        // whole grid and is added only once in each projection.
        const next=nextPilot(n.target,n.margin,f.power);
        const after=next?'If another pilot connects · '+watts(next.share)+' each · '+marginText(next.margin)+' for '+n.name:'';
        const send=async()=>{
          if (busy || hold() || !ready(s) || report!==s) return;
          // Someone may take the call or stand down during review, even
          // from another device belonging to this pilot. A promise never
          // changes an existing connection, but it can change the decision.
          const replies=evidence();
          const title='Connect '+amount;
          const term=(lease?whose+' rental keeps running at the same price. ':'')+
            (managed?pilot:'You')+' can’t use this feed elsewhere while connected.';
          const details=[r.playerId,r.address,f.id+' → '+n.target.id,r.owner,target.world,target.rig].filter(Boolean).join(' · ');
          if (!await confirmBox(title+'?',(managed?'Signing as ':'')+pilot+' · '+source+' → '+station+'. '+
              effect+'. '+(after?after+'. ':'')+term+
              (managed?' Paused pilots stay paused.':'')+
              (managed && (forecast.margin<0n || step?.underRaid)?'':n.extra?' '+start('the rig'):managed && step?.job?' Current work can finish.':'')+
              (step?.underRaid?' The raid still blocks this step.':''),title,'player',details)) return;
          if (busy || report!==s) return;
          const quote=revision;
          const current=()=>quote===revision && !hold() && !!replies && replies===evidence();
          if (!current()) {report=undefined;message=(hold()?'':(managed?'Pilot':'The call')+' changed. ')+'No order sent.';paint();return;}
          busy=true;report=undefined;message='Checking the pilot and the station…';paint();
          try {
            const {msgs,review}=await chooseFeed(r,s,choice,current);
            if (!current()) throw Error('Call changed');
            const job=txq.enqueue(msgs,{account:r.account,playerId:r.playerId,source:'you',review,label:'Connect '+amount+' to '+station});
            message='Connection pending…';paint();
            await txq.waitFor(job.id);
            if (!active()) return;
            busy=false;
            await refresh();
          } catch {
            message='Connection unconfirmed. Check the pilot and the feed again.';
          } finally {busy=false;paint();}
        };
        box.append(note('Forecast · '+source),balance(effect,forecast.margin,n.load+n.extra));
        if (after) box.append(note(after));
        if (!hold()) box.append(row(button('route-'+f.id,'Review '+amount,send)));
      }
      if (routes.choices.length && hold()) box.append(note(hold()));
    }
    box.append(again);
    return box;
  }
  return {refresh,render,changed,rig:()=>report && ready(report)?report.n.rig:undefined};
}
