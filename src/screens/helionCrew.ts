/** One crew drawer on the bridge. A message can report an offer. Only a new
 * reading of the original rig can tell us whether today's step counted. */
import '../styles/helionCrew.css';
import { h, confirmBox, portrait, toast } from '../core/dom';
import { live, type LiveTx } from '../chain/live';
import { store } from '../chain/store';
import { powerOf } from '../chat/model';
import { controls, currentReading } from '../game/bridge';
import { displayName, machineName, pilotName, reportText, worldName } from '../game/helionNames';
import { validId } from '../game/depotId';
import { touchedIds, type PlayerState } from '../game/empire';
import { answer, ask, calledRig, calls, choices, coverage, crewBalance, openCall, volunteers,
  needs, type Call, type Need } from '../game/helionCrew';
import { crewStatus, rigReading } from '../game/helionLife';
import { voyageNetwork } from '../game/voyageNetwork';
import { keepFocus } from '../ui/keepFocus';
import { channel, postToLobby } from '../ui/watch/chat';
import { crew, signals } from '../ui/war/signals';
import { txq } from '../wallet/queue';
import { playerOfUser, type Outgoing } from '../chat/format';
import { crewLine, readCrewStep } from '../game/helionCrewReport';
import { access, enter } from './helionCrewEntry';
import { escortDesk } from './helionCrewEscort';
import { orbitWatch, type View } from './helionCrewScout';
import { button,note,row,tag } from './helionTools';

type Host={go:(path:string)=>void; close:()=>void; rig?:string; eventId?:string;
  follow:(id:string,call:string)=>void;
  start:import('./helionCrewPower').Start;
  cover:View['cover'];
  chart:(eventId?:string)=>void; visit:(pilot:string,token:string,focus?:(p:PlayerState)=>string|undefined)=>void};
type Lobby=NonNullable<ReturnType<typeof channel>>;
type Admissions=ReturnType<typeof import('./helionAdmissions').admissions>;
type Supply=ReturnType<typeof import('./helionCrewPower').crewPower>;
type Scout=ReturnType<typeof orbitWatch>;
const {empire,wallet,comms}=crew;
const card=(title:string,...items:HTMLElement[])=>h('section',{class:'hc-card'},h('strong',null,title),items);
const sender=(d:Lobby,id:string)=>id===d.me?'You':displayName(crew.comms.nameOf(id,d.room),'Guild member');
const guild=(id:string)=>displayName(store.guildName(id),'Your guild');
const audience=(d:Lobby)=>JSON.stringify([d.account,d.me,d.guild,d.player,d.alias,d.roomId]);
const identity=(c:Call)=>JSON.stringify([c.id,c.sender,c.world,c.rig,c.day,c.need,c.openedAt,c.until,c.subject]);
const repliesTo=(c:Call)=>JSON.stringify([c.replies,c.scan,c.idea]);
// Other pilots may read this outside Helion. "Your homeworld" would refer
// to the reader's colony there, rather than the pilot who sent the request.
const sharedWorld=(world:string,p:PlayerState)=>{
  const label=worldName(world,p);
  return label==='your homeworld'?displayName(p.name,'A guild member')+'’s world':label;
};
const ownerOf=(c:Call,guildId:string)=>{
  const id=store.homeOf.get(c.world),pilot=id && store.players.get(id);
  if (id && validId(id,'1-') && pilot && pilot.id===id && pilot.guildId===guildId && pilot.planetId===c.world) return pilot;
};
const caller=(d:Lobby,c:Call,id:string)=>c.sender==='@'+id+':'+comms.server &&
  d.room.members.get(c.sender)?.membership==='join';
const mark=(d:Lobby,c:Call)=>({audience:audience(d),session:comms.session,identity:identity(c),eventId:c.id});
type Focus=ReturnType<typeof mark>;
const matches=(d:Lobby,f:Focus)=>f.session===comms.session && f.audience===audience(d);
function activeCall(d:Lobby,trip:Focus,owner:string) {
  const room=channel(crew),now=Date.now();
  if (room && room.room===d.room && matches(room,trip))
    return calls(room.room,room.guild,now).find(c=>identity(c)===trip.identity && openCall(c,now) && caller(room,c,owner));
}

