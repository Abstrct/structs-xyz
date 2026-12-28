/** Selling power on the bridge. A simulation can suggest idle feeds.
 * Only an explicit connect review can issue a real order. */
import { live } from '../../chain/live';
import { store } from '../../chain/store';
import { h } from '../../core/dom';
import { blocksToDuration } from '../../core/util';
import { stationFlow } from '../../game/economy';
import { displayName, pilotName } from '../../game/helionNames';
import type { AllocRow, Galaxy, ProviderRow } from './data';
import { connectPower, tradeAmount as amount, tradePower as watts } from './delivery';
import { routeHeld } from './deliveryReview';
import { btn, select, type EcoCtx } from './kit';
import { backupFeed, previewStation, providerStations, receivingShare, settlementAt } from './providerForecast';

const text=(s:string,cls='')=>h('p',{class:cls},s);
const tag=(s:string)=>h('b',{class:'hl-tag'},s);
const pair=(a:bigint,b:bigint)=>a===b ? watts(a)+' each, unchanged' : watts(a)+' → '+watts(b)+' each';
const access=(p:ProviderRow)=>p.shut==='closing'?'Closing':p.shut?'On hold':
  p.accessPolicy==='openMarket'?'Open market':p.accessPolicy==='guildMarket'?'Permission required':
    p.accessPolicy==='closedMarket'?'Closed to new rentals':'Check access';
function source(f:AllocRow,g:Galaxy) {
  const id=f.sourceObjectId;
  return displayName(g.subs.get(id)?.name,
    id.startsWith('0-') ? displayName(store.guildName(id),'Guild') :
      id.startsWith('3-') ? 'Reactor' : pilotName(id,'Power feed'))+' · '+watts(f.power);
}

