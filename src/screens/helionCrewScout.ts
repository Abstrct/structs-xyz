/** A scout can read privately. Sharing requires a second check after consent.
 * Received counts stay separate from both our own reading and rig credit. */
import { h } from '../core/dom';
import { live } from '../chain/live';
import { scanLine, type Call, type EscortIdea, type OrbitScan } from '../game/helionCrew';
import { readOrbit, type Reading } from '../game/helionCrewScout';

export type View={
  call:Call; owner:string; guild:string; me:string; author:string; share:boolean;
  active:()=>boolean; paint:()=>void;
  cover:(rig:string,typeId:number,layer:EscortIdea['layer'])=>void;
  send:(scan:OrbitScan|EscortIdea,verify:()=>Promise<boolean>)=>Promise<void>;
};
const button=(key:string,label:string,onclick:()=>void)=>
  h('button',{class:'hl-tool','data-k':'crew-'+key,onclick},label);

export function orbitWatch() {
  let reading:Reading|undefined, pending=false, problem='';
  return ({call,owner,guild,me,author,share,active,paint,send}:View)=>{
    const now=Date.now(), {scan}=call;
    const box=h('div',{class:'hc-scout',role:'status'},h('span',{class:'hl-tag'},'Orbit watch'));
    const line=(s:string)=>box.append(h('p',null,s));
    const result=(label:string,s:OrbitScan)=>{
      const [fleets,time]=scanLine(s).split(' · ');
      box.append(h('p',null,label+' · '+fleets,h('small',null,time+(now-s.at>=60000?' · Earlier scan':''))));
    };
    if (scan) result(author+' reported',scan);
    const shared=scan?.sender===me && reading?.at===scan.at && reading.count===scan.count;
    const current=reading && now-reading.at<60000 && reading.at<=now?reading:undefined;
    if (pending) {line('Checking visiting fleets…');return box;}
    if (problem) line(problem);
    else if (current && !shared) result('Your scan',current);
    else if (reading && !shared) line('Your scan expired. Check orbit again.');
    if (call.closed || call.until<=now) return box;
    const read=async()=>{
      if (!active()) return;
      try { return await readOrbit(call,owner,guild,()=>live.now()); }
      catch { return; }
    };
    const tools=h('div',{class:'hc-actions'},button('scan',reading || scan?'Recheck orbit':'Scan orbit',async()=>{
      if (pending || !active()) return;
      pending=true;paint();
      reading=await read();
      problem=reading?'':'Orbit uncertain. Try another scan.';
      pending=false;paint();
    }));
    if (current && share && !(scan?.sender===me && scan.at>=current.at)) {
      tools.append(button('share-scan','Share scan',()=>void send(current,async()=>{
        const fresh=await read();
        if (fresh && reading===current && Date.now()-current.at<60000 &&
            fresh.count===current.count && fresh.head===current.head) return true;
        reading=undefined;
        problem='Scan changed or expired. Nothing sent. Check orbit again.';
        return false;
      })));
    }
    box.append(tools);
    return box;
  };
}
