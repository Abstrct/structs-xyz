import { h } from '../core/dom';
import { act } from '../game/actions';
import { currentReading, controls } from '../game/bridge';
import { empire, type PlayerState } from '../game/empire';
import { displayName } from '../game/helionNames';
import { homeNameProblem } from '../game/homeName';
import { txq } from '../wallet/queue';
import { wallet } from '../wallet/wallet';

export function showHomeName(aside:HTMLElement,p:PlayerState,host:{valid:()=>boolean;vault:()=>void;close:()=>void}) {
  const previous=p.planet?.Planet.name || '';
  const box=h('input',{class:'input',value:displayName(previous,''),autocomplete:'off',autocapitalize:'words',
    'aria-label':'World name','aria-describedby':'world-note',placeholder:'World name'});
  const message=h('p',{id:'world-note',role:'status'});
  const publish=h('button',{class:'btn','data-k':'publish-name',type:'button',disabled:true},'Publish name');
  aside.append(h('p',null,'Other pilots will see this name on their charts. Past names stay public.'),box,message,publish);
  let order='', finished=false;
  function refresh() {
    if (!host.valid() || finished) return;
    const current=empire.commander;
    const job=order && txq.jobs.find(j=>j.id===order);
    const name=box.value.normalize('NFC');
    const busy=txq.active.some(j=>j.playerId===p.playerId &&
      j.msgs.some(m=>/\.MsgPlanet(UpdateName|Explore)$/.test(m.typeUrl)));
    const changed=!current || !controls(current) || current.planet?.Planet.id!==p.planetId ||
      current.planet.Planet.owner!==p.playerId || (current.planet.Planet.name || '')!==previous;
    box.disabled=busy;
    publish.disabled=true;
    if (job && job.status==='success') {
      finished=true;
      void empire.refresh(p.playerId);
      host.close();
      return;
    }
    if (busy) {message.textContent='Waiting for your charts to update…';return;}
    if (changed) {message.textContent='Your charts changed. Reopen your homeworld.';return;}
    if (!currentReading(current)) {message.textContent='Waiting for a fresh view of home…';return;}
    const problem=homeNameProblem(name);
    message.textContent=job && job.status==='failed'?'Name unchanged. Check your orders before trying again.':
      !name || name===previous?'Choose a name with 3 to 25 characters.':problem || 'Home of '+displayName(current.name,'your fleet')+' · '+name;
    publish.textContent=wallet.unlocked?'Publish name':'Unlock to name your world';
    publish.disabled=!!problem || name===previous;
  }
  box.oninput=()=>{order='';refresh();};
  publish.onclick=()=>{
    if (!host.valid() || finished) return;
    refresh();
    if (publish.disabled) return;
    if (!wallet.unlocked) return host.vault();
    const name=box.value.normalize('NFC');
    order=act.renamePlanet(p,name,{kind:'world-name',previous,name,address:p.address,player:p.playerId,world:p.planetId}).id;
    refresh();
  };
  const off=txq.onChange(refresh);
  const offWorld=empire.onChange(refresh), offWallet=wallet.onChange(refresh);
  return ()=>{off();offWorld();offWallet();};
}
