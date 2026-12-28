/** One crew drawer on the bridge. A message can report an offer. Only a new
 * reading of the original rig can tell us whether today's step counted. */
import '../styles/helionCrew.css';
import { h, confirmBox, toast } from '../core/dom';
import { live } from '../chain/live';
import { store } from '../chain/store';
import { controls, currentReading } from '../game/bridge';
import { validId } from '../game/depotId';
import type { PlayerState } from '../game/empire';
import { answer, ask, calls, choices, membershipDesk, membershipReview, membershipStillReady,
  needs, type Application, type Call, type Need } from '../game/helionCrew';
import { stepMatches } from '../game/voyage';
import { voyageNetwork } from '../game/voyageNetwork';
import { keepFocus } from '../ui/keepFocus';
import { channel, postToLobby } from '../ui/watch/chat';
import { crew, signals } from '../ui/war/signals';
import { txq } from '../wallet/queue';
import type { Outgoing } from '../chat/format';

type Host={go:(path:string)=>void; close:()=>void; rig?:string; eventId?:string; chart:()=>void};
type Lobby=NonNullable<ReturnType<typeof channel>>;
type Desk=Awaited<ReturnType<typeof membershipDesk>>;
const {empire,wallet,comms}=crew;
const tag=(text:string)=>h('span',{class:'hl-tag'},text);
const note=(text:string)=>h('p',null,text);
const row=(...items:HTMLElement[])=>h('div',{class:'hc-actions'},items);
const button=(key:string,label:string,onclick:()=>void,pressed?:boolean)=>
  h('button',{class:'hl-tool','data-k':'crew-'+key,onclick,'aria-pressed':pressed?.toString()},label);
const card=(title:string,...items:HTMLElement[])=>h('section',{class:'hc-card'},h('strong',null,title),items);
const pending=(a:Application)=>txq.jobs.some(j=>['queued','signing','waiting','pending'].includes(j.status) &&
  j.msgs.some(m=>m.typeUrl.includes('.MsgGuildMembershipRequest') &&
    m.value.guildId===a.guildId && m.value.playerId===a.playerId));
const audience=(d:Lobby)=>JSON.stringify([d.account,d.me,d.guild,d.player,d.roomId]);
const answered=(c:Call)=>c.replies.some(r=>r.action!=='Standing down');
const tabs=['Calls','Coverage','Members'] as const;
// Return from another world to the exact question. Do not persist chat or
// associate an old event with a new lobby, commander, or signed-in session.
let bookmark:{session:typeof comms.session; audience:string; id:string}|undefined;

function progress(p:PlayerState,id:string,day?:string) {
  const rig=p.structs.get(id), step=p.steps.get(id);
  if (!currentReading(p)) return 'Waiting for a fresh rig report.';
  if (day && day!==p.day?.day) return 'The shift changed. Check the ship log for that day.';
  if (!rig || rig.destroyed || rig.locationId!==p.planetId) return 'This rig is no longer here.';
  if (!step || !stepMatches(p,id,rig.typeId,step) || p.retainedSteps?.has(id) ||
      !(Number(p.day?.deadline)*1000>live.now())) return 'Waiting for today’s step report.';
  const status=step.solvedToday?'Step credited today':step.underRaid?'Raid holds the step':
    step.online?'Working · awaiting credit':'No credit yet';
  return (rig.type?.defaultCosmeticName || id)+' · '+step.progress+'/'+step.required+' · '+status;
}

