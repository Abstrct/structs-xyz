import { store } from '../chain/store';
import { h } from '../core/dom';
import { chartName } from '../game/helionNames';
import { keepFocus } from '../ui/keepFocus';

export const matches=(q:string,id:string,name:string,world:string)=>name?.toLowerCase().includes(q) ||
  id?.includes(q) || world?.includes(q) || chartName(world).toLowerCase().includes(q);

export function results(input:HTMLInputElement,list:HTMLElement,items:HTMLElement[],empty:string) {
  if (!items.length) items.push(h('p',{role:'status'},store.coreLoaded?empty:'Waiting for the public roster…'));
  keepFocus(list,()=>list.replaceChildren(...items),()=>input);
}

/** Both charts can open before the saved roster. A new query replaces
 * the scan, while unrelated traffic queues a single follow-up pass. */
export function pilotSearch(input:HTMLInputElement,scan:(q:string)=>Generator<void>,move?:(id:string)=>void) {
  let version=0, frame=0, busy=false, again=false;
  const schedule=()=>{
    if (busy) again=true;
    else if (!frame) frame=requestAnimationFrame(()=>{frame=0;void show();});
  };
  const show=async()=>{
    const run=++version;
    busy=true;again=false;
    let until=performance.now()+4, count=0;
    for (const _ of scan(input.value.trim().toLowerCase())) {
      if (++count%128 || performance.now()<until) continue;
      await (globalThis.scheduler?.yield?.() ?? new Promise<void>(r=>setTimeout(r,0)));
      if (run!==version) return;
      until=performance.now()+4;
    }
    busy=false;
    if (again) schedule();
  };
  input.oninput=show;
  const off=[store.onCore(show),store.onPlanets(schedule),store.onChange(({kind,id})=>{
    if (kind==='fleet') move?.(id);
    else schedule();
  })];
  if (!version) void show();
  return {show,close:()=>{version++;input.oninput=null;cancelAnimationFrame(frame);for (const stop of off) stop();}};
}
