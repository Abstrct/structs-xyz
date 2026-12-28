/** Project only open requests from the current joined lobby onto the bridge's
 * world chart. A reported world never identifies the sender as its owner. */
import { calls } from './helionCrew';
import { channel,type Crew } from '../ui/watch/chat';
import type { VoyageSignal } from './voyageNetwork';

export function dispatches(crew:Crew,guild:string,now:number):VoyageSignal[] {
  const lobby=channel(crew);
  if (!lobby || lobby.guild!==guild) return [];
  const claims=calls(lobby.room.timeline,guild,now)
    .filter(c=>!c.closed && c.until>now)
    .map(c=>({c,help:c.replies.filter(r=>r.action!=='Standing down').length}))
    .sort((a,b)=>Number(!!a.help)-Number(!!b.help) || a.c.until-b.c.until);
  const found=new Set<string>(), rows:VoyageSignal[]=[];
  for (const {c,help} of claims) {
    if (found.has(c.world)) continue;
    found.add(c.world);
    const minutes=Math.ceil((c.until-now)/60000);
    const count=claims.filter(x=>x.c.world===c.world).length;
    const state=help?help+' volunteered':'Unanswered';
    rows.push({id:'help:'+c.id,name:c.sender.slice(0,40),title:c.need,source:'Guild lobby',at:0,
      planetId:c.world,line:state+' · '+minutes+' min left.'+(count>1?' '+count+' calls here.':'')+' Check the original request before responding.',
      path:'/crew',label:'Open request',urgent:false,marker:(help?'Reply':c.need==='Scout orbit'?'Scout':c.need==='Power needed'?'Power':'Escort')+' · '+minutes+'m'});
    if (rows.length===4) break;
  }
  return rows;
}
