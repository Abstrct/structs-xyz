/** List and sort destinations only when opening the scout chart. A result
 * is a starting point for a fresh scan, never permission to sail. */
import { store } from '../chain/store';
import { h } from '../core/dom';
import type { PlayerState } from '../game/empire';
import { chartName, displayName, worldName } from '../game/helionNames';
import { rankTargets, targets, type Sort, type Target } from '../game/targets';
import { glyph, option, isWorld } from './helionOrders';
import { matches, pilotSearch, results } from './helionSearch';

export function showScout(p:PlayerState,aside:HTMLElement,shortlist:Target[],onRefresh:(list:Target[])=>void,choose:(id:string)=>void) {
  const input=h('input',{type:'search',class:'input',placeholder:'Pilot or world','aria-label':'Find raid destination',autocomplete:'off'});
  const list=h('div',{class:'ho-list'});
  let sorting:Sort='opening';
  const sort=option('sort','Sort',sorting,[['opening','Openings'],['ore','Most ore'],['shield','Lowest shield']],v=>{
    sorting=v as Sort; ranked=undefined;void search.show();
  });
  let status=shortlist.length?'':'Looking for ore…';
  let ranked:Target[]|undefined;
  const search=pilotSearch(input,function*(q){
    const seen=new Set<string>(),buttons:HTMLElement[]=[];
    const add=(id:string,title:string,text:string)=>{
      if (!isWorld(id) || id===p.planetId || seen.has(id) || buttons.length>=24) return;
      seen.add(id);
      buttons.push(h('button',{class:'hl-row','data-k':'scan-'+id,onclick:()=>choose(id)},glyph('planet'),
        h('span',null,[displayName(title,''),chartName(id)].filter(Boolean).join(' · ') || worldName(id,p),
          h('small',null,text)),glyph('target')));
    };
    if (isWorld(q)) add(q,'Scan world','Read the current owner and fleet');
    ranked??=rankTargets(shortlist,sorting);
    for (const t of ranked) {
      if (buttons.length>=24) break;
      yield;
      const pilot=store.players.get(t.playerId);
      if (pilot?.planetId===t.planetId && (!q || matches(q,t.playerId,pilot.name,t.planetId)))
        add(t.planetId,pilot.name,t.ore+' ore · Shield '+t.shield+' · '+(t.queued?'Occupied':t.defence));
    }
    if (q) for (const pilot of store.players.values()) {
      if (buttons.length>=24) break;
      yield;
      if (matches(q,pilot.id,pilot.name,pilot.planetId)) add(pilot.planetId,pilot.name,'Scout this world');
    }
    results(input,list,buttons,status || 'No match. Try another pilot or world.');
  });
  input.addEventListener('keydown',e=>{if (e.key==='Enter' && isWorld(input.value.trim()) && input.value.trim()!==p.planetId) choose(input.value.trim());});
  aside.append(h('p',null,'Hauls are estimates. Scout a world to check guards and visitors.'),
    input,sort,list);
  const read=new AbortController();
  void targets(read.signal).then(list=>{if (aside.isConnected) {shortlist=list;ranked=undefined;onRefresh(list);status='';void search.show();}},()=>{
    if (aside.isConnected) {status='No scout reports yet. Search for a pilot or world.';void search.show();}
  });
  return ()=>{read.abort();search.close();};
}
