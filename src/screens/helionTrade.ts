/** Trade stays over the current commander's world. Never fall through to
 * a remembered market actor, or carry that actor's drafts into this visit. */
import { withStyles } from '../core/sceneAssets';
import { h, dismissConfirms } from '../core/dom';
import { live } from '../chain/live';
import { controls,currentReading } from '../game/bridge';
import { empire,type PlayerState } from '../game/empire';
import { txq } from '../wallet/queue';
import { wallet } from '../wallet/wallet';
import { keepFocus } from '../ui/keepFocus';
import { eco } from '../ui/economy/data';
import { resolveRig } from '../ui/economy/delivery';
import { recheckRoutes } from '../ui/economy/deliveryReview';
import { btn,type EcoCtx } from '../ui/economy/kit';
import '../styles/helionTrade.css';

let depot:typeof import('../ui/economy/depot')|undefined;
export const arrival=(p:PlayerState)=>controls(p) && currentReading(p)?depot?.delivery(p):undefined;

interface TradeHost {
  path:string;
  escort?:import('./helionField').EscortLookup;
  go:(path:string)=>void;
  detail:(path:string)=>void;
  build:(id:number)=>void;
  orders:()=>void;
  crew:()=>void;
  close:()=>void;
}
export function showTrade(aside:HTMLElement,initial:PlayerState,host:TradeHost) {
  const {playerId,planetId,account,address}=initial;
  const draft=new Map<string,string>();
  const handover:import('../ui/economy/handover').Handover={};
  const stop=()=>{
    handover.draft?.control.abort();
    handover.draft=undefined;
  };
  const panel=h('div',{class:'trade-station'});
  const heading=aside.querySelector('h2')!;
  const yard=host.path.startsWith('/economy/depot');
  let path=host.path,closed=false,failed=false,loading=true,press=false,dirty=false,timer=0;
  let market:typeof import('../ui/economy/market')|undefined;
  heading.textContent=yard?'Fleet Depot':'Station supply';
  aside.append(panel);
  const owner=()=>{
    const p=empire.commander;
    return !closed && aside.isConnected && p && controls(p) && p.playerId===playerId &&
      p.address===address && p.account===account && p.planetId===planetId && currentReading(p);
  };
  const refresh=async()=>{
    loading=true;
    failed=false;
    try {
      if (yard) {
        depot=await withStyles('shipyard',()=>import('../ui/economy/depot'));
        depot.invalidate();
        await eco.loadMine();
      } else {
        [market]=await Promise.all([import('../ui/economy/market'),eco.refresh()]);
        if (owner() && eco.galaxy && !eco.galaxyError) await recheckRoutes(initial,eco.galaxy.allocs);
      }
    } catch {failed=true;}
    loading=false;
    schedule();
  };
  const navigate=(target:string)=>{
    if (!owner()) return;
    if (yard && target==='/economy/market') return host.go(target);
    if (target==='/ops/queue' || target==='/ops/proofs') return host.orders();
    if (/^\/economy\/(market|power|depot|supplying)(\/|$)/.test(target)) {
      path=target;aside.scrollTop=0;schedule();
    } else host.go(target);
  };
  const draw=()=>{
    const route=path, [, ,tab,arg]=route.split('/');
    const me=eco.mine.get(address);
    const trade=h('div',{class:yard?'tab-depot':'trade-power'});
    const detail=btn(yard?'Depot tools':tab==='supplying'?'Manage offers':'Advanced grid controls',
      ()=>host.detail(route.replace('/economy/supplying','/economy/market')));
    detail.dataset.k='trade-detail';
    const tools=h('div',{class:'trade-tools'},btn('Refresh',()=>void refresh()),!host.escort && detail);
    const current=()=>!!(owner() && path===route && (!host.escort || host.escort()));
    if (!owner()) {
      dismissConfirms();
      panel.replaceChildren(h('p',null,'Waiting for your colony to check in.'));
      return;
    }
    if (host.escort && !host.escort()) dismissConfirms();
    if (loading || failed || !me || me.playerId!==playerId || me.account!==account ||
        me.player.planetId!==planetId || (!yard && (!eco.galaxy || eco.galaxyError))) {
      panel.replaceChildren(h('p',null,loading?'Contacting the station…':'Station unavailable. Try again.'),tools);
      return;
    }
    // The buyer's own queued order invalidates the quote. Close the same
    // visit even then, without ever dismissing a later one.
    const bridge={...host,handover,close:()=>{if (owner() && path===route) host.close();}};
    const ctx:EcoCtx={host:trade,bridge,me,arg,current,navigate,drafts:draft,repaint:schedule,rig:resolveRig(me,arg)};
    if (yard) depot!.mountDepot(ctx);
    else {
      if (arg?.startsWith('5-') && !ctx.rig) trade.append(h('p',null,'Check that machine again before routing power.'));
      else market!.bridgeMarket(ctx,tab);
      trade.append(btn('Ask the crew',host.crew));
    }
    panel.replaceChildren(trade,tools);
  };
  function schedule() {
    if (closed || timer) return;
    timer=window.setTimeout(()=>{
      timer=0;
      const a=document.activeElement;
      if (owner() && (press || (a && panel.contains(a) && a.matches('input,select,textarea')))) {
        dirty=true;return;
      }
      const top=aside.scrollTop;
      handover.selected=undefined;
      keepFocus(panel,draw);
      if (handover.draft && handover.selected!==handover.draft.key) stop();
      aside.scrollTop=top;
    },80);
  }
  const release=()=>{
    press=false;
    if (dirty) {dirty=false;schedule();}
  };
  panel.onpointerdown=()=>{press=true;};
  panel.addEventListener('focusout',()=>{if(!press)release();});
  window.addEventListener('pointerup',release,true);
  window.addEventListener('pointercancel',release,true);
  const off=[wallet.onChange(schedule),empire.onChange(schedule),eco.onChange(schedule),live.onState(schedule),txq.onChange(schedule)];
  const check=setInterval(()=>{if (!document.hidden && (!yard || depot?.needsRefresh() || !owner())) schedule();},10000);
  draw();
  void refresh();
  return ()=>{
    closed=true;
    stop();
    for (const stop of off) stop();
    clearInterval(check); clearTimeout(timer);
    window.removeEventListener('pointerup',release,true);
    window.removeEventListener('pointercancel',release,true);
    dismissConfirms();
  };
}
