import { lcd } from '../chain/lcd';
import type { PlayerState } from './empire';
import { chartName, chartNames, displayName } from './helionNames';

// Fetch only visible, unnamed destinations. Keep this display cache separate
// from the galaxy index, which also tracks active planets and live ownership.
const pending=new Map<string,Promise<void>>();
const attempted=new Map<string,number>();
export async function labelChart(ids:string[],p:PlayerState,redraw:()=>void) {
  await Promise.all(ids.slice(0,4).map(async id=>{
    if (!/^2-[1-9]\d*$/.test(id) || chartName(id) || id===p.planetId || id===p.target?.Planet.id) return;
    let read=pending.get(id);
    if (!read) {
      const now=Date.now();
      if (now-(attempted.get(id) || 0)<60000) return;
      attempted.set(id,now);
      if (attempted.size>128) attempted.delete(attempted.keys().next().value!);
      read=lcd.planet(id).then(({Planet})=>{
        const name=displayName(Planet?.name,'');
        if (Planet?.id!==id || !name) return;
        chartNames.set(id,name);
        if (chartNames.size>128) chartNames.delete(chartNames.keys().next().value!);
      }).catch(()=>{}).finally(()=>pending.delete(id));
      pending.set(id,read);
    }
    await read;
    if (chartNames.has(id)) redraw();
  }));
}
