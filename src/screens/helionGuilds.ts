import { lcd } from '../chain/lcd';
import { store } from '../chain/store';
import { h, portrait } from '../core/dom';
import { icon } from '../ui/icons';
import { powerReserve as reserve } from '../game/economy';
import { currentReading } from '../game/bridge';
import { validId } from '../game/depotId';
import { empire, type PlayerState } from '../game/empire';
import { guildApplication, guildApplications, guildDecision, guildMessage, guildTitle, requestsOpen, verbs,
  type Company, type GuildChoice, type GuildMove } from '../game/guildMove';
import { displayName, pilotName, worldName } from '../game/helionNames';
import { txq } from '../wallet/queue';
import { wallet } from '../wallet/wallet';
import '../styles/helionCrew.css';
import '../styles/helionGuilds.css';

const note=(text:string)=>h('p',null,text);
const tag=(text:string)=>h('span',{class:'hl-tag'},text);
const row=(...items:HTMLElement[])=>h('div',{class:'hc-actions'},items);
const button=(key:string,label:string,run:()=>void)=>h('button',{class:'hl-tool','data-k':'guild-'+key,onclick:run},label);

export function showGuilds(aside:HTMLElement,p:PlayerState,host:{
  valid:()=>boolean; crew:()=>void; vault:()=>void; orders:()=>void; hall:()=>void;
}) {
  const root=h('div',{class:'hc-crew'});
  const actor={address:p.address,player:p.playerId,from:p.guildId};
  const pending=()=>txq.active.some(j=>j.playerId===actor.player && j.msgs.some(m=>m.typeUrl.includes('.MsgGuildMembership')));
  const current=()=>host.valid() && !!empire.commander && currentReading(empire.commander);
  const reload=()=>void browse();
  const back=()=>button('list','All guilds',reload);
  let ticket=0,job='';
  aside.append(root);
  function status(text:string) {
    root.replaceChildren(note(text),row(back(),button('orders','Orders',host.orders)));
  }
  async function browse() {
    delete aside.dataset.preview;
    const t=++ticket;
    root.replaceChildren(note('Checking guilds and invitations…'));
    try {
      const [all,apps]=await Promise.all([lcd.list<Company>('guild','Guild'),guildApplications()]);
      if (ticket!==t || !host.valid()) return;
      const others=all.filter(g=>validId(g.id,'0-') && g.id!==actor.from).map(g=>({
        g,title:guildTitle(g),proposal:guildApplication(apps,actor.player,g.id),
      })).sort((a,b)=>Number(!!b.proposal)-Number(!!a.proposal) || a.title.localeCompare(b.title));
      const here=all.find(g=>g.id===actor.from);
      const cards=others.map(({g,title,proposal})=>{
        const reason=proposal?.joinType==='invite'?'Invitation':proposal?'Request pending':requestsOpen(g)?'Taking requests':'By invitation';
        const lead=pilotName(g.owner,'');
        const people=store.coreLoaded?store.members(g.id):0;
        const identity=[lead && 'Led by '+lead,people && (people===1?'1 pilot':people+' pilots')].filter(Boolean).join(' · ');
        const leader=store.players.get(g.owner);
        const card=h('section',{class:'hc-card'},h('div',{class:'hc-applicant'},leader && lead?
          portrait(leader.pfpClientRenderAttributes,'',leader.id):h('span',{class:'hg-flag',html:icon('flag',21)}),
          h('div',null,tag(reason),h('strong',null,title),identity && note(identity))));
        if (proposal?.joinType==='invite' && proposal.proposer!==g.owner)
          card.append(note('Invited by '+pilotName(proposal.proposer,'a guild officer')));
        const choose=(c:GuildChoice,text:string)=>button(c+'-'+g.id,text,()=>void review(g,c));
        if (proposal?.joinType==='request') card.append(row(choose('withdraw','Review request')));
        else if (proposal) card.append(row(choose('accept','Review invitation'),choose('decline','Decline…')));
        else if (requestsOpen(g)) card.append(row(choose('request','Compare power & rank')));
        return card;
      });
      root.replaceChildren(tag(actor.from?'Your crew':'Independent pilot'),
        ...(actor.from?[h('strong',null,here?guildTitle(here):'Current guild'),row(button('crew','Crew calls',host.crew))]:[]),
        ...(pending()?[note('A membership order is underway.'),row(button('orders','Orders',host.orders))]:[]),
        ...cards, ...(!cards.length?[note('No other guilds are in range.')]:[]),
        row(button('refresh','Refresh',reload),button('hall','Guild Hall',host.hall)));
    } catch { if (t===ticket && host.valid()) status('Couldn’t check every invitation. Try again.'); }
  }

  async function review(company:Company,choice:GuildChoice) {
    if (!host.valid()) return;
    if (pending()) return status('A membership order is underway.');
    if (!current()) return status('Waiting for a current report from home.');
    const t=++ticket;
    root.replaceChildren(note('Checking your crew and power…'),row(back()));
    try {
      const {review:plan,g,forecast,risk}=await guildDecision(actor,company.id,choice);
      if (t!==ticket || !host.valid()) return;
      if (g.owner!==company.owner || guildTitle(g)!==guildTitle(company)) return status('This guild changed. Choose again.');
      const title=guildTitle(g), join=choice==='accept';
      const card=h('section',{class:'hc-card'},h('div',{class:'hc-applicant'},portrait(p.pfp,'',p.playerId),
        h('div',null,tag(displayName(p.name,'Your pilot')),h('strong',null,title))));
      if (forecast) {
        const old=actor.from?'leave '+displayName(store.guildName(actor.from),'your current guild')+' and ':'';
        card.append(note((join?'You’ll ':'If approved, you’ll ')+old+'join '+title+' at rank '+g.entryRank+'.'),
          tag('Power on '+worldName(p.planetId,p)));
        if (forecast.next===undefined || forecast.current===undefined) card.append(note(forecast.station+' · Power reserve unknown.'));
        else card.append(h('strong',{class:forecast.next<0n?'hg-risk':'hg-clear'},reserve(forecast.current)+' → '+reserve(forecast.next)),
          note(forecast.station+' · '+(forecast.next<0n?'Some machines may go dark.':'Estimate based on today’s crew.')));
        if (risk) card.append(h('strong',{class:'hg-risk'},risk.text));
        if (!join) card.append(note('Approval moves you automatically. Power may change before then.'));
      } else card.append(note(choice==='withdraw'?'This guild can no longer approve your request. Your crew stays the same.':
        'This invitation will close. Your crew stays the same.'));
      aside.dataset.preview='';
      root.replaceChildren(card,row(back(),button('confirm',wallet.unlocked?verbs[choice]:'Unlock commander',()=>void commit(plan,title))));
      aside.scrollTop=0;
      root.querySelector('button')?.focus({preventScroll:true});
    } catch {if (t===ticket && host.valid()) status('Check your membership rights, invitation and station before trying again.');}
  }

  async function commit(plan:GuildMove,title:string) {
    if (!host.valid() || pending()) return;
    if (!wallet.unlocked) return host.vault();
    const t=++ticket;
    root.replaceChildren(note('Checking for changes…'));
    try {
      const check=await guildDecision(actor,plan.guild,plan.choice);
      if (t!==ticket || !host.valid()) return;
      if (!current() || !wallet.unlocked || pending() || check.review.facts!==plan.facts || guildTitle(check.g)!==title)
        return status('The crew or power supply changed. Review it again.');
      job=txq.enqueue(guildMessage(plan),{label:verbs[plan.choice]+' · '+title,playerId:p.playerId,
        account:p.account,source:'you',review:plan}).id;
      status('Waiting for the guild roster to update…');
    } catch {if (t===ticket && host.valid()) status('Your order could not be verified. Check the roster again.');}
  }
  const off=txq.onSettled(j=>{
    if (j.id!==job || !host.valid()) return;
    job='';
    void empire.refresh(p.playerId);
    if (j.status==='success') reload();
    else status('Membership order stopped. Check your crew before trying again.');
  });
  reload();
  return ()=>{ticket++;off();};
}