// Recheck the pilot's request even if the officer leaves the drawer while
// waiting to sign. A new session, room, home or assignment ends this watch.
function* powerCalls(p:PlayerState,station:string) {
  const {guildId,playerId,address,account}=p;
  const d=channel(crew),now=Date.now();
  if (!d || d.guild!==guildId) return;
  for (const call of calls(d.room,guildId,now)) {
    if (call.need!=='Power needed' || !call.rig || !openCall(call,now)) continue;
    const owner=ownerOf(call,guildId);
    if (!owner || owner.substationId!==station || !caller(d,call,owner.id)) continue;
    const id=owner.id,trip=mark(d,call);
    yield {call,owner:id,guild:guildId,playerId,address,account,home:p.substationId,current:()=>{
      const pilot=ownerOf(call,guildId);
      return pilot?.id===id && pilot.substationId===station && !!activeCall(d,trip,id);
    }};
  }
}
const allowed=(d:Lobby)=>!d.room.power || powerOf(d.room,d.me)>=(d.room.power.events?.['m.room.message'] ?? d.room.power.events_default ?? 0);
const remaining=(c:Call,now:number)=>Math.ceil((c.until-now)/60000)+' min left';
const offers=(c:Call)=>volunteers(c).length;
const involved=(c:Call,me:string)=>c.sender===me || volunteers(c).some(r=>r.sender===me);
const sent='Sent to the guild lobby.';
const tabs=['Calls','Coverage','Members'] as const;
// No chat in URLs or persistent storage. Only the matching return trip may
// consume this bookmark, even when a different room contains the same id.
let trip=0, bookmark:{token:string; focus:Focus; tab:typeof tabs[number]; filter?:Need; openOnly:boolean; mineOnly:boolean}|undefined;

function progress(p:PlayerState,id:string,day?:string) {
  const rig=p.structs.get(id);
  if (!currentReading(p)) return 'Waiting for a fresh rig report.';
  if (day && day!==p.day?.day) return 'The shift changed. Check the ship log for that day.';
  if (!rig || rig.destroyed || rig.locationId!==p.planetId) return 'This rig is no longer here.';
  const step=rigReading(p,rig,live.now());
  if (!step) return 'Waiting for today’s step report.';
  if (step.activationBlocker==='bound_elsewhere') return 'Another rig has this shift.';
  if (rig.online!==step.online) return 'Checking shift…';
  const status=crewStatus(step,p.gridPending?undefined:p.online);
  const text=step.solvedToday && !step.progress?(step.kind===1?'Mining':'Refining')+' shift complete today.':
    machineName(id,p)+' · '+step.progress+'/'+step.required+' · '+status;
  return {text,step};
}
const describe=(reading:string|{text:string})=>note(typeof reading==='string'?reading:reading.text);

