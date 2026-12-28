/** List and sort destinations only when opening the scout chart. A result
 * is a starting point for a fresh scan, never permission to sail. */
import { store } from '../chain/store';
import { h } from '../core/dom';
import type { PlayerState } from '../game/empire';
import { chartName, displayName, worldName } from '../game/helionNames';
import { rankTargets, targets, type Sort, type Target } from '../game/targets';
import { glyph, option, isWorld } from './helionOrders';

export function showScout(p:PlayerState,aside:HTMLElement,shortlist:Target[],onRefresh:(list:Target[])=>void,choose:(id:string)=>void) {
  const input=h('input',{type:'search',class:'input',placeholder:'Pilot or world','aria-label':'Find raid destination',autocomplete:'off'});
  const results=h('div',{class:'ho-list'});
  let sorting:Sort='opening';
  const sort=option('sort','Sort',sorting,[['opening','Openings'],['ore','Most ore'],['shield','Lowest shield']],v=>{sorting=v as Sort; paint();});
  let status=shortlist.length?'':'Looking for ore…';
  const paint=()=>{
    const q=input.value.trim().toLowerCase();
    const seen=new Set<string>(),buttons:HTMLElement[]=[];
    const add=(id:string,title:string,text:string)=>{
      if (!isWorld(id) || id===p.planetId || seen.has(id) || buttons.length>=24) return;
      seen.add(id);
      buttons.push(h('button',{class:'hl-row','data-k':'scan-'+id,onclick:()=>choose(id)},glyph('planet'),
        h('span',null,[displayName(title,''),chartName(id)].filter(Boolean).join(' · ') || worldName(id,p),
          h('small',null,text)),glyph('target')));
    };
    if (isWorld(q)) add(q,'Scan world','Read the current owner and fleet');
    const matches=(id:string,name:string,planet:string)=>[name,id,planet,chartName(planet)].some(v=>v?.toLowerCase().includes(q));
    for (const t of rankTargets(shortlist.filter(t=>!q || matches(t.playerId,t.name,t.planetId)),sorting)) {
      if (buttons.length>=24) break;
      add(t.planetId,t.name,t.ore+' ore · Shield '+t.shield+' · '+(t.queued?'Occupied':t.defence));
    }
    if (q) for (const pilot of store.players.values()) {
      if (buttons.length>=24) break;
      if (matches(pilot.id,pilot.name,pilot.planetId)) add(pilot.planetId,pilot.name,'Scout this world');
    }
    results.replaceChildren(...(buttons.length?buttons:[h('p',null,status || 'No match. Try another pilot or world.')]));
  };
  input.addEventListener('input',paint);
  input.addEventListener('keydown',e=>{if (e.key==='Enter' && isWorld(input.value.trim()) && input.value.trim()!==p.planetId) choose(input.value.trim());});
  aside.append(h('p',null,'Scouts estimate the haul. Select a world to check its guards and who’s ahead of you.'),
    input,sort,results);
  paint();
  void targets().then(list=>{if (aside.isConnected) {shortlist=list;onRefresh(list);status='';paint();}},()=>{
    if (aside.isConnected) {status='No scout reports yet. Search for a pilot or world.';paint();}
  });
}
