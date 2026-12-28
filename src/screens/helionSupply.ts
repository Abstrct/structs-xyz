import { h } from '../core/dom';
import { formatPower } from '../core/util';
import { rigKind } from '../data/catalogue';
import { controls,currentReading } from '../game/bridge';
import { formatDecimal,gridHealth } from '../game/economy';
import { empire,type PlayerState } from '../game/empire';
import { stepMatches } from '../game/voyage';
import { live } from '../chain/live';
import { keepFocus } from '../ui/keepFocus';
import { icon } from '../ui/icons';
import '../styles/helionSupply.css';

interface SupplyHost {
  go:(path:string)=>void; crew:()=>void; unit:(id:string)=>void; rig?:string;
}
const watts=(n:bigint)=>formatDecimal(n,3)+' W';
const action=(key:string,symbol:string,label:string,detail:string,onclick:()=>void,balance?:bigint)=>
  h('button',{class:'hl-row','data-k':key,onclick},h('span',{class:'hl-glyph',html:icon(symbol,20)}),
    h('span',null,h('span',{class:'supply-option'},label,balance!==undefined &&
      h('b',{class:balance<0n?'short':''},balance<0n?watts(-balance)+' short':watts(balance)+' left')),
    h('small',null,detail)));
const tag=(text:string)=>h('span',{class:'hl-tag'},text);

export function showSupply(aside:HTMLElement,initial:PlayerState,host:SupplyHost) {
  const panel=h('div',{class:'supply-panel'});
  aside.append(panel);
  let last='';
  const paint=()=>{
    const p=empire.commander;
    if (!p || !controls(p) || p.playerId!==initial.playerId || p.planetId!==initial.planetId ||
      p.address!==initial.address || p.account!==initial.account || !currentReading(p)) {
      last='';panel.replaceChildren(h('p',null,'Waiting for a current colony reading.'));return;
    }
    const s=host.rig?p.structs.get(host.rig):undefined;
    if (host.rig && (!s || s.destroyed || s.locationId!==p.planetId)) {
      last='';panel.replaceChildren(h('p',null,'That machine has left the site. Inspect the new position.'));return;
    }
    const {supply,demand,headroom}=gridHealth(p);
    const draw=BigInt(s?.built && !s.online?s.type?.passiveDraw || 0:0);
    const left=headroom-draw, short=left<0n;
    const step=s && !p.retainedSteps?.has(s.id) && p.steps.get(s.id);
    const valid=s && step && stepMatches(p,s.id,s.typeId,step) && Number(p.day?.deadline)*1000>live.now();
    const name=s?.type?.defaultCosmeticName || p.planet?.Planet.name || 'Colony';
    // Compare the rig with the spare power it can actually use. If the grid
    // is already overdrawn, the shortfall includes the existing loads too.
    const startup=draw>0n && headroom>=0n;
    const available=startup?headroom:supply, needed=startup?draw:demand+draw;
    const filled=100*Number(short?available:needed)/Math.max(1,Number(available),Number(needed));
    const parts:HTMLElement[]=[
      h('section',{class:'supply-view','aria-live':'polite','data-short':String(short)},
        tag([s && p.planet?.Planet.name,name,s?(s.online?'Online':s.built?'Offline':'Building'):'Station share'].filter(Boolean).join(' · ')),
        h('h3',null,short?watts(-left)+' short':watts(left)+(draw?' left after startup':' free')),
        h('div',{class:'supply-track','aria-hidden':'true'},h('i',{style:{width:filled+'%'}})),
        h('p',null,startup?watts(available)+' free · '+watts(draw)+' to start':
          formatPower(supply)+' supply · '+formatPower(demand)+' in use'+(draw?' + '+watts(draw)+' to start':'')),
        h('small',null,formatPower(p.capacity)+' local + '+formatPower(p.connectionCapacity)+' grid'+
          (startup?' · '+formatPower(demand)+' in use':''))),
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
            s.online?'Awaiting credit.':step.activationBlocker?'Check '+name+' before starting.':'Start '+name+' to resume.'));
      } else parts.push(h('p',{class:'supply-step'},s.built?'Checking the current shift.':'Construction is still underway.'));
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
        u.type!.defaultCosmeticName+' · '+formatPower(power),cost,()=>host.unit(u.id),balance));
    }
    const next=parts.map(n=>n.outerHTML).join('');
    if (next!==last) {last=next;keepFocus(panel,()=>panel.replaceChildren(...parts));}
  };
  const off=[empire.onChange(paint),live.onState(paint),live.onBlock(paint)];
  paint();
  return ()=>off.forEach(f=>f());
}
