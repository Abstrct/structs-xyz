import { tag } from './helionTools';
import { h } from '../core/dom';
import { rigKind } from '../data/catalogue';
import { controls,currentReading,readyStep } from '../game/bridge';
import { gridHealth, tradePower } from '../game/economy';
import { empire,type PlayerState } from '../game/empire';
import { worldName } from '../game/helionNames';
import { rigChoice, shiftWatts as watts } from '../game/rigChoice';
import { stepMatches } from '../game/voyage';
import { live } from '../chain/live';
import { keepFocus } from '../ui/keepFocus';
import { icon } from '../ui/icons';
import '../styles/helionSupply.css';

// A rig can lead straight from an interrupted shift to its power supply.
// Both drawers use the same on-demand entry and stylesheet.
export { showWork } from './helionWork';

interface SupplyHost {
  go:(path:string)=>void; crew:()=>void; unit:(id:string)=>void; rig?:string;
}
const action=(key:string,symbol:string,label:string,detail:string,onclick:()=>void,balance?:bigint)=>
  h('button',{class:'hl-row','data-k':key,onclick},h('span',{class:'hl-glyph',html:icon(symbol,20)}),
    h('span',null,h('span',{class:'supply-option'},label,balance!==undefined &&
      h('b',{class:balance<0n?'short':''},balance<0n?watts(-balance)+' short':watts(balance)+' left')),
    h('small',null,detail)));

