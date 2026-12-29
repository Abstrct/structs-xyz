/** A decision on the current bridge. Visiting another player never selects
 * their wallet. The foundry and Operations share every authorization check. */
import { buttons as tools, row as buttons, tag } from './helionTools';
import '../styles/helionCrew.css';
import '../styles/helionHelpers.css';
import { h, portrait, toast } from '../core/dom';
import { live } from '../chain/live';
import { AMBIT_NAME, type Ambit } from '../data/catalogue';
import { controls, currentReading, orderLabel, orderStatus } from '../game/bridge';
import { formatDecimal, gridHealth, powerReserve } from '../game/economy';
import { blocksToDuration } from '../core/util';
import { empire, touchedIds, type PlayerState } from '../game/empire';
import { displayName, machineName, orderProblem } from '../game/helionNames';
import { replicants, sameAccount, type Role } from '../game/replicants';
import { roleOf, triage } from '../game/replicantPlan';
import { helperReport, readStation, sharedShift } from '../game/replicantWait';
import { keepFocus } from '../ui/keepFocus';
import { helperName, helperText, job, loadout, reviewBirth, reviewPause, reviewRole, reviewRules, roleNames as roles } from '../ui/replicantReview';
import { txq } from '../wallet/queue';
import type { VaultAccount } from '../wallet/vault';
import { wallet } from '../wallet/wallet';

type Host={advanced:()=>void; vault:()=>void; go:(path:string)=>void; rules?:boolean;
  visit?:(pilot:string,token:string)=>void; returnToken?:string};
type Report=ReturnType<typeof helperReport>;
type StationCheck={id:string;loading:boolean;station?:Awaited<ReturnType<typeof readStation>>};
type Funding={source:VaultAccount;valid:()=>boolean;panel?:ReturnType<typeof import('./helionCrewPower').crewPower>};
const tabs={crew:'Crew',foundry:'Foundry',orders:'Orders'};
const filters={all:'All',exceptions:'Attention',paused:'Paused',work:'Work',busy:'Open orders',waiting:'Waiting'};
const roleFilters={all:'All jobs',...roles};
type Filter=keyof typeof filters;
type JobFilter=keyof typeof roleFilters;
const matches=(r:Report,key:Filter)=>key==='all' || (key==='exceptions'?r.exception:key==='paused'?r.paused:
  key==='work'?!!r.work.length:key==='busy'?!!r.jobs.length:r.state==='report');
const work=(r:Report)=>r.work.map(line=>h('small',{class:'hrp-work'},line));
const keyOf=(a:VaultAccount)=>a.address+':';
const time=(at:number)=>{
  const date=new Date(at);
  if (!Number.isFinite(date.getTime())) return 'Time unavailable';
  const past=date.toDateString()!==new Date().toDateString()?date.toLocaleDateString()+' · ':'';
  return past+date.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
};
// Only a view can come back from a public world. Restore neither a previous
// batch selection nor an approval, even if a different vault reuses the index.
let visit=0;
let bookmark:{token:string;owner:VaultAccount;actor:VaultAccount;scope:string;planet:string;
  filter:Filter;job:JobFilter;scroll:number}|undefined;
const keys=<T extends object>(dict:T)=>Object.keys(dict) as Array<keyof T>;
const button=tools('rep:');
const card=(...items:HTMLElement[])=>h('section',{class:'hc-card'},items);
const note=(text:string)=>h('p',null,text.replace(/(\d) g\b/g,'$1\u00a0g'));
const title=(text:string)=>h('strong',null,text);
const jobMenu=(role:Role,change:(r:Role)=>void)=>
  buttons(...keys(roles).map(r=>button('role:'+r,roles[r],()=>change(r),r===role)));
const gateLabel=(gate:string)=>gate==='Queue paused'?'All orders paused':gate==='Vault locked'?'Commander locked':
  gate==='Another tab signs'?'Active in another tab':gate;