export function showCrew(aside:HTMLElement,p:PlayerState,host:Host):()=>void {
  const {guildId,playerId,address,account,planetId}=p;
  const root=h('div',{class:'hc-crew'});
  let wanted=host.eventId, filter:Need|undefined;
  aside.append(root);
  let tab:typeof tabs[number]='Calls', busy=false, closed=false, openOnly=false;
  let desk:Desk|undefined, loading=false, failed=false, limit=5;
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
  const mark=(dest:Lobby,c:Call)=>{bookmark={audience:audience(dest),session:comms.session,id:c.id};};
  const send=async(dest:Lobby,message:Outgoing,valid:(a:PlayerState,lobby:Lobby)=>boolean,call?:Call)=>{
    if (busy) return;
    busy=true;
    try {
      const result=await postToLobby(crew,message,()=>{
        const a=ready(), lobby=channel(crew);
        return !!a && !!lobby && audience(dest)===audience(lobby) && valid(a,lobby);
      },({alias,player})=>confirmBox('Send to the guild?',
        player+' → '+alias+' · '+(call?'Reply to '+call.sender+' about '+call.need+' at '+call.world+'. ':'')+
        message.body,'Send','player'));
      if (typeof result!=='string') {
        if (call) mark(dest,call);
        toast('Sent to '+result.alias,'player');
      } else if (result!=='cancelled') toast('The call or your access changed. Check the lobby.','warn');
    } catch { toast('Send unconfirmed. Check Comms before retrying.','warn'); }
    finally { busy=false; paint(); }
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
  function compose(a:PlayerState,d:Lobby) {
    const id=host.rig,day=rigDay(a);
    const box=card('Call for help · '+(id?a.structs.get(id)?.type?.defaultCosmeticName || id:a.planet?.Planet.name || planetId));
    if (id) box.append(note(progress(a,id)),button('return','Back to rig',host.close));
    if (!ready() || !home(a) || id && !day) {
      box.append(note('Unlock your commander and check the home report to request help.'));
      return box;
    }
    const draft=(need:Need)=>{
      const request=ask(guildId,need,planetId,id,Date.now(),day?Number(a.day!.deadline)*1000:undefined,day);
      if (!request) { toast('The watch changed. Check the day again.','warn'); return; }
      void send(d,{msgtype:'m.text',body:request.body},next=>home(next) && request.until>Date.now() &&
        rigDay(next)===day && (!day || request.until<=Number(next.day?.deadline)*1000));
    };
    box.append(note('Choose a draft for '+d.alias+'. Calls last up to one hour.'),
      row(...needs.map(need=>button(need,need,()=>draft(need)))));
    return box;
  }

  function thread(a:PlayerState,d:Lobby,c:Call,now:number) {
    const status=c.closed?(c.thanked?'Closed with thanks':'Closed'):c.until<=now?'Expired':
      (answered(c)?'Answered':'Needs help')+' · '+Math.ceil((c.until-now)/60000)+' min left';
    const owner=store.players.get(store.homeOf.get(c.world) || '');
    const home=owner && owner.planetId===c.world?store.playerName(owner.id):c.world;
    const name=c.rig && c.world===a.planetId?a.structs.get(c.rig)?.type?.defaultCosmeticName:undefined;
    const box=card(c.need+' · '+home+(c.rig?' · '+(name || c.rig):''),
      h('div',{class:'hc-status'},status),note((c.sender===d.me?'Your call · ':'From ')+c.sender));
    for (const r of c.replies) box.append(note((r.sender===d.me?'You':r.sender)+' · '+r.action));
    if (!c.replies.length) box.append(note('No replies in recent Comms.'));
    if (c.sender===d.me && c.world===planetId && c.rig) box.append(note(progress(a,c.rig,c.day)));
    const tools=row();
    const ally=owner;
    if (ally && validId(ally.id,'1-') && ally.guildId===guildId && ally.planetId===c.world && ally.id!==playerId)
      tools.append(button(c.id+'-watch','Watch '+store.playerName(ally.id),()=>{mark(d,c);host.go('/live/'+ally.id);}));
    if (ready()) for (const action of choices(c,d.me,now)) {
      const label=action.startsWith('Thanks')?'Thank & close':action==='Call closed'?'Close call':action;
      tools.append(button(c.id+'-'+action,label,()=>{
        void send(d,answer(c,d.roomId,action),(_,lobby)=>{
          const t=Date.now(), next=calls(lobby.room.timeline,guildId,t).find(x=>x.id===c.id);
          return !!next && next.sender===c.sender && next.body===c.body && choices(next,d.me,t).includes(action);
        },c);
      }));
    }
    if (tools.childElementCount) box.append(tools);
    return box;
  }

  async function refreshDesk() {
    if (loading || busy || !current()) return;
    loading=true; failed=false; desk=undefined; paint();
    try { desk=await membershipDesk({playerId,address,guildId}); }
    catch { failed=true; }
    finally { loading=false; paint(); }
  }

  async function decide(request:Application,approved:boolean) {
    if (!desk?.right || !ready() || busy || txq.paused || pending(request)) return;
    const review=membershipReview({playerId,address,guildId},desk,request,approved);
    if (!review) return;
    busy=true;
    const verb=approved?'Approve':'Deny',id=request.playerId, label=verb+' '+store.playerName(id)+' · '+id;
    const order={typeUrl:'/structs.structs.MsgGuildMembershipRequest'+verb,value:{guildId,playerId:id,creator:address}};
    const station=request.substationId || desk.entry;
    try {
      if (!await confirmBox(label+'?',store.guildName(guildId)+' · '+guildId+' · As '+playerId+'. '+
          (approved?'They join at rank '+desk.entryRank+' on substation '+station+'.':'This closes their request.'),
          verb,approved?'player':'enemy')) return;
      if (!ready()) return;
      if (!await membershipStillReady(review,order) || !ready() || txq.paused || pending(request)) {
        desk=undefined; toast('The request or your authority changed. Check requests again.','warn'); return;
      }
      txq.enqueue(order,{label,source:'you',account,playerId,maxAttempts:1,review});
      toast(label+' · Order queued');
    } catch { desk=undefined; toast('Could not verify this decision. Check requests and orders.','warn'); }
    finally { busy=false; paint(); }
  }

  function members(body:HTMLElement) {
    body.append(row(button('refresh','Check requests',refreshDesk),link('Guild Hall','/guild'),link('Rights','/guild/perms')));
    if (!desk) {body.append(note(loading?'Checking the guild roster…':failed?'Roster unavailable. Try again.':'Check requests to refresh your authority.'));return;}
    body.append(tag(desk.right?'Membership · '+desk.right:'Membership · View only'),
      note(!desk.right?'This commander cannot approve requests under the current guild rules and grants.':
        !ready() || txq.paused?'Unlock command, resume orders and check for a fresh report to act.':'Your authority is checked again before each decision.'));
    if (!desk.requests.length) body.append(note('No open requests to join.'));
    for (const r of desk.requests.slice(0,limit)) {
      const id=r.playerId;
      const box=card(store.playerName(id)+' · '+id,note('Asks to join · Rank '+desk.entryRank+' · Substation '+(r.substationId || desk.entry)));
      if (pending(r)) box.append(note('Decision in progress. Check Orders before trying again.'));
      else if (ready() && desk.right && !txq.paused) box.append(row(
        button('approve-'+id,'Approve',()=>decide(r,true)),button('deny-'+id,'Deny',()=>decide(r,false))));
      body.append(box);
    }
    more(body,desk.requests.length);
  }

  function more(body:HTMLElement,count:number) {
    if (count>limit) body.append(button('more','Show more',()=>{limit+=5;paint();}));
  }
  function paint() {
    if (closed || busy || document.hidden) return;
    const a=current(), body=h('div');
    if (!a || !validId(guildId,'0-')) {
      root.replaceChildren(note(!a?'Switch back to this commander to read the watch.':'Join a guild to call for support.'),link('Guild Hall','/guild'));
      return;
    }
    body.append(tag(store.guildName(guildId)+' · '+store.members(guildId)+(store.members(guildId)===1?' member':' members')),
      row(...tabs.map(name=>button(name,name,()=>{
        tab=name; limit=5; aside.scrollTop=0;
        if (tab==='Members') void refreshDesk();
        paint();
      },tab===name))));
    if (tab==='Members') members(body);
    else {
      const d=channel(crew),now=Date.now();
      const all=d?calls(d.room.timeline,guildId,now):[];
      const open=all.filter(c=>!c.closed && c.until>now);
      const unfilled=open.filter(c=>!answered(c));
      if (!d) body.append(note('Open Comms with this commander to see calls from your guild lobby.'),link('Open Comms','/comms'));
      else {
        if (tab==='Calls') body.append(compose(a,d));
        body.append(tag(unfilled.length+' unfilled · '+open.length+' open'),
          note('Recent lobby messages only. Volunteers command their own fleets.'));
        if (tab==='Coverage') body.append(row(button('chart','Show worlds',host.chart),...needs.map(n=>
          button('filter-'+n,n,()=>{filter=filter===n?undefined:n;paint();},filter===n))));
        const list=tab==='Coverage'?unfilled.filter(c=>!filter || filter===c.need):openOnly?unfilled:all;
        if (tab==='Calls') {
          body.append(button('open','Unfilled only',()=>{openOnly=!openOnly;limit=5;paint();},openOnly));
          if (wanted) {
            const c=all.find(c=>c.id===wanted);
            if (c) mark(d,c);
            else body.append(note('Request unavailable in this lobby.'));
            wanted=undefined;
          }
          if (!openOnly && bookmark?.session===comms.session && bookmark?.audience===audience(d)) {
            const index=list.findIndex(c=>c.id===bookmark!.id);
            if (index>=0) { list.unshift(...list.splice(index,1)); body.append(tag('Selected request')); }
            else body.append(note('Your last thread is outside recent Comms.'));
          }
        }
        if (!list.length) body.append(note('No matching calls in recent Comms.'));
        for (const c of list.slice(0,limit)) body.append(thread(a,d,c,now));
        more(body,list.length);
      }
      if (tab==='Coverage') {
        const net=voyageNetwork(a,[],signals());
        body.append(tag('Fleet sightings & dispatches'));
        if (!net.crew.length) body.append(note('No recent leads. Check Guild Watch for earlier reports.'));
        for (const s of net.crew) {
          const path=s.planetId && s.playerId && store.players.get(s.playerId)?.planetId===s.planetId?'/live/'+s.playerId:s.path;
          body.append(card(s.name+' · '+s.title,note(s.source+' · '+s.line),link(s.label,path)));
        }
      }
      body.append(row(link('Guild Watch','/watch'),link('War Table','/war'),link('Lobby','/comms')));
    }
    if (root.firstElementChild?.isEqualNode(body)) return;
    keepFocus(root,()=>root.replaceChildren(body));
  }
  let timer=0;
  const queue=()=>{if (!closed && !timer) timer=window.setTimeout(()=>{timer=0;paint();},180);};
  const off=[wallet.onChange(queue),empire.onChange(queue),store.onCore(queue),live.onState(queue),
    comms.onChange(queue),comms.onState(queue),txq.onChange(queue),
    txq.onSettled(j=>{if (tab==='Members' && j.msgs.some(m=>m.typeUrl.includes('GuildMembership'))) void refreshDesk();})];
  const tick=setInterval(queue,15000);
  document.addEventListener('visibilitychange',queue);
  paint();
  return ()=>{closed=true;clearTimeout(timer);clearInterval(tick);off.forEach(stop=>stop());document.removeEventListener('visibilitychange',queue);};
}
