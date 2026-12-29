/** Guild membership decisions are independent of lobby access. Keep the
 * inspection bookmark on this device and re-read the request on return. */
import {lcd,type RawPlayer} from '../chain/lcd';
import type {LiveTx} from '../chain/live';
import {store} from '../chain/store';
import {h,confirmBox,portrait} from '../core/dom';
import {validDepot,validId} from '../game/depotId';
import type {PlayerState} from '../game/empire';
import {admission,admissionWarning,watchAdmission,watchedRig,type PowerCall} from '../game/helionAdmission';
import {membershipDesk,membershipReview,membershipStillReady,type Application} from '../game/helionCrew';
import {displayName} from '../game/helionNames';
import {tradePower} from '../ui/economy/crewShare';
import {txq,type TxJob} from '../wallet/queue';
import {wallet} from '../wallet/wallet';
import {button,note,row,tag} from './helionTools';

type Desk=Awaited<ReturnType<typeof membershipDesk>>;
type Host={
  open:()=>boolean; ready:()=>boolean; paint:()=>void; root:HTMLElement;
  visit:(pilot:string,token:string)=>void; go:(path:string)=>void;
  powerCalls:(station:string)=>Iterable<PowerCall>;
  followPower:(request:PowerCall)=>void;
};
const pending=(a:Application)=>txq.active.some(j=>j.msgs.some(m=>m.typeUrl.includes('.MsgGuildMembershipRequest') &&
  m.value.guildId===a.guildId && m.value.playerId===a.playerId));
const title=(p?:RawPlayer)=>displayName(p?.name,'New recruit');
const watts=(value:bigint)=>tradePower(value).replace(' ','\u00a0');
const identity=(p?:RawPlayer)=>[p?.name,p?.planetId,p?.guildId,p?.guildRank,p?.substationId];
const mark=(d:Desk,a:Application,p?:RawPlayer)=>JSON.stringify([d.rank,d.right,d.entry,d.entryRank,
  a.guildId,a.playerId,a.proposer,a.substationId || '',identity(p)]);
let serial=0,trip:{token:string;scope:string;id:string;mark:string}|undefined;

