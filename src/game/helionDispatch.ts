/** Project only open requests from the current joined lobby onto the bridge's
 * world chart. A reported world never identifies the sender as its owner. */
import { displayName } from './helionNames';
import { calls, coverage, volunteers } from './helionCrew';
import { channel,type Crew } from '../ui/watch/chat';
import type { VoyageSignal } from './voyageNetwork';

export function dispatches(crew:Crew,guild:string,now:number):VoyageSignal[] {
  const lobby=channel(crew);
  if (!lobby || lobby.guild!==guild) return [];
  const groups=coverage(calls(lobby.room.timeline,guild,now),now);
  const rows:VoyageSignal[]=[];
  for (const group of groups.slice(0,4)) {
    const c=group[0],help=volunteers(c).length;
    const minutes=Math.ceil((c.until-now)/60000);
    const state=help?help+' volunteered':'No volunteer yet';
    rows.push({id:'help:'+c.id,name:c.sender===lobby.me?'You':displayName(crew.comms.nameOf?.(c.sender,lobby.room),'Guild member').slice(0,40),title:c.need,source:'Guild lobby',at:0,
      shift:c.sender===lobby.me && c.need==='Power needed' && c.rig && c.day?{rig:c.rig,day:c.day,until:c.until}:undefined,
      planetId:c.world,line:state+' · '+minutes+' min left.'+(group.length>1?' '+group.length+' calls here.':'')+' Check the original request before responding.',
      path:'/crew',label:'Open request',urgent:false,marker:(help?'Offer':c.need==='Scout orbit'?'Scout':c.need==='Power needed'?'Power':'Escort')+' · '+minutes+'m'});
  }
  return rows;
}