export function showProviders(view:HTMLElement,ctx:EcoCtx,g:Galaxy) {
  const list=providerStations(g,ctx.me!.playerId);
  view.className='trade-power supplier';
  view.replaceChildren();
  if (!list.length) return view.append(text('You have no power offers here.'));
  const which=select(ctx,'selling',list.map(s=>[s.id,displayName(s.station?.name,'Station')+' · '+s.leases.length+' rentals']),{label:'Choose station'});
  if (list.length>1) {
    view.append(which.el);
    which.sel.onchange=()=>{which.sel.blur();ctx.repaint();};
  }
  const s=list.find(x=>x.id===which.sel.value)!;
  const sub=s.station;
  const height=BigInt(Math.max(live.height,g.height));
  const name=displayName(sub?.name,'Your station');
  if (!sub || !s.ready || !height || Date.now()-g.loadedAt>120_000 || height>BigInt(g.height)+60n) {
    view.append(tag(name),text(sub?.closing?'Station closing. Review active rentals before moving power.':
      'Supply and commitments unverified. Refresh before promising power.','warn'));
    return;
  }

  const room=sub.capacity-sub.load;
  const policies=s.offers.map(access);
  const counts=new Map<string,number>();
  for (const policy of policies) counts.set(policy,1+(counts.get(policy) || 0));
  const short=(label:string)=>label==='Closed to new rentals'?'closed':label==='Permission required'?'restricted':label.toLowerCase();
  const percent=(n:bigint)=>sub.capacity ? Number(n*1000n/sub.capacity)/10 : 0;
  view.append(h('section',{class:'trade-balance','data-short':String(!room)},
    tag(name+' · '+watts(sub.capacity)+' usable'),h('strong',null,watts(room)+' spare'),
    h('div',{class:'supply-pool','aria-hidden':'true'},h('i',{style:{width:percent(s.committed)+'%'}}),
      h('i',{style:{width:percent(sub.load-s.committed)+'%'}})),
    text(watts(s.committed)+' committed by you'+(sub.load>s.committed?' · '+watts(sub.load-s.committed)+' on other routes':'')),
    sub.connections>0n && text(sub.connections+' connected · '+watts(sub.share)+' each from the spare power'),
    text(policies.length===1 ? policies[0] : 'Offers · '+[...counts].map(([label,n])=>n+' '+short(label)).join(' · '),'t-tiny')));

  const key='loss:'+s.id;
  const testing=ctx.drafts.has(key) ? ctx.drafts.get(key)==='1' : s.urgent;
  const change=(yes:boolean)=>{
    ctx.drafts.set(key,yes?'1':'0');
    ctx.repaint();
  };
  const mode=(test:boolean)=>{
    const b=btn(test?'Test supply loss':'Customer expiry',()=>change(test),testing===test?'solid':'');
    b.dataset.k=test?'test-loss':'next-expiry';
    b.setAttribute('aria-pressed',String(test===testing));
    return b;
  };
  const inputs=s.incoming;
  const duration=(end:bigint)=>blocksToDuration(Number(end-height),g.blockSeconds);
  if (s.nextLoss && s.nextLoss>height) view.append(text(source(inputs[0],g)+' supply ends in ~'+duration(s.nextLoss)+'.'+
    (s.urgent?' Your first rental ends in ~'+duration(s.leases[0].a.endBlock)+'.':''),'warn'));
  view.append(h('div',{class:'trade-tabs'},mode(false),mode(true)));
  if (testing && !inputs.length) return view.append(text('No incoming feed to test.'));
  const pick=select(ctx,key+':source',inputs.map(f=>[f.id,source(f,g)]),{label:'If this feed drops'});
  if (testing) {
    if (inputs.length>1) {
      view.append(pick.el);
      pick.sel.onchange=()=>{pick.sel.blur();ctx.repaint();};
    } else view.append(tag('If this feed drops · '+source(inputs[0],g)));
  }
  const preview=previewStation(s,height,testing?pick.sel.value:undefined);
  if (!preview) {
    view.append(text(s.leases.length || (s.nextLoss && s.nextLoss<=height) ? 'Contract window changed. Refresh to check settlement.' : 'No rentals due.'));
    return;
  }
  const cut=new Map(preview.cuts.map((f,i)=>[f.id,i+1]));
  const exposed=s.leases.find(x=>cut.has(x.a.allocationId));
  const risk=cut.size===1 && exposed ? pilotName(exposed.a.owner,'A customer')+'’s '+watts(exposed.a.capacity)+' rental at risk' :
    cut.size ? cut.size+' outgoing '+(cut.size===1?'feed':'feeds')+' at risk' : 'All outgoing feeds hold';
  const changeLine=testing ? risk : watts(preview.released)+' returns in ~'+duration(s.leases[0].a.endBlock);
  const report=h('section',{class:'supply-test','aria-live':'polite'},
    tag(testing?'Loss preview':'If supply holds'),h('b',null,changeLine),
    text(name+' · '+watts(preview.spare)+' spare'+(sub.connections?' · '+pair(sub.share,preview.share):'')));
  for (const [id,loss] of preview.destinations) {
    const dest=g.subs.get(id),after=receivingShare(dest,loss);
    report.append(text(displayName(dest?.name,'Receiving station')+' · '+(dest && after!=null ? dest.connections+' connected · ' : '')+(after==null?
      watts(loss)+' lost. Check downstream supply.' : pair(dest!.share,after))));
  }
  view.append(report);
  if (preview.input && preview.backup) {
    report.append(text('Bring in at least '+watts(preview.backup)+' before this loss to keep every route.','warn'));
    const input=preview.input;
    const neededAt=g.agreements.find(a=>a.allocationId===input.id)?.endBlock;
    const candidates=g.allocs.filter(f=>!routeHeld(ctx.me!,f));
    const find=(feeds:AllocRow[],by?:bigint)=>backupFeed({agreements:g.agreements,allocs:feeds},ctx.me!.playerId,
      s.id,input.sourceObjectId,preview.backup,height,by);
    const spare=find(candidates,neededAt);
    if (spare && stationFlow(sub,spare.power)) {
      const lease=g.agreements.find(a=>a.allocationId===spare.id);
      const button=btn('Review routing to '+name,()=>void connectPower(ctx,spare,sub));
      button.dataset.k='review-backup';
      view.append(h('div',{class:'eco-item'},tag('Available now'),
        text(source(spare,g)+(lease?' rented · ~'+duration(lease.endBlock)+' left':' unconnected')),button));
    } else if (neededAt && find(candidates)) report.append(text('Your spare rental ends too soon to cover this loss.','warn'));
    else if (find(g.allocs,neededAt)) report.append(text('Backup feed is unavailable. Refresh to check its route.','warn'));
  }
  if (!s.leases.length) return view.append(text('No active rentals.'));
  view.append(tag(testing?'Your customers · At risk first':'Your customers · Soonest first'));
  const rank=(id:string)=>cut.get(id) || Infinity;
  const ordered=testing ? [...s.leases].sort((a,b)=>rank(a.a.allocationId)-rank(b.a.allocationId)) : s.leases;
  for (const {a,offer,feed} of ordered) {
    const hit=cut.has(a.allocationId), dest=feed!.destinationId;
    const row=h('div',{class:'eco-item','data-affected':String(hit)},
      h('div',{class:'spread'},h('b',null,pilotName(a.owner,'Customer')+' · '+watts(a.capacity)),h('b',null,'~'+duration(a.endBlock)+' left')),
      text(dest ? 'To '+displayName(g.subs.get(dest)?.name,'another station') : 'Unconnected · Still billed',dest?'':'warn'),
      text(access(offer)+(hit?(testing?' · At risk':' · Next to expire'):''),'t-tiny'));
    if (testing && hit) {
      const settlement=settlementAt(offer,a,height);
      row.append(text(settlement?'If cut now, return '+amount(settlement.unused,offer.rate.denom)+' unused + '+
        amount(settlement.penalty,offer.rate.denom)+' penalty.':'Check settlement before changing supply.','warn'));
    }
    view.append(row);
  }
}
