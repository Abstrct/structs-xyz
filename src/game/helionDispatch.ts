/** Project only open requests from the current joined lobby onto the bridge's
 * world chart. A reported world never identifies the sender as its owner. */
import { displayName } from './helionNames';
import { calls, coverage, volunteers } from './helionCrew';
import { channel,type Crew } from '../ui/watch/chat';
import type { VoyageSignal, VoyageNetwork } from './voyageNetwork';

export function dispatches(crew:Crew,guild:string,now:number) {
  const lobby=channel(crew);
  const chart:VoyageSignal[]=[],rigCalls:NonNullable<VoyageNetwork['rigCalls']>=[];
  if (!lobby || lobby.guild!==guild) return {chart,rigCalls};
  const groups=coverage(calls(lobby.room,guild,now),now);
  // The chart prioritizes unanswered calls. A pilot still needs the
  // original thread on the rig when another request takes its marker.
  for (const group of groups) for (const c of group) {
    if (c.sender!==lobby.me || !c.rig || !c.day) continue;
    const helpers=volunteers(c);
    const name=helpers.length===1 && displayName(crew.comms.nameOf?.(helpers[0].sender,lobby.room),'');
    const status=c.idea?'New design':c.scan?(now-c.scan.at<60000?'Scout report':'Earlier scan'):
      name && name.length<=9?name+' offered':helpers.length?helpers.length+(helpers.length===1?' offer':' offers'):
      c.replies.some(r=>r.action!=='Check my report')?'Offer ended':'No offers';
    rigCalls.push({id:c.id,world:c.world,rig:c.rig,day:c.day,until:c.until,status});
  }
  for (const group of groups.slice(0,4)) {
    const c=group[0],help=volunteers(c).length;
    const minutes=Math.ceil((c.until-now)/60000);
    const state=help?help+' volunteered':c.replies.length?'No active volunteer':'No volunteer yet';
    chart.push({id:'help:'+c.id,name:c.sender===lobby.me?'You':displayName(crew.comms.nameOf?.(c.sender,lobby.room),'Guild member').slice(0,40),title:c.need,source:'Guild lobby',at:0,
      planetId:c.world,line:state+' · '+minutes+' min left.'+(group.length>1?' '+group.length+' calls here.':'')+' Check the original request before responding.',
      path:'/crew',label:'Open request',urgent:false,marker:(help?'Offer':c.need==='Scout orbit'?'Scout':c.need==='Power needed'?'Power':'Escort')+' · '+minutes+'m'});
  }
  return {chart,rigCalls};
}