export function showCrew(aside:HTMLElement,p:PlayerState,host:Host):()=>void {
  const {guildId,playerId,address,account,planetId}=p;
  const root=h('div',{class:'hc-crew'});
  let wanted=host.eventId, filter:Need|undefined;
  let focus:Focus|undefined, lost=false, feedback='', comparing=false;
  let reading:{focus:Focus;owner:string;call:Call;pending:boolean;at:number;height:number;
    changed?:boolean;result?:Awaited<ReturnType<typeof readCrewStep>>}|undefined;
  let supply:Supply|undefined, inspectedStation:string|undefined;
  let scout:{trip:Focus;owner:string;render:Scout}|undefined;
  const sending=h('div',{role:'status',class:'hc-sending'});
  aside.append(sending,root);
  let tab:typeof tabs[number]='Calls', busy=false, closed=false, openOnly=false, mineOnly=false;
  let stopSightings:(()=>void)|undefined;
  let entryError='';
  let admissions:Admissions|undefined, failed=false, limit=5;
  const current=()=>{
    const a=empire.commander;
    return !closed && root.isConnected && a && controls(a) && a.guildId===guildId && a.playerId===playerId &&
      a.account===account && a.address===address && a.planetId===planetId?a:null;
  };
  const ready=()=>{
    const a=current();
    return a && currentReading(a) && wallet.unlocked && !document.hidden?a:null;
  };
  const link=(label:string,path:string)=>button(path,label,()=>host.go(path));
  const select=(d:Lobby,c:Call)=>{
    focus=mark(d,c);reading=undefined;supply=undefined;lost=false;feedback='';comparing=false;aside.scrollTop=0;paint();
  };
  const back=()=>{
    const id=focus?.eventId;
    focus=undefined;reading=undefined;supply=undefined;lost=false;aside.scrollTop=0;paint();
    const key=id && '[data-k="'+CSS.escape('crew-read-'+id)+'"]';
    const el=key && root.querySelector<HTMLElement>(key) || root.querySelector<HTMLElement>('[data-k="crew-'+tab+'"]');
    el?.focus({preventScroll:true});
    el?.scrollIntoView({block:'center'});
  };
  const headerBack=aside.querySelector('header [data-k="Back"]');
  const innerBack=(e:Event)=>{
    if (e instanceof KeyboardEvent && (e.key!=='Escape' || e.repeat)) return;
    if (e.defaultPrevented || !(focus || lost) || !current() || document.hidden ||
        document.querySelector('.modal-back,.confirm-back,.palette,.pal-back,.vault-back,.guide-back')) return;
    e.preventDefault();e.stopImmediatePropagation();back();
  };
  let interaction=0;
  const moved=()=>{interaction++;};
  const fresh=(d:Lobby,c:Call)=>{
    const next=channel(crew);
    return !!current() && !document.hidden && next && audience(next)===audience(d) &&
      calls(next.room,guildId,Date.now()).find(x=>identity(x)===identity(c));
  };
  const send=async(dest:Lobby,message:Outgoing,valid:(a:PlayerState,lobby:Lobby)=>boolean,call?:Call,verify?:()=>Promise<boolean>)=>{
    if (busy) return;
    busy=true;
    feedback='';
    const start=interaction, session=comms.session;
    let accepted='';
    const update=(text:string,tone:'player'|'warn')=>{
      if (call && current() && focus?.identity===identity(call)) feedback=text;
      else if (current()) toast(text,tone);
    };
    try {
      const result=await postToLobby(crew,message,()=>{
        const a=ready(), lobby=channel(crew);
        return !!a && !!lobby && interaction===start && audience(dest)===audience(lobby) && valid(a,lobby);
      },async({alias,player})=>{
        const who=displayName(p.name,'Your commander'),room=guild(guildId);
        const action=message.body.split(' · ')[1] || 'Reply';
        const summary=call?((call.sender===dest.me?'Close your call':'Reply to '+sender(dest,call.sender))+' about '+call.need+' at '+worldName(call.world,p)+'. '+
          message.body.slice('Guild Watch · '.length)+'.'):(action+' at '+worldName(planetId,p)+(host.rig?' · '+machineName(host.rig,p):'')+
          '. The call lasts up to one hour.');
        const scope=action==='Escort idea'?' You’re sharing a design. The choice stays with the owner.':
          call?.need==='Power needed' && action==='I can help'?' This reply sends no power.':
          call?.need==='Power needed' && action==='Standing down'?' Any connected feed stays in place.':'';
        const payload=message.guildWatch;
        const context=call?'Reply to '+call.sender+' · '+call.world:payload?
          payload.guild+' · '+payload.world+(payload.rig?' · '+payload.rig+' · day '+payload.day:''):'';
        const confirmed=await confirmBox('Send to the guild?',who+' → '+room+' lobby. '+summary+scope,'Send','player',
          player+' → '+alias+'\n'+context+'\n'+message.body);
        if (confirmed && verify) {
          sending.textContent=action==='Escort idea'?'Checking the rig…':'Checking orbit again…';
          if (!await verify()) return false;
        }
        if (confirmed && current()) sending.textContent='Sending to the guild…';
        return confirmed;
      },call?undefined:id=>{accepted=id;});
      if (typeof result!=='string') {
        if (accepted && current() && !document.hidden && interaction===start && session===comms.session &&
            !focus && tab==='Calls' && !lost) {
          const lobby=channel(crew),now=Date.now(),draft=message.guildWatch;
          const request=lobby && audience(dest)===audience(lobby) && calls(lobby.room,guildId,now).find(c=>
            c.id===accepted && c.sender===lobby.me && c.body===message.body && openCall(c,now) &&
            draft && c.world===draft.world && c.rig===draft.rig && c.day===draft.day && c.until===draft.until);
          if (request && lobby) {
            select(lobby,request);
            feedback=sent;
            return;
          }
        }
        update(sent,'player');
      } else if (result!=='cancelled') {
        const next=call && fresh(dest,call);
        update(next && !openCall(next,Date.now())?'Call ended. No reply sent.':'Call or access changed. Review the latest replies.','warn');
      }
    } catch { update('Send unconfirmed. Check Comms before retrying.','warn'); }
    finally { sending.textContent='';busy=false; paint(); }
  };

  function home(a:PlayerState) {
    return a.planet?.Planet.id===planetId && a.planet.Planet.owner===playerId &&
      ['active','0'].includes(a.planet.Planet.status) && validId(planetId,'2-');
  }
  function rigDay(a:PlayerState) {
    if (!host.rig) return;
    const rig=a.structs.get(host.rig);
    if (rig?.locationId===planetId && (rig.typeId===14 || rig.typeId===15) && rig.built && !rig.destroyed &&
        Number(a.day?.deadline)*1000>live.now()) return a.day?.day;
  }
  function compose(a:PlayerState,d:Lobby|null) {
    const id=host.rig,day=rigDay(a);
    const box=card('Call for help · '+(id?machineName(id,a):worldName(planetId,a)));
    if (id) box.append(describe(progress(a,id)),button('return','Back to rig',host.close));
    if (!d) {
      const options=access(a);
      box.append(note(entryError || options.text));
      if (options.action) box.append(button('join',options.action.label,async()=>{
        const pilot=ready();
        if (busy || !pilot) return;
        busy=true;entryError='';
        try {
          entryError=await enter(pilot,guild(guildId),ready,()=>{sending.textContent='Connecting to your crew…';}) || '';
        } finally {sending.textContent='';busy=false;paint();}
      }));
      box.append(row(link('Open Comms','/comms'),button('chart','Find guild worlds',()=>host.chart())));
      return box;
    }
    if (!allowed(d) || !ready() || !home(a) || id && !day) {
      box.append(note(!allowed(d)?'You can read this lobby. Ask a guild officer for posting rights.':
        !wallet.unlocked?'Unlock your commander to call for help.':'Waiting for a fresh home report.'));
      return box;
    }
    const draft=(need:Need)=>{
      const request=ask(guildId,need,planetId,id,Date.now(),day?Number(a.day!.deadline)*1000:undefined,day,
        {world:sharedWorld(planetId,a),rig:id && machineName(id,a)});
      if (!request) { toast('The watch changed. Check the day again.','warn'); return; }
      void send(d,{msgtype:'m.text',body:request.body,guildWatch:request.guildWatch},next=>home(next) && request.until>Date.now() &&
        rigDay(next)===day && (!day || request.until<=Number(next.day?.deadline)*1000));
    };
    box.append(note('What do you need? Review your call before it goes to the guild.'),
      row(...needs.map(need=>button(need,need,()=>draft(need)))));
    return box;
  }

  function board(body:HTMLElement,a:PlayerState,d:Lobby,all:Call[],now:number) {
    const liveCalls=all.filter(c=>openCall(c,now));
    const mine=liveCalls.filter(c=>involved(c,d.me));
    const groups=coverage(mineOnly?mine:liveCalls,now,filter,openOnly);
    const count=liveCalls.filter(c=>!offers(c)).length;
    body.append(h('div',{class:'hc-summary'},h('strong',null,mineOnly?'My watch':count+(count===1?' call':' calls')+' unfilled'),
      button('chart','Show worlds',()=>host.chart())),
      row(button('unfilled','Unfilled only',()=>{openOnly=!openOnly;mineOnly=false;limit=5;paint();},openOnly),
        button('mine','My watch · '+mine.length,()=>{mineOnly=!mineOnly;openOnly=false;limit=5;paint();},mineOnly)),
      row(...needs.map(n=>button('filter-'+n,n,()=>{
          filter=filter===n?undefined:n;limit=5;paint();
        },filter===n))),
      tag(groups.length+(groups.length===1?' world':' worlds')+' · '+
        (mineOnly?'My calls & offers':openOnly?'Soonest first':'Unfilled first')));
    if (!groups.length) body.append(note(liveCalls.length?'No calls match. Clear a filter to see more.':'No open calls in the recent lobby.'));
    for(const group of groups.slice(0,limit)) {
      const c=group[0],who=ownerOf(c,guildId);
      const box=h('section',{class:'hc-card hc-world'},
        h('div',{class:'hc-applicant'},who && portrait(who.pfpClientRenderAttributes || who.pfp,'sm player',who.id),
          h('div',null,h('strong',null,worldName(c.world,a)),note(who?'Home of '+pilotName(who.id,'a guild member'):'Home unverified'))));
      for (const call of group) {
        const helpers=volunteers(call);
        const names=helpers.map(r=>sender(d,r.sender));
        const withdrawal=call.replies.filter(r=>r.action==='Standing down' || r.action==='I can help' && r.unavailable).at(-1);
        const status=helpers.length?names.join(', ')+' volunteered':withdrawal?'Unfilled · '+sender(d,withdrawal.sender)+
          (withdrawal.action==='Standing down'?' stood down':' · Offer inactive'):
          call.idea?'Design shared · Unfilled':call.scan || call.replies.length?'Report only · Unfilled':'Unfilled';
        box.append(h('button',{class:'hc-call','data-k':'crew-read-'+call.id,'data-unfilled':String(!helpers.length),
          onclick:()=>select(d,call)},
          h('strong',null,call.need),h('time',null,remaining(call,now)),
          h('span',null,(call.sender===d.me?'Your call':sender(d,call.sender)+' asks')+' · '+status)));
      }
      body.append(box);
    }
    more(body,groups.length);
  }

  async function checkRig(d:Lobby,c:Call,owner:string) {
    if (!focus || !matches(d,focus) || !fresh(d,c) || !c.rig || reading?.pending) return;
    const request=reading={focus,owner,call:c,pending:true,at:Date.now(),height:reading?.height || 0};
    paint();
    try {
      if (reading!==request || !matches(d,request.focus) || !fresh(d,c)) return;
      const result=await readCrewStep(c,owner,guildId,()=>live.now());
      if (result && reading===request && result.height>=reading.height && matches(d,request.focus) && fresh(d,c)) {
        reading.result=result;reading.height=result.height;
      }
    } catch { /* An unavailable reading is never evidence that a step was missed. */ }
    finally {
      if (reading===request) {reading.pending=false;paint();}
    }
  }

  // A shift can change while the helper is looking at the call. An event
  // retires the old answer immediately. Only a new matching reading can
  // light the last lamp. Never poll the lobby or reopen a supply quote.
  let recheck=0;
  function changed(tx?:LiveTx) {
    const r=reading;
    if (!r || tx && (tx.height<=r.height || !tx.events.some(e=>{
      const id=e.type==='EventRaid' || e.type==='EventPlanet'?r.call.world:
        e.type==='EventProduction' || e.type==='EventStruct' || e.type==='EventStructAttribute'?r.call.rig:undefined;
      return id && touchedIds(e.type,e.data).includes(id);
    }))) return;
    const stale=reading={...r,changed:true,result:undefined,pending:false,height:tx?.height ?? r.height};
    clearTimeout(recheck);
    queue();
    if (tx && Date.now()-r.at<60000 && !document.hidden) recheck=window.setTimeout(()=>{
      const d=channel(crew),next=d && fresh(d,r.call);
      if (reading===stale && d && next && openCall(next,Date.now()) && ownerOf(next,guildId)?.id===r.owner)
        void checkRig(d,next,r.owner);
    },300);
  }

  function report(d:Lobby,c:Call,owner:string,trip:Focus) {
    const escort=c.need==='Escort design';
    if (scout?.trip!==trip || scout.owner!==owner)
      scout={trip,owner,render:escort?escortDesk():orbitWatch()};
    const active=()=>{
      const a=ready(),next=focus===trip && a && activeCall(d,trip,owner);
      return !!a && !!next &&
        (owner===playerId?home(a) && c.world===planetId:ownerOf(c,guildId)?.id===owner) &&
        (!escort || JSON.stringify(next.idea)===JSON.stringify(c.idea));
    };
    const from=escort?c.idea:c.scan;
    return scout.render({call:c,owner,guild:guildId,me:d.me,author:from?sender(d,from.sender):'',cover:host.cover,
      share:c.sender!==d.me && allowed(d),active,
      paint:()=>{if (focus===trip) {feedback='';paint();}},
      send:(scan,verify)=>send(d,answer(c,d.roomId,scan,{sender:sender(d,c.sender)}),active,c,verify)});
  }

  async function inspect(d:Lobby,c:Call,owner:string) {
    const trip=focus,start=interaction;
    if (!trip || !matches(d,trip) || supply) return;
    reading=undefined;
    const token={rig:()=>undefined,render:()=>note('Finding the station…'),refresh:async()=>{},changed:()=>{}};
    const station=ready()?.substationId;
    inspectedStation=station;
    supply=token;paint();
    let open:Supply|undefined;
    const currentCall=()=>{
      const a=ready();
      if (!a || a.substationId!==station || supply!==(open || token) || focus!==trip) return;
      if (owner===playerId?!home(a) || c.world!==planetId || c.sender!==d.me:ownerOf(c,guildId)?.id!==owner) return;
      return activeCall(d,trip,owner);
    };
    try {
      const {crewPower}=await import('./helionCrewPower');
      const a=ready();
      if (!a || !currentCall()) return;
      open=supply=crewPower({call:c,owner,playerId,address,account,guild:guildId,home:a.substationId || ''},
        currentCall,paint,host,rig=>{
          // Keep watching the shift without retaining the quote's estimate
          // of its power. Only the separately checked station can say that.
          reading={focus:trip,owner,call:c,pending:false,at:Date.now(),height:rig.height,
            result:{...rig,text:crewLine(rig.step)}};
        });
      await open.refresh();
      if (start===interaction && currentCall()) root.querySelector('.hc-power')?.scrollIntoView({block:'nearest'});
    } catch {feedback='Couldn’t reach the station. Try again.';}
    finally {if (supply===token) supply=undefined;paint();}
  }

  function thread(a:PlayerState,d:Lobby,c:Call,now:number,selected=false,pinned=false) {
    const active=openCall(c,now);
    const count=offers(c);
    const status=c.closed?(c.thanked?'Closed with thanks':'Closed'):c.unavailable?'Caller unavailable':!active?'Expired':
      (count?count+(count===1?' volunteer':' volunteers'):c.replies.length?'No volunteer':'No volunteer yet')+' · '+remaining(c,now);
    const ally=ownerOf(c,guildId),mine=c.sender===d.me,own=c.world===planetId && home(a);
    const same=ally && playerOfUser(c.sender)===ally.id && sender(d,c.sender)===pilotName(ally.id,'');
    const recipient=mine && own?playerId:!mine && !own?ally?.id:undefined;
    const power=c.need==='Power needed' && active && recipient && caller(d,c,recipient);
    const unit=c.rig && machineName(c.rig,a,'');
    const box=card(c.need+' · '+worldName(c.world,a)+(unit?' · '+unit:''),
      h('div',{class:'hc-status'},(mine?'Your call':'From '+sender(d,c.sender))+' · '+status));
    let credited=false;
    if (selected) {
      if (ally && !own && !same) box.append(note('Home of '+pilotName(ally.id,'a guild member')));
      if (!ally && !own) box.append(note('Guild home unverified. Check with the caller.'));
      if (active && !mine && c.need==='Power needed' && !power) box.append(note('Ask the owner to call from their world.'));
      if (active && !mine && c.need==='Escort design' && !c.rig) box.append(note('Ask them to call from a rig for a design.'));
      for (const r of c.replies) {
        const minutes=Math.floor((now-r.at)/60000);
        box.append(note(sender(d,r.sender)+' · '+(r.action==='I can help' && r.unavailable?'Offer inactive':r.action)+
          ' · '+(minutes<1?'Just now':minutes+'m ago')));
      }
      if (focus && (c.need==='Scout orbit' && (active || c.scan) || c.need==='Escort design' && c.rig && (active || c.idea))) {
        const owner=own?playerId:ally?.id;
        box.append(!owner || !caller(d,c,owner)?note('Ask the owner to call from their world.'):
          !ready()?note('Waiting for a fresh reading.'):report(d,c,owner,focus));
      }
      if (c.rig) {
        const report=h('div',{class:'hc-rig',role:'status'},tag('Rig reading'));
        const read=reading?.focus===focus && reading?.owner===ally?.id?reading:undefined;
        const result=power && supply?.rig() || (own?progress(a,c.rig,c.day):!ally?'Cannot verify this rig.':
          read?.pending?'Checking the rig…':!read?'No reading yet.':
          read.changed?'Shift changed. Check again.':!read.result?'No matching report for this shift.':
          now<read.at || now-read.at>60000 || read.result.deadline<=live.now()?'Reading expired. Check again.':read.result);
        report.append(describe(result));
        if (typeof result!=='string') {
          const {solvedToday,progress,required}=result.step;
          credited=solvedToday;
          if (credited) report.classList.add('hc-credit');
          // A reset tally after credit says nothing about a payout.
          if ((progress || !credited) && (required===3 || required===6))
            report.append(h('div',{class:'hc-lamps','aria-hidden':'true'},
              Array.from({length:required},(_,i)=>h('i',{'data-lit':i<progress}))));
        }
        if (!own && ally && !(power && supply) && !read?.pending)
          report.append(button('rig-check',read?'Check again':'Check rig',()=>void checkRig(d,c,ally.id)));
        box.append(report);
      }
    } else if (mine && own && c.rig) box.append(describe(progress(a,c.rig,c.day)));

    const tools=row();
    if (!selected) {
      tools.append(button('read-'+c.id,'Open request',()=>select(d,c)));
    } else {
      if (ally && !own && ally.id!==playerId) tools.append(button(c.id+'-watch','Watch '+pilotName(ally.id,'ally'),()=>{
        const request=fresh(d,c);
        if (!focus || !matches(d,focus) || !request || ownerOf(request,guildId)?.id!==ally.id) {
          toast('This world or your lobby changed. Check the call again.','warn');return;
        }
        bookmark={token:'crew-return:'+(++trip),focus,tab,filter,openOnly,mineOnly};
        const {world,rig,day,until}=request;
        const aim=openCall(request,Date.now()) && rig && caller(d,request,ally.id);
        host.visit(ally.id,bookmark.token,aim?p=>calledRig(p,{world,rig,day,until},live.now()):undefined);
      }));
      if (mine && own && caller(d,c,playerId) && calledRig(a,c,live.now(),'caller')) {
        const path='/live/'+playerId+'/'+c.rig;
        tools.append(button(path,'Back to rig',()=>{
          const next=current();
          if (next && currentReading(next) && fresh(d,c) && caller(d,c,playerId) && calledRig(next,c,live.now(),'caller')) host.follow(c.rig!,c.id);
          else toast('That shift changed. Check the colony again.','warn');
        }));
      }
      if (power && recipient && ready()) tools.append(button('supply',supply?'Hide supply':mine?'Check incoming power':'Check supply',()=>{
        if (supply) {supply=undefined;paint();}
        else void inspect(d,c,recipient);
      },!!supply));
      if (active && c.need==='Power needed' && !mine && !credited) tools.append(button('compare','My power',()=>{comparing=!comparing;paint();},comparing));
      if (pinned) tools.append(button('chart','On chart',()=>host.chart(c.id)));
      if (tools.childElementCount) box.append(tools);
      if (power && supply) box.append(supply.render());
      if (comparing && active && !credited && c.need==='Power needed') box.append(note(crewBalance(currentReading(a)?a:undefined)));
      if (feedback && (feedback!==sent || !c.replies.length && !c.closed)) box.append(h('div',{class:'hc-status',role:'status'},feedback));
      if (active) {
        if (power && !credited && !supply && count) box.classList.add('hc-offer');
        const replies=row();
        const blocked=!allowed(d)?'Read only · Ask an officer for posting rights.':
          !wallet.unlocked?'Unlock your commander to reply.':!ready()?'Waiting for a fresh report.':'';
        if (blocked) box.append(note(blocked));
        else {
          if (power && !supply && !credited) box.append(note(count?'Check the station to see which feeds are connected.':
            mine?'Your crew can offer help here.':'Check your feeds before offering power.'));
          if (power && credited) box.append(note(mine?'You can close the call.':sender(d,c.sender)+' can close the call.'));
          for (const action of choices(c,d.me,now)) {
            if (power && credited && action==='I can help') continue;
            const label=action.startsWith('Thanks')?'Thank & close':action==='Call closed'?'Close call':action;
            replies.append(button(c.id+'-'+action,label,()=>{
              if (!focus || !matches(d,focus)) return;
              const labels={sender:mine?displayName(a.name,'Guild member'):sender(d,c.sender),world:sharedWorld(c.world,a),
                rig:c.rig && machineName(c.rig,a,'Production rig')};
              void send(d,answer(c,d.roomId,action,labels),(_,lobby)=>{
                const t=Date.now(), next=calls(lobby.room,guildId,t).find(x=>x.id===c.id);
                return !!next && identity(next)===identity(c) && repliesTo(next)===repliesTo(c) &&
                  choices(next,d.me,t).includes(action);
              },c);
            }));
          }
          box.append(replies);
        }
      }
    }
    if (!selected) box.append(tools);
    return box;
  }

  async function refreshDesk(token?:string) {
    const open=()=>tab==='Members' && !!current();
    if (!open()) return;
    failed=false;
    if (!admissions) {
      try {
        const module=await import('./helionAdmissions');
        if (!open()) return;
        admissions??=module.admissions(p,{root,open,paint,ready:()=>!!ready(),visit:host.visit,go:host.go,
          powerCalls:station=>powerCalls(p,station),
          followPower(request){
            const d=channel(crew);
            if (!open() || !ready() || !d || !request.current()) return;
            tab='Coverage';filter=undefined;mineOnly=openOnly=false;
            select(d,request.call);
            void inspect(d,request.call,request.owner);
          }},token);
      } catch { failed=true;paint();return; }
    }
    await admissions.refresh(!!token);
  }

  function more(body:HTMLElement,count:number) {
    if (count>limit) body.append(button('more','Show more',()=>{limit+=5;paint();}));
  }
  function paint() {
    if (closed || busy || document.hidden) return;
    stopSightings?.(); stopSightings=undefined;
    const a=current(), body=h('div');
    if (supply && (!a || a.substationId!==inspectedStation)) supply=reading=undefined;
    if (!a || !validId(guildId,'0-')) {
      root.replaceChildren(note(!a?'Switch back to this commander to read the watch.':'Join a guild to request power, scout other worlds and coordinate escorts.'),
        link(a?'Browse guilds':'Guild Hall',a?'/guild/all':'/guild'));
      return;
    }
    const members=store.members(guildId);
    body.append(tag(guild(guildId)+' · '+members+(members===1?' member':' members')));
    if (!focus && !lost) body.append(row(...tabs.map(name=>button(name,name,()=>{
        tab=name; limit=5; aside.scrollTop=0;focus=undefined;lost=false;reading=undefined;
        mineOnly=openOnly=false;filter=undefined;
        if (tab==='Members') void refreshDesk();
        paint();
      },tab===name))));
    if (tab==='Members') {
      if (admissions) admissions.render(body);
      else body.append(failed?button('refresh','Retry roster',()=>void refreshDesk()):note('Opening the roster…'));
    }
    else {
      const d=channel(crew),now=Date.now();
      const all=d?calls(d.room,guildId,now):[];
      if (wanted) {
        if (wanted.startsWith('crew-return:')) {
          const trip=bookmark;
          if (trip?.token===wanted) {
            bookmark=undefined;
            if (d && matches(d,trip.focus)) {
              focus=trip.focus;tab=trip.tab;filter=trip.filter;openOnly=trip.openOnly;mineOnly=trip.mineOnly;
            }
          }
        } else {
          const c=all.find(c=>c.id===wanted);
          if (d && c) {focus=mark(d,c);tab='Coverage';}
        }
        wanted=undefined;lost=!focus;
        paint();return;
      }
      const selected=d && focus && matches(d,focus) && all.find(c=>identity(c)===focus!.identity);
      if (focus && !selected) {
        focus=undefined;reading=undefined;supply=undefined;lost=true;
      }
      if (lost || selected && d) {
        const previous=button('back','Back to '+tab.toLowerCase(),back);
        if (!selected || !d) body.append(note('The original call is unavailable in this lobby.'),previous);
        else {
          const pinned=coverage(all,now).slice(0,4).some(list=>list[0]===selected);
          const queue=coverage(mineOnly?all.filter(c=>involved(c,d.me)):all,now,tab==='Coverage'?filter:undefined,true).flat();
          const next=queue[queue.indexOf(selected)+1] || queue[0];
          body.append(row(previous,...(next && next!==selected?[button('next','Next unfilled',()=>select(d,next))]:[])),
            thread(a,d,selected,now,true,pinned));
        }
      } else if (!d) body.append(compose(a,d));
      else if (tab==='Coverage') board(body,a,d,all,now);
      else {
        const unfilled=coverage(all,now,undefined,true).flat();
        const first=!host.rig && unfilled.find(c=>c.sender!==d.me);
        if (first) body.append(tag('Your crew needs help'),thread(a,d,first,now));
        const list=(openOnly?unfilled:all).filter(c=>c!==first);
        body.append(compose(a,d),tag('Lobby calls · '+unfilled.length+' unfilled'),
          button('open','Unfilled only',()=>{openOnly=!openOnly;limit=5;paint();},openOnly));
        if (!list.length && !first) body.append(note('No calls to show.'));
        for (const c of list.slice(0,limit)) body.append(thread(a,d,c,now));
        more(body,list.length);
      }
      if (tab==='Coverage' && !focus && !lost && !filter && !openOnly) {
        const net=voyageNetwork(a,[],signals());
        const shown=new Set<string|undefined>();
        body.append(tag('Fleet sightings & dispatches'));
        if (!net.crew.length) body.append(note('No recent leads. Check Guild Watch for earlier reports.'));
        for (const s of net.crew) {
          if (s.fleetId && s.planetId) shown.add(s.fleetId).add(s.planetId)
            .add(store.fleets.get(s.fleetId)?.owner).add(store.homeOf.get(s.planetId));
          // Inspect the orbit where the visitor was seen. Only a formation
          // at home should switch the bridge to watching another pilot.
          const path=s.id.startsWith('station:')?'/live/'+s.playerId+'/fleet':s.path;
          body.append(card(reportText(s.name+' · '+s.title,a),note(reportText(s.source+' · '+s.line,a)),link(reportText(s.label,a),path)));
        }
        const mate=(id:string)=>store.players.get(id)?.guildId===guildId;
        stopSightings=store.onChange(({kind,id})=>{
          if (!shown.has(id)) {
            if (kind==='planet') return;
            if (kind==='fleet') {
              const f=store.fleets.get(id);
              if (!f || !mate(f.owner) && !(f.status==='away' && mate(store.homeOf.get(f.locationId) || ''))) return;
            } else if (store.members(guildId)===members && !shown.has(store.players.get(id)?.planetId)) return;
          }
          // One transaction can move a fleet and change its guild. Read
          // the final positions together, before the next frame.
          stopSightings?.();
          queueMicrotask(paint);
        });
      }
      if (!focus) body.append(row(link('Guild Watch','/watch'),link('War Table','/war'),...(d?[link('Lobby','/comms')]:[])));
    }
    if (root.firstElementChild?.isEqualNode(body)) return;
    keepFocus(root,()=>root.replaceChildren(body));
  }
  let timer=0;
  const queue=()=>{if (!closed && !timer) timer=window.setTimeout(()=>{timer=0;paint();},180);};
  const off=[wallet.onChange(queue),empire.onChange(queue),store.onCore(queue),live.onState(queue),
    comms.onChange(queue),comms.onState(queue),txq.onChange(queue),
    live.onTx(tx=>{admissions?.changed(tx);supply?.changed(tx);changed(tx);}),
    live.onReconnect(()=>{admissions?.changed();supply?.changed();changed();}),
    txq.onSettled(j=>{void admissions?.settled(j);})];
  const tick=setInterval(queue,15000);
  document.addEventListener('visibilitychange',queue);
  document.addEventListener('visibilitychange',moved);
  document.addEventListener('keydown',innerBack,true);
  headerBack?.addEventListener('click',innerBack,true);
  root.addEventListener('click',moved,true);
  if (wanted?.startsWith('member-return:')) {
    tab='Members';void refreshDesk(wanted);wanted=undefined;
  }
  paint();
  return ()=>{closed=true;stopSightings?.();clearTimeout(timer);clearTimeout(recheck);clearInterval(tick);off.forEach(stop=>stop());
    document.removeEventListener('visibilitychange',queue);
    document.removeEventListener('visibilitychange',moved);
    document.removeEventListener('keydown',innerBack,true);
    headerBack?.removeEventListener('click',innerBack,true);
    root.removeEventListener('click',moved,true);};
}