function intent(r:Report,commander:string) {
  const move=r.decision;
  if (r.underway && r.paused && move.kind==='blocked' && move.reason==='power')
    return 'Restore power. Current work can finish while paused.';
  if (r.wait && !r.rig?.running && move.kind==='blocked') return move.buildShortfall ? move.text+' · '+r.wait : r.wait;
  if (move.kind==='sweep') return 'Send '+formatDecimal(move.amount,6)+' g to '+displayName(commander,'your commander');
  if (move.kind==='build') return 'Build '+(move.type.defaultCosmeticName || move.type.type)+' · '+AMBIT_NAME[move.layer as Ambit];
  if (move.kind==='power') return 'Start '+(move.unit.type?.defaultCosmeticName || 'the machine');
  if (move.kind==='blocked' && move.text.startsWith('Refused move')) return 'Order refused · regrouping';
  return helperText(move.text).replace('Wait for Moves to settle','Orders in progress').replace('check Moves','check orders');
}

export function showHelpers(aside:HTMLElement,p:PlayerState,host:Host):()=>void {
  const owner=wallet.primary;
  if (!owner || owner.index!==0 || p.account!==0 || owner.address!==p.address ||
      owner.playerId!==p.playerId || !controls(p)) {
    aside.append(note('Select your primary commander to manage helpers.'),button('select','Choose commander',host.vault));
    return ()=>{};
  }
  const {playerId,planetId,address,guildId}=p;
  const scope=JSON.stringify([playerId,address,planetId,guildId]);
  const root=h('div',{class:'hc-crew hrp-team'}),progress=h('div',{role:'status'});
  aside.append(progress,root);
  let tab:keyof typeof tabs=host.rules?'orders':replicants.roster.length?'crew':'foundry';
  let role:Role='productive',filter:Filter='all',jobFilter:JobFilter='all';
  const picked=new Map<string,VaultAccount>();
  let change:VaultAccount|undefined, detail:VaultAccount|undefined;
  let check:StationCheck|undefined;
  let funding:Funding|undefined,choosing:VaultAccount|undefined;
  let results:{a:VaultAccount;ok:boolean;text:string}[]=[];
  let scroll=0,focus='',reveal=false;
  let closed=false,busy=false,message='',timer=0;
  const current=()=>{
    const a=empire.commander;
    return !closed && root.isConnected && !!a && controls(a) && sameAccount(wallet.active,owner) &&
      a.planetId===planetId && a.playerId===playerId && a.address===address && a.guildId===guildId;
  };
  const active=()=>current() && !document.hidden;
  if (host.returnToken && bookmark?.token===host.returnToken) {
    const saved=bookmark;
    bookmark=undefined;
    if (scope===saved.scope && sameAccount(saved.owner,owner) && sameAccount(wallet.account(saved.actor.index),saved.actor)) {
      filter=saved.filter;jobFilter=saved.job;detail=saved.actor;scroll=saved.scroll;
      if (empire.players.get(detail.playerId!)?.planetId!==saved.planet) message='The colony changed. Check the new report.';
      focus='back';
    } else message='The roster changed. Choose the helper again.';
  }
  const select=(next:keyof typeof tabs)=>{
    tab=next;change=detail=undefined;reveal=false;picked.clear();message='';aside.scrollTop=0;paint();
  };
  const back=()=>{
    if (busy) return;
    const actor=change || detail;
    if (!actor) return;
    const fromJob=!!change;
    if (change) change=undefined;
    else detail=undefined;
    reveal=false;message='';
    focus=keyOf(actor)+(fromJob?'job':'report');
    aside.scrollTop=detail?0:scroll;
    paint();
  };
  // The drawer's own Back arrow and the pad return through the same views.
  // Close always goes straight to the world.
  const headerBack=aside.querySelector('header [data-k="Back"]');
  const innerBack=(e:Event)=>{
    if (e instanceof KeyboardEvent && (e.key!=='Escape' || e.repeat)) return;
    if (e.defaultPrevented || !(detail || change) || !active() ||
        document.querySelector('.modal-back,.confirm-back,.palette,.pal-back,.vault-back,.guide-back')) return;
    e.preventDefault();e.stopImmediatePropagation();back();
  };
  const openReport=(actor:VaultAccount)=>{
    check=undefined;
    if (!detail) scroll=aside.scrollTop;
    tab='crew';detail={...actor};message='';reveal=false;aside.scrollTop=0;focus='back';paint();
  };
  const act=async(run:()=>Promise<unknown>,status='')=>{
    if (busy || !active()) return;
    busy=true;
    if (status) {
      progress.textContent=status;root.inert=true;aside.scrollTop=0;
    }
    try {await run();}
    catch(e) {if (current()) toast(helperText(orderProblem(e,'Unable to confirm. Check this colony before trying again.')),'warn');}
    finally {busy=false;progress.textContent='';root.inert=false;paint();}
  };
  const pause=(list:VaultAccount[],stop:boolean)=>void act(async()=>{
    const results=await reviewPause(owner,list,stop,active);
    if (!results || !active()) return;
    showResults(list,results,stop);
  });
  // Selecting a source only checks idle feeds. The active wallet stays
  // on the primary. A later confirmation can use exactly one pilot's key.
  const fund=async({a,p:target,rig}:Report,source:VaultAccount)=>{
    choosing=undefined;
    focus='source';
    const from=source.playerId && empire.players.get(source.playerId);
    if (!from || !rig || !target?.day || !active()) {paint();return;}
    const shift={world:target.planetId,day:target.day.day,until:Number(target.day.deadline)*1000,
      rig:rig.id,attempt:rig.attempt,station:target.substationId};
    const pilot=from.name,home=from.substationId,enabled=replicants.doctrine.enabled;
    const supplier={...source},hold=replicants.paused(a),paused=replicants.paused(supplier);
    const valid=()=>{
      const sender=empire.players.get(from.playerId),client=empire.players.get(target.playerId);
      return current() && detail===a && !change && wallet.unlocked && sameAccount(wallet.account(a.index),a) &&
        sameAccount(wallet.account(supplier.index),supplier) && replicants.paused(a)===hold && replicants.paused(supplier)===paused &&
        replicants.doctrine.enabled===enabled && !!sender && sender.address===supplier.address && sender.account===supplier.index &&
        sender.substationId===home && sender.name===pilot && sender.guildId===guildId && currentReading(sender) &&
        !!client && client.address===a.address && client.account===a.index && client.planetId===shift.world &&
        client.day?.day===shift.day && client.substationId===shift.station && client.guildId===guildId && currentReading(client);
    };
    const request:Funding=funding={source:supplier,valid};
    const here=()=>funding===request && valid() && !document.hidden || undefined;
    paint();
    try {
      const {crewPower}=await import('./helionCrewPower');
      if (!here()) return;
      request.panel=crewPower({shift,operator:address,pilot,auto:enabled && !hold,owner:target.playerId,guild:guildId,
        playerId:from.playerId,address:supplier.address,account:supplier.index,home:home || ''},here,paint);
      await request.panel.refresh();
      if (here()) root.querySelector('.hc-power')?.scrollIntoView({block:'nearest'});
    } catch {if (funding===request) {funding=undefined;message='Check the station again.';paint();}}
  };
  function showResults(list:VaultAccount[],report:{ok:boolean;text:string}[],stop:boolean) {
    results=report.map((r,i)=>({a:list[i],ok:r.ok,text:r.ok?helperText(r.text):
      r.text==='Helper changed'?'Helper changed':r.text==='Vault locked'?'Unlock to resume':'Preference not saved'}));
    const failures=results.filter(r=>!r.ok).length;
    message=results.length===1?helperName(list[0])+' · '+results[0].text:
      (results.length-failures)+' of '+results.length+' saved'+(failures?' · '+failures+(failures===1?' needs':' need')+' review':'');
    if (stop && results.some(r=>r.ok)) message+='. Queued orders are unchanged.';
    if (results.length===1) results=[];
    picked.clear();aside.scrollTop=0;focus=detail?'back':'filter:'+filter;
  }
  const summary=(r:Report)=>{
    if (r.state==='unknown') return 'Check outcome before acting';
    if (r.state==='interrupted') return 'Check the latest orders';
    if (r.state==='failed' && r.last) return orderStatus(r.last);
    if (r.state==='raid') return 'Visitor holds production';
    if (r.jobs.length) return r.jobs.length+' open order'+(r.jobs.length===1?'':'s');
    return intent(r,p.name || playerId);
  };
  const pickButton=(a:VaultAccount)=>{
    const chosen=picked.has(a.address);
    const buttonEl=button(keyOf(a)+'pick',chosen?'Selected':'Select',()=>{
      if (chosen) picked.delete(a.address);else picked.set(a.address,{...a});
      paint();
    },chosen);
    buttonEl.setAttribute('aria-label',(chosen?'Deselect ':'Select ')+helperName(a));
    return buttonEl;
  };
  const compact=(r:Report)=>{
    const {a}=r;
    const actor=r.p,world=displayName(actor?.planet?.Planet.name,'');
    return h('div',{class:'hrp-row','data-alert':String(r.exception)},
      h('button',{class:'hrp-open','data-k':'rep:'+keyOf(a)+'report',onclick:()=>openReport(a)},
        portrait(actor?.pfp,'sm player',a.address),
        h('span',null,title(helperName(a)),world && h('span',{class:'hrp-world'},' · '+world),
          h('small',null,roles[r.role]+(r.paused?' · Paused':'')+' · '+summary(r)),
          ...work(r))),
      pickButton(a));
  };
  const helper=(r:Report,reports?:Report[])=>{
    const full=!!reports;
    const {a,paused,gate,jobs,last}=r;
    const actor=r.p,key=keyOf(a);
    const balance=actor && currentReading(actor)?actor.ore+'\u00a0ore · '+formatDecimal(actor.alpha,6)+'\u00a0g':'';
    const label=(j:Report['jobs'][number])=>{
      if (!actor) return 'Helper order';
      if (j.status==='success' && !j.unknown && j.msgs?.length===1 && j.msgs[0].typeUrl.endsWith('.MsgStructBuildComplete'))
        return machineName(String(j.msgs[0].value.structId),actor,'Construction');
      return orderLabel(actor,j);
    };
    const priority=last?.unknown || last?.status==='failed'?last:undefined;
    const checking=last?.unknown || jobs.length;
    const messageTitle=last?.unknown?'Outcome unknown':jobs.length?'Open orders':r.decision.kind==='blocked'?'Waiting':'Next order';
    const box=card(h('div',{class:'hrp-id'},portrait(actor?.pfp,'sm player',a.address),
      h('div',null,title(helperName(a)),h('small',null,[roles[r.role],displayName(actor?.planet?.Planet.name,''),balance].filter(Boolean).join(' · ')))),
      ...work(r),
      h('div',{class:'hrp-intent','data-held':String(!!gate || r.exception)},
        h('small',null,gate?gateLabel(gate)+' · '+(checking?messageTitle:'Preview'):messageTitle),
        title(last?.unknown?label(last):jobs.length?summary(r):intent(r,p.name || playerId))));
    if (r.state==='interrupted') box.append(note('Check this colony before acting. The last attempt was interrupted.'));
    if (r.state==='raid') box.append(note('A visitor is holding production. Inspect the colony.'));
    if ((!gate || gate==='Another tab signs') && r.decision.kind==='blocked' && r.decision.buildShortfall)
      box.append(note('Construction can start automatically when power returns. Pause to hold off.'));
    if (!full) {
      for (const j of jobs) box.append(note((j.status==='pending'?'In flight':'Underway')+' · '+label(j)));
      const latest=priority || r.history[0];
      if (latest && !jobs.includes(latest)) box.append(note(label(latest)+' · '+(latest.unknown?'Check outcome':orderStatus(latest))));
    }
    const actions=buttons(button(key+(paused?'resume':'pause'),paused?'Resume':'Pause',()=>{
      if (paused && !wallet.unlocked) host.vault();
      else pause([a],!paused);
    }),button(key+'job','Job',()=>{
      if (!detail) scroll=aside.scrollTop;
      change={...a};role=r.role;focus='role:'+role;aside.scrollTop=0;paint();
    }));
    if (actor) actions.append(button(key+'watch','Visit',()=>{
      if (!active() || !sameAccount(wallet.account(a.index),a)) return;
      if (!host.visit) {host.go('/live/'+actor.playerId);return;}
      bookmark={owner:{...owner},actor:{...a},scope,planet:actor.planetId,filter,job:jobFilter,
        scroll:detail?scroll:aside.scrollTop,token:'helper-return:'+(++visit)};
      host.visit(actor.playerId,bookmark.token);
    }));
    if (full && a.playerId) actions.append(button(key+'refresh','Refresh',()=>void act(async()=>{
      if (!sameAccount(wallet.account(a.index),a)) return;
      const start=Date.now();
      await empire.refresh(a.playerId);
      const updated=helperReport(replicants,a).p;
      message=updated && currentReading(updated) && updated.readAt>=start?'Colony report updated.':'Waiting for a fresh report.';
      focus=key+'refresh';
    },'Checking the colony…')));
    if (!full) actions.append(pickButton(a),button(key+'report','Report',()=>openReport(a)));
    box.append(actions);
    if (full) {
      if (actor && currentReading(actor) && !actor.gridPending) {
        const {headroom}=gridHealth(actor);
        box.append(note(powerReserve(headroom)+' · Read at '+time(actor.readAt)));
        const shared=r.rig && sharedShift(r,reports,check?.station);
        if (shared) {
          const {id,plan}=shared;
          const current=check?.id===id && check;
          const watts=(n:bigint)=>formatDecimal(n,3)+' W';
          const gap=(n:bigint)=>n>0n?watts(n)+' short':'Enough power';
          if (plan) {
            const {station,flow,needed,rows}=plan;
            box.append(tag('Shared station · '+station.connections+' connected'),
              note('If the station gained '+watts(needed)+' for '+helperName(a)+', each share would rise from '+
                watts(station.share)+' to '+watts(flow.share)+'. One more pilot would leave '+watts(flow.next)+' each.'));
            for (const x of rows) box.append(h('div',{class:'hrp-proof'},
              title(helperName(x.a)+' · '+x.rig+(x.gate?' · '+gateLabel(x.gate):'')),
              h('small',null,gap(x.short)+' · With one more pilot · '+gap(x.after)),
              ...(!sameAccount(x.a,a)?[button(keyOf(x.a)+'shared','Check '+helperName(x.a),()=>openReport(x.a))]:[])));
          } else if (current) box.append(note(current.loading?'Checking the shared station…':
            shared.capped?'The station limit keeps this rig short.':'Check the station and helper readings again.'));
          if (!current || !current.loading) box.append(buttons(button(key+'station',current?'Check station again':'Compare helpers',async()=>{
            if (!active() || busy) return;
            const request:StationCheck={id,loading:true};
            check=request;
            paint();
            request.station=await readStation(id).catch(()=>undefined);
            request.loading=false;paint();
          })));
        }
      }
      if (funding && !funding.valid()) funding=undefined;
      if (actor?.guildId===guildId && wallet.unlocked && (r.rig && actor.substationId || funding)) {
        const selecting=choosing===a;
        const label=(x:VaultAccount)=>helperName(x)+' · '+(x.index?roles[roleOf(x)]:'Commander');
        box.append(tag('Power for '+helperName(a)),buttons(button('source',selecting?'Cancel':funding?
          (r.rig?'Change pilot · '+label(funding.source):'Close supply'):'Choose a supply pilot',()=>{
          funding=undefined;choosing=!selecting && r.rig?a:undefined;focus='source';paint();
        },selecting)));
        if (selecting) {
          const sources=[owner,...replicants.roster].filter(x=>{
            const p=x.playerId && empire.players.get(x.playerId);
            return p && p.playerId!==a.playerId && p.address===x.address && p.guildId===guildId && currentReading(p);
          });
          box.append(sources.length?buttons(...sources.map(x=>button(keyOf(x)+'supply',label(x),()=>void fund(r,x)))):
            note('No other pilot has a fresh report.'));
        }
        if (funding) box.append(funding.panel?.render() || note('Checking feeds…'));
      }
      if (a.playerId) {
        const disclosure=h('details',{class:'hc-identity',open:reveal || undefined},
          h('summary',{'data-k':'rep:'+key+'identity'},'Check identity'),note('Pilot '+a.playerId));
        disclosure.ontoggle=()=>{if(disclosure.isConnected)reveal=disclosure.open;};
        box.append(disclosure);
      }
      box.append(tag('Recent orders'));
      if (r.interrupted) box.append(note(time(r.interrupted)+' · Last attempt interrupted. No confirmation.'));
      if (r.until>live.height && !last?.unknown) box.append(note('New decisions on hold for about '+blocksToDuration(r.until-live.height)+'.'));
      if (last?.unknown) box.append(note('This order will not be sent again. Inspect the colony before taking action.'));
      const history=[...new Set([...jobs,...(priority?[priority]:[]),...r.history.slice(0,5)])];
      if (!history.length) box.append(note('No orders recorded here for this helper.'));
      for (const j of history) box.append(h('div',{class:'hrp-proof'},title(label(j)),
        h('small',null,time(j.updatedAt)+' · '+(j.unknown?'Outcome unknown':orderStatus(j)))));
      box.append(note(paused?'Future decisions are paused. Existing orders, ongoing work and permissions remain.':
        'Pause stops future decisions on this device. Orders already sent remain in force.'));
    }
    return box;
  };
  const roster=(body:HTMLElement)=>{
    const all=replicants.roster.map(a=>helperReport(replicants,a));
    const rolesShown=all.filter(r=>jobFilter==='all' || r.role===jobFilter);
    const visible=rolesShown.filter(r=>matches(r,filter));
    // A refreshed or reassigned helper must be selected again. It cannot
    // silently return to a bulk operation when it re-enters a filter.
    for (const [key,a] of picked) if (!visible.some(r=>sameAccount(r.a,a))) picked.delete(key);
    const selection=visible.filter(r=>picked.has(r.a.address)).map(r=>r.a);
    const large=all.length>=6;
    const group=replicants.doctrine.enabled?gateLabel(all.find(r=>!r.paused)?.gate || ''):'Orders off';
    body.append(tag(all.length+(all.length===1?' helper':' helpers')+' · '+(group || 'Orders on')));
    if (large || jobFilter!=='all') body.append(buttons(...keys(roleFilters).map(k=>button('jobs:'+k,roleFilters[k],()=>{
      jobFilter=k;picked.clear();paint();
    },jobFilter===k))));
    body.append(buttons(...keys(filters).filter(f=>large || f!=='waiting' || filter===f).map(f=>
      button('filter:'+f,filters[f]+(large?' '+rolesShown.filter(r=>matches(r,f)).length:''),()=>{
        filter=f;picked.clear();paint();
      },filter===f))));
    if (results.length) {
      const list=h('div',{class:'hrp-outcomes'},button('dismiss','Dismiss results',()=>{results=[];message='';paint();}));
      for (const x of [...results].sort((a,b)=>Number(a.ok)-Number(b.ok))) {
        const caption=helperName(x.a)+' · '+x.text;
        const entry=all.some(r=>sameAccount(r.a,x.a))?button(keyOf(x.a)+'result',caption,()=>openReport(x.a)):note(caption);
        entry.dataset.ok=String(x.ok);list.append(entry);
      }
      body.append(list);
    }
    if (selection.length || large && visible.length) {
      const each=selection.length===visible.length;
      const controls=buttons(button('group:all',each?'Clear':'Select shown',()=>{
        picked.clear();
        if (!each) for (const {a} of visible) picked.set(a.address,{...a});
        paint();
      }));
      for(const stop of [true,false]) {
        const actors=selection.filter(a=>replicants.paused(a)!==stop);
        if(actors.length) controls.append(button('group:'+(stop?'pause':'resume'),
          (stop?'Pause ':'Resume ')+actors.length,()=>pause(actors,stop)));
      }
      controls.classList.add('hrp-selection');
      body.append(controls);
    }
    if (!visible.length) body.append(note(all.length?'No matching helpers.':'Choose a job in the Foundry to create your first helper.'));
    if (large) {
      for (const reason of keys(triage)) {
        const matching=visible.filter(r=>r.state===reason);
        if (matching.length) body.append(tag(triage[reason]+' · '+matching.length),...matching.map(compact));
      }
    } else body.append(...visible.map(r=>helper(r)));
    if (all.length) body.append(note('Pause holds future decisions on this device. Queued orders, work in progress and existing permissions stay in effect.'));
  };
  const foundry=(body:HTMLElement)=>{
    const d=replicants.doctrine, creating=replicants.births.some(b=>!b.done && !b.error);
    body.append(tag(change?'Reassign '+helperName(change):'Create a replicant'),jobMenu(role,r=>{role=r;paint();}));
    const model=card(title(roles[role]),note(helperText(job(role,d,playerId))),tag('Build plan'),note(loadout(role)));
    const target=change;
    if (target) {
      model.append(tag('Next if running'),note(intent(helperReport(replicants,target,role),p.name || playerId)));
      const tools=buttons(button('cancel',detail?'Back to report':'Back to crew',back));
      if (role!==target.role && wallet.unlocked) tools.append(button('assign','Change job',()=>void act(async()=>{
        if (!await reviewRole(owner,target,role,active)) return;
        if (active() && sameAccount(wallet.account(target.index),{...target,role})) {
          if (detail) detail={...target,role};
          change=undefined;picked.clear();reveal=false;results=[];
          message=helperName(target)+' · Assigned as '+roles[role];focus=keyOf(target)+'job';
        }
      })));
      model.append(tools);
    } else {
      model.append(note(d.delegate?'Full permissions for '+displayName(p.name,'your commander')+'.':'No delegation.'),
        note('Your helper will request a planet and a portrait. '+(d.enabled?'Shared orders start after signup.':'Shared orders are off.')));
      if (creating) model.append(note('Registering your helper…'));
      else if (!guildId) model.append(button('guild','Join a guild',()=>host.go('/guild')));
      else if (wallet.unlocked) model.append(button('create','Review new helper',()=>void act(async()=>{
        if (await reviewBirth(role,active) && active()) {select('crew');message='Registered · check the new colony for its first orders.';}
      },'Preparing a new helper…')));
    }
    body.append(model);
  };
  const paint=()=>{
    if (closed || document.hidden) return;
    if (!current()) {root.replaceChildren(note('Commander changed. Reopen Replicants from your bridge.'));return;}
    if (busy) return;
    const actor=change || detail;
    if (actor && !sameAccount(wallet.account(actor.index),actor)) {
      change=detail=undefined;reveal=false;focus='filter:'+filter;
      message='Helper changed. Choose the current colony.';
    }
    const body=h('div');
    if (!change && !detail) body.append(buttons(...keys(tabs).map(t=>button('tab:'+t,tabs[t],()=>select(t),t===tab))));
    if (message) body.append(h('p',{class:'hrp-result',role:'status'},message));
    if (!wallet.unlocked) body.append(button('unlock','Unlock commander',host.vault));
    if (!change && !detail && tab!=='orders') {
      for (const b of replicants.births) {
        if (!b.error || !b.address || b.owner!==owner.address) continue;
        const a=wallet.account(b.index);
        if (!a || a.address!==b.address) continue;
        body.append(card(title(displayName(b.name,'New helper')+' · Signup interrupted'),
          note(a.role==='key'?'Account saved without standing orders. Check it before trying again.':
            'Some orders may already be underway. Check the colony before trying again.'),
          a.role==='key'?button(keyOf(a)+'vault','Check account',host.vault):button(keyOf(a)+'signup','Check colony',()=>openReport(a))));
      }
    }
    if (tab==='foundry' || change) foundry(body);
    else if (detail) {
      const actor=detail;
      const nav=buttons(button('back','Back to crew',back));
      const report=helperReport(replicants,actor);
      const reports=filter==='exceptions' || report.rig?replicants.roster.map(a=>helperReport(replicants,a)):[];
      if (filter==='exceptions') {
        const issues=reports.filter(r=>r.exception && (jobFilter==='all' || r.role===jobFilter));
        const sorted=keys(triage).flatMap(reason=>issues.filter(r=>r.state===reason));
        const index=sorted.findIndex(r=>sameAccount(r.a,actor));
        const next=sorted[index+1] || sorted[0];
        if (next && !sameAccount(next.a,actor))
          nav.append(button('next:'+next.a.address,'Next · '+helperName(next.a),()=>openReport(next.a)));
      }
      body.append(nav,helper(report,reports));
    }
    else if (tab==='crew') roster(body);
    else {
      const d=replicants.doctrine;
      // Keep confirmation inside Orders. A global toast obscures the pilot's
      // name if the commander immediately returns to an affected helper.
      const save=(patch:Parameters<typeof reviewRules>[0])=>void act(()=>reviewRules(patch,active,()=>{
        message=patch.enabled===undefined?'New helper rules saved.':patch.enabled?'Shared orders on.':'Shared orders off.';
      }));
      const order=card(title('Shared orders · '+(d.enabled?'On':'Off')),
        note('When on, unpaused helpers build, power machines and leave depleted worlds.'),
        ...keys(roles).map(r=>note(roles[r]+' · '+helperText(job(r,d,playerId)))));
      if (txq.paused) order.append(button('queue','All orders paused · Review',()=>host.go('/ops/queue')));
      if (wallet.unlocked) order.append(button('orders',d.enabled?'Stop shared orders':'Review shared orders',
        ()=>save({enabled:!d.enabled})));
      const grant=card(title('New helpers'),note(d.delegate?'Future helpers give you full permissions.':'Future helpers keep control of their own colony.'));
      if (wallet.unlocked) grant.append(button('delegate',d.delegate?'Stop new grants':'Review delegation',
        ()=>save({delegate:!d.delegate})));
      body.append(order,grant,note('Commander autopilot is '+(d.commanderAutopilot?'on.':'off.')+' Pauses and existing grants stay in effect.'));
    }
    body.append(button('advanced','Advanced controls',host.advanced));
    const fallback=()=>root.querySelector<HTMLElement>('[data-k="rep:filter:'+filter+'"]');
    if (!root.firstElementChild?.isEqualNode(body)) keepFocus(root,()=>root.replaceChildren(body),fallback);
    if (focus) {
      const el=root.querySelector<HTMLElement>('[data-k="'+CSS.escape('rep:'+focus)+'"]') || fallback();
      focus='';
      el?.focus({preventScroll:true});
      el?.scrollIntoView({block:'nearest'});
    }
  };
  const refresh=()=>{if (!closed && !timer) timer=window.setTimeout(()=>{timer=0;paint();},150);};
  // A new connection can change the comparison even when a station cap
  // leaves every helper's current share unchanged.
  const retire=()=>{if (check) {check={id:check.id,loading:false};refresh();}};
  const off=[wallet.onChange(refresh),replicants.onChange(refresh),empire.onChange(refresh),live.onState(refresh),txq.onChange(refresh),
    live.onReconnect(()=>{retire();funding?.panel?.changed();}),live.onTx(tx=>{
      funding?.panel?.changed(tx);
      const id=check && (check.station || check.loading) && check.id;
      if (id && tx.events.some(e=>touchedIds(e.type,e.data).includes(id))) retire();
    })];
  document.addEventListener('visibilitychange',refresh);
  document.addEventListener('keydown',innerBack,true);
  headerBack?.addEventListener('click',innerBack,true);
  const tick=setInterval(refresh,15000);
  paint();
  return ()=>{closed=true;clearTimeout(timer);clearInterval(tick);off.forEach(stop=>stop());
    document.removeEventListener('visibilitychange',refresh);document.removeEventListener('keydown',innerBack,true);
    headerBack?.removeEventListener('click',innerBack,true);};
}