export function admissions(p:PlayerState,host:Host,token?:string) {
  const {playerId,address,account,guildId,planetId}=p;
  const scope=JSON.stringify([playerId,address,account,guildId,planetId]);
  const saved=token && trip?.token===token && trip.scope===scope?trip:undefined;
  if (saved) trip=undefined;
  let desk:Desk|undefined,limit=5,version=0,checking=false,deciding=false,rights=false,status='',focus='',yard='';
  const recruits=new Map<string,RawPlayer>();
  const guild=()=>displayName(store.guildName(guildId),'your guild');
  const recruit=(id:string)=>recruits.get(id) || store.players.get(id);
  const reviewOrders=()=>button('orders','Review orders',()=>host.go('/ops/queue'));
  let last:{job:string;name:string}|undefined;
  let follow:ReturnType<typeof watchedRig>;

  async function readPeople(requests:Application[]) {
    const rows=await Promise.all(requests.map(async r=>{
      try {
        const {Player:a}=await lcd.player(r.playerId);
        if (a.id===r.playerId) return a;
      } catch { /* A cached name can still label the list. Decisions recheck it. */ }
    }));
    return rows.filter((a):a is RawPlayer=>!!a);
  }
  async function refresh(returning=false) {
    if (!host.open() || deciding) return;
    const ticket=++version;
    checking=true;desk=undefined;focus='';limit=5;
    if (!last) {status=yard='';follow=undefined;}
    host.paint();
    try {
      const next=await membershipDesk(p);
      const target=returning && saved?next.requests.find(r=>r.playerId===saved.id):undefined;
      const rows=await readPeople(target?[target]:next.requests.slice(0,limit));
      if (ticket!==version || !host.open()) return;
      recruits.clear();
      for (const row of rows) recruits.set(row.id,row);
      if (returning) {
        if (!target || !saved || !recruits.has(saved.id) || mark(next,target,recruit(saved.id))!==saved.mark) {
          status=target?'The request or your rights changed. Check requests again.':'The original request is no longer available.';
          return;
        }
        focus=target.playerId;
      }
      desk=next;
    } catch { if (ticket===version) status='Roster unavailable. Check requests again.'; }
    finally { if (ticket===version) {checking=false;host.paint();} }
  }

  function watch(d:Desk,a:Application) {
    if (desk!==d || !host.open() || deciding) return;
    const id=a.playerId;
    trip={token:'member-return:'+(++serial),scope,id,mark:mark(d,a,recruit(id))};
    host.visit(id,trip.token);
  }
  async function decide(d:Desk,a:Application,approve:boolean) {
    const valid=()=>desk===d && host.open() && host.ready() && !!d.right && !txq.paused && !pending(a);
    if (deciding || last || !valid()) return;
    deciding=true;yard='';follow=undefined;status=approve?'Checking the station and pilot…':'Checking the pilot…';host.paint();
    const id=a.playerId,station=a.substationId || d.entry,verb=approve?'Approve':'Deny';
    const order={typeUrl:'/structs.structs.MsgGuildMembershipRequest'+verb,value:{guildId,playerId:id,creator:address}};
    const before=JSON.stringify(identity(recruit(id)));
    try {
      const {player,facts,forecast,risk}=await admission(a,d.entry,approve);
      if (!valid()) return;
      if (JSON.stringify(identity(player))!==before) {desk=undefined;status='Pilot changed. Check requests again.';return;}
      const plan=membershipReview(p,d,a,approve,facts,risk?.id);
      if (!plan) return;
      const rig=forecast && await admissionWarning(host.powerCalls(station),station,forecast.before,forecast.share);
      if (!valid()) return;
      // The lobby evidence stays in this tab. A different signer cannot
      // verify that warning. Ordinary requests still travel through the queue.
      const signingHere=()=>{
        if (!rig || txq.signerHere) return true;
        status='Review '+rig.label+' in the tab where you unlocked your commander.';
        return false;
      };
      if (!signingHere()) return;
      const name=title(player),label=verb+' '+name;
      const impact=forecast?name+' will join at entry rank '+d.entryRank+(station?' on '+forecast.station+'. Power per connection '+
        watts(forecast.before)+' → '+watts(forecast.share)+'.':'. No station assigned.')+
        (forecast.margin===undefined?' '+name+'’s power reserve is unknown.':
          forecast.margin<0n?' '+name+' would be '+watts(-forecast.margin)+' short.':' '+name+' would have '+watts(forecast.margin)+' free.'):
        'This closes the request. '+name+' stays with their current crew.';
      status='';host.paint();
      if (!await confirmBox(label+'?','Acting for '+guild()+' as '+displayName(p.name,'your commander')+'. '+impact+(rig?.text || '')+(risk?' '+risk.text:''),
          verb,approve?'player':'enemy','Commander '+playerId+' · Guild '+guildId+'\nApplicant '+id+' · Station '+station)) return;
      if (!signingHere()) return;
      const review=watchAdmission(plan,rig);
      const ready=valid() && await membershipStillReady(review,order);
      if (!signingHere()) return;
      if (!ready || !valid()) {
        desk=undefined;status='Request, power or rights changed. Check requests again.';return;
      }
      const job=txq.enqueue(order,{label,source:'you',account,playerId,maxAttempts:1,review});
      last={job:job.id,name};
      status=label+' · Awaiting outcome';
    } catch {
      desk=undefined;
      status=approve?'Couldn’t verify this pilot and station. Check requests again.':'Couldn’t verify this pilot. Check requests again.';
    } finally {deciding=false;host.paint();}
  }
  // A stream update can invalidate a decision. It can't grant permission
  // or replace the applicant behind a button already in focus.
  function changed(tx?:LiveTx) {
    if (!host.open() || last || checking) return;
    if (tx) {
      const ids=new Set<string>();
      for (const e of tx.events) {
        if (e.type!=='EventGuildMembershipApplication') continue;
        const a=e.data?.guildMembershipApplication || e.data;
        if (a?.guildId===guildId && validId(a.playerId,'1-') && (a.joinType==='request' || String(a.joinType)==='1'))
          ids.add(a.playerId);
      }
      if (!ids.size) return;
      if (desk?.requests.some(a=>(!focus || focus===a.playerId) && ids.has(a.playerId))) desk=undefined;
      status='Membership requests changed. Check requests.';
    } else {
      desk=undefined;status='Back online. Check requests again.';
    }
    host.paint();
  }
  async function settled(job:TxJob) {
    // The officer may have closed the drawer and reopened it while waiting.
    const plan=job.review;
    if ((last ? job.id!==last.job : !host.open()) || plan?.kind!=='membership' || job.account!==account ||
        job.signer!==address || plan.address!==address || plan.player!==playerId || plan.guild!==guildId) return;
    const name=last?.name || title(recruit(plan.applicant));
    last={job:job.id,name};
    yard='';follow=undefined;
    if (job.status==='success') {
      status=name+(plan.approve?' · Approval confirmed.':' · Request denied.');
      if (plan.approve) {
        try {
          const {Player:r}=await lcd.player(plan.applicant);
          if (r.id===plan.applicant && r.guildId===guildId && r.substationId===(plan.override || plan.entry) && r.guildRank===plan.entryRank) {
            status=title(r)+' joined '+guild()+'.';
            follow=watchedRig(plan);
            if (validDepot(plan.yard)) yard=plan.yard;
          }
        } catch { /* The receipt establishes approval, not a current posting. */ }
      }
    } else status=name+' · Decision unconfirmed. Check Orders.';
    if (host.open()) await refresh();
    last=undefined;host.paint();
  }

  function render(body:HTMLElement) {
    const d=desk;
    if (status) body.append(h('div',{class:'hc-status',role:'status'},status));
    if (checking) {body.append(note('Checking the guild roster…'));return;}
    const impact=follow;
    if (impact && host.ready() && impact.request.current())
      body.append(button('affected','Check '+impact.label,()=>host.followPower(impact.request)));
    if (yard && host.ready()) body.append(button('yard','Inspect depot',()=>host.go('/economy/depot/'+yard)));
    const reload=button('refresh','Check requests',()=>void refresh());
    if (!d) {body.append(reload);return;}
    body.append(tag((d.right || 'View only')+' · '+d.requests.length+' waiting'));
    const why=d.closed?'The guild has closed membership requests.':!d.right?'Ask a guild officer with membership rights to decide.':
      !wallet.unlocked?'Unlock your commander to decide.':txq.paused?'Orders paused. Resume orders to decide.':
      !host.ready()?'Waiting for a fresh report.':'';
    if (why && d.requests.length) body.append(note(why));
    if (last || d.requests.length && d.right && (txq.paused || !wallet.unlocked)) body.append(reviewOrders());
    if (!d.requests.length) body.append(note('No open requests to join.'));
    if (focus) body.append(button('all','All requests',()=>void refresh()));
    for (const a of focus?d.requests.filter(r=>r.playerId===focus):d.requests.slice(0,limit)) {
      const id=a.playerId,r=recruit(id);
      const details=h('details',{class:'hc-identity','data-k':'crew-identity-'+id},h('summary',null,'Check identity'),
        note('Applicant '+id+' · Station '+(a.substationId || d.entry)));
      details.open=!!host.root.querySelector('[data-k="crew-identity-'+id+'"][open]');
      const box=h('section',{class:'hc-card'},h('div',{class:'hc-applicant'},
        portrait(r?.pfpClientRenderAttributes || r?.pfp,'sm player',id),
        h('div',null,h('strong',null,title(r)),note('Wants to join your guild'))),
        note('Rank '+d.entryRank+' · '+(!a.substationId && !d.entry?'No station':!a.substationId || a.substationId===d.entry?'Guild entry station':'Requested station')),details);
      if (r?.planetId && validId(r.planetId,'2-') && !deciding)
        box.append(button('watch-'+id,'Inspect home',()=>watch(d,a)));
      if (pending(a)) box.append(note('Decision in progress. Check Orders before trying again.'));
      else if (!why && !last) {
        // Keep the exact opener mounted through review so Cancel can restore
        // focus. decide() ignores repeat clicks while checking this request.
        const actions=row(button('approve-'+id,'Approve…',()=>void decide(d,a,true)),
          button('deny-'+id,'Deny…',()=>void decide(d,a,false)));
        if (deciding) actions.setAttribute('aria-disabled','true');
        box.append(actions);
      }
      body.append(box);
    }
    if (!focus && d.requests.length>limit) body.append(button('more','Show more',async()=>{
      const offset=limit;
      const rows=await readPeople(d.requests.slice(offset,offset+5));
      if (desk!==d || !host.open()) return;
      for (const row of rows) recruits.set(row.id,row);
      limit=offset+5;host.paint();
    }));
    if (!deciding) {
      const toggle=button('rights','Your rights',()=>{rights=!rights;host.paint();});
      toggle.setAttribute('aria-expanded',String(rights));
      body.append(row(reload,toggle));
      if (rights) {
        const source=d.closed?'This guild is closed to new requests.':
          !d.right?'You can inspect applicants. A pilot with membership rights must decide.':
          d.right==='Guild member'?'Guild members can approve or deny requests.':
          d.right==='Guild owner'?'You can decide as guild owner.':
          d.right==='Named grant'?'The guild granted you permission to decide.':
          'Your rank lets you approve or deny requests.';
        body.append(note(source),row(button('hall','Guild Hall',()=>host.go('/guild')),
          button('manage','Manage permissions',()=>host.go('/guild/perms'))));
      }
    }
  }
  return {refresh,render,settled,changed};
}