export function showSupply(aside:HTMLElement,initial:PlayerState,host:SupplyHost) {
  const panel=h('div',{class:'supply-panel'});
  aside.append(panel);
  const {playerId,planetId,address,account}=initial;
  let last='',report='',lostAt=0;
  const paint=()=>{
    const p=empire.commander;
    if (!p || !controls(p) || p.playerId!==playerId || p.planetId!==planetId ||
      p.address!==address || p.account!==account) {
      last=report='';panel.replaceChildren(h('p',null,'Reopen power on your current world.'));return;
    }
    // The connection can recover before the next reading arrives. Keep the
    // last report separate from projections about what can be switched off.
    if (p.gridPending || !currentReading(p) || p.readAt<lostAt) {
      if (last==='paused') return;
      last='paused';lostAt=Date.now();
      const retry=action('power-retry','refresh','Check power again','Request a new report from the colony.',async()=>{
        retry.disabled=true;
        const status=retry.querySelector('small')!;
        status.textContent='Contacting the colony…';
        try { await empire.refresh(playerId); }
        catch { /* Keep the last confirmed report until the colony responds. */ }
        status.textContent='Still waiting for the colony. Try again.';
        retry.disabled=false;
      });
      keepFocus(panel,()=>panel.replaceChildren(
        h('section',{class:'supply-view','data-stale':'true','aria-live':'polite'},
          tag(worldName(planetId,p)),h('h3',null,'Signal lost'),
          report && h('p',null,'Last report · '+report),
          h('small',null,'Wait for a fresh report before changing power.')),retry));
      return;
    }
    lostAt=0;
    const s=host.rig?p.structs.get(host.rig):undefined;
    if (host.rig && (!s || s.destroyed || s.locationId!==p.planetId)) {
      last=report='';panel.replaceChildren(h('p',null,'That machine has left the site. Inspect the new position.'));return;
    }
    const {supply,demand,headroom}=gridHealth(p);
    const step=s && !p.retainedSteps?.has(s.id) && p.steps.get(s.id);
    const valid=s && step && stepMatches(p,s.id,s.typeId,step) && Number(p.day?.deadline)*1000>live.now();
    const draw=BigInt(s?.built && !s.online && !(valid && step && step.solvedToday)?s.type?.passiveDraw || 0:0);
    const left=headroom-draw, short=left<0n;
    const home=worldName(p.planetId,p), name=s?.type?.defaultCosmeticName || home;
    // Compare the rig with the spare power it can actually use. If the grid
    // is already overdrawn, the shortfall includes the existing loads too.
    const startup=draw>0n && headroom>=0n;
    const balance=short?tradePower(-left)+' short':tradePower(left)+(draw?' left after startup':' free');
    report=[s && name,valid && step && step.progress+'/'+step.required,balance].filter(Boolean).join(' · ');
    const available=startup?headroom:supply, needed=startup?draw:demand+draw;
    const filled=100*Number(short?available:needed)/Math.max(1,Number(available),Number(needed));
    const parts:HTMLElement[]=[
      h('section',{class:'supply-view','aria-live':'polite','data-short':String(short)},
        tag([s && home,name,s?(s.online?'Online':s.built?'Offline':'Building'):'Station share'].filter(Boolean).join(' · ')),
        h('h3',null,balance),
        h('div',{class:'supply-track','aria-hidden':'true'},h('i',{style:{width:filled+'%'}})),
        h('p',null,startup?watts(available)+' free · '+watts(draw)+' to start':
          tradePower(supply)+' supply · '+tradePower(demand)+' in use'+(draw?' + '+watts(draw)+' to start':'')),
        h('small',null,tradePower(p.capacity)+' local + '+tradePower(p.connectionCapacity)+' grid'+
          (startup?' · '+tradePower(demand)+' in use':''))),
    ];
    if (s && rigKind(s.type)) {
      if (valid && step) {
        const held=step.underRaid || step.submissionBlocker==='under_raid' || p.planet?.Planet.locationListStart ||
          Number(p.planet?.Planet.locationListCount)>0;
        parts.push(h('p',{class:'supply-step'},
          step.required<=12 && h('span',{'aria-hidden':'true'},Array.from({length:step.required},(_,i)=>
            h('i',{class:i<step.progress?'lit':''}))),
          h('b',null,step.progress+'/'+step.required),
          step.solvedToday?'Today’s step is in.':held?'Clear orbit to finish.':!step.hasOre?'Waiting for ore.':
            short?'More power needed.':s.online?'Awaiting credit.':
              readyStep(p,step.kind===1?'mine':'refine',s.id)?'Start '+name+' to resume.':'Check '+name+' before starting.'));
      } else parts.push(h('p',{class:'supply-step'},s.built?'Checking the current shift.':'Construction is still underway.'));
    }
    const choice=rigChoice(p,s?.id);
    if (choice) {
      parts.push(tag('Compare shifts · '+choice.reset),
        h('p',{class:'supply-step'},'Running both at once takes '+watts(choice.short)+' more.'));
      for (const rig of [choice.first,choice.other]) parts.push(
        action('supply-'+rig.kind,rig.kind==='mine'?'mine':'alpha','View '+rig.name+' · '+rig.count,
          rig.remaining+' · '+watts(rig.draw)+' to start',()=>host.unit(rig.id),rig.left));
    }
    const suffix=s && rigKind(s.type)?'/'+s.id:'';
    parts.push(action('power-grid','grid','Route power','Connect an existing supply',()=>host.go('/economy/power'+suffix)),
      action('power-trade','power','Energy market','Compare rentals and expiry dates',()=>host.go('/economy/market'+suffix)),
      action('power-crew','team','Ask the crew',short?'Request power or check calls':'Check calls or ask for help',host.crew));
    const loads=[...p.structs.values()].filter(u=>u.built && u.online && !u.destroyed && u.type?.passiveDraw &&
      u.typeId!==1 && u.typeId<20 && u.locationId===p.planetId && u.id!==s?.id);
    if (loads.length) parts.push(tag(draw?'If you pause one and start '+name:'If you pause one machine'));
    for (const u of loads) {
      const power=BigInt(u.type!.passiveDraw), balance=left+power;
      const kind=rigKind(u.type);
      const cost=u.typeId===19?'Lose '+u.type!.planetaryShieldContribution+' shield and cannon fire':
        kind==='mine'?'Mining stops':kind==='refine'?'Refining stops':
        u.type!.planetaryShieldContribution?'Lose '+u.type!.planetaryShieldContribution+' shield':'Lose active protection';
      parts.push(action('load-'+u.id,kind==='mine'?'mine':kind?'alpha':'shield',
        u.type!.defaultCosmeticName+' · '+tradePower(power),cost,()=>host.unit(u.id),balance));
    }
    const next=parts.map(n=>n.outerHTML).join('');
    if (next!==last) {last=next;keepFocus(panel,()=>panel.replaceChildren(...parts));}
  };
  const off=[empire.onChange(paint),live.onState(paint),live.onBlock(paint)];
  paint();
  return ()=>off.forEach(f=>f());
}
