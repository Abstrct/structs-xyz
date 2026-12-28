/** A suggestion goes to the crew. Only the owner can bring the proposed
 * hull into their formation and only as an unbuilt, unassigned preview. */
import { h } from '../core/dom';
import { live } from '../chain/live';
import { AMBIT_NAME, typeOf, type StructType } from '../data/catalogue';
import { formatDraw } from '../game/actions';
import { empire } from '../game/empire';
import { escortTypes, localWard, readEscort } from '../game/helionCrewEscort';
import type { View } from './helionCrewScout';

const button=(key:string|number,label:string,onclick:()=>void,pressed?:boolean)=>
  h('button',{class:'hl-tool','data-k':'crew-escort-'+key,onclick,'aria-pressed':pressed?.toString()},label);
const row=(...items:HTMLElement[])=>h('div',{class:'hc-actions'},items);

export function escortDesk() {
  let reading:Awaited<ReturnType<typeof readEscort>>, picked:StructType|undefined;
  let pending=false, problem='', at=0;
  return ({call,owner,guild,me,author,share,active,paint,send,cover}:View)=>{
    const box=h('div',{class:'hc-rig hc-escort',role:'status'},h('span',{class:'hl-tag'},'Escort design'));
    const line=(s:string)=>box.append(h('p',null,s));
    const idea=call.idea;
    const open=!call.closed && call.until>Date.now();
    if (idea) {
      const name=typeOf(idea.typeId).defaultCosmeticName;
      line((idea.sender===me?'You suggested ':author+' suggests ')+name+' on '+AMBIT_NAME[idea.layer]+'.');
      if (open && me===call.sender) {
        const ward=()=>{
          const p=empire.commander;
          return p && active() && localWard(p,call,idea.layer);
        };
        if (ward()) box.append(row(button('preview','Preview '+name,()=>{
          const rig=ward();
          if (rig) cover(rig.id,idea.typeId,idea.layer);
          else paint();
        })));
        else line('Check the rig and bring your fleet home to preview.');
      }
    } else if (me===call.sender) line('Waiting for a design. You choose who stands guard.');
    if (!open || !share) return box;

    const read=async()=>{
      if (active()) return readEscort(call,owner,guild,()=>live.now()).catch(()=>undefined);
    };
    if (pending) {line('Checking the rig…');return box;}
    const rig=reading && Date.now()-at<60000?reading:undefined;
    if (problem) line(problem);
    else if (reading && !rig) line('Check the rig again for a fresh view.');
    box.append(row(button('read',rig?'Check again':'Inspect rig',async()=>{
      if (pending || !active()) return;
      pending=true;at=Date.now();picked=undefined;paint();
      reading=await read();
      problem=reading?'':'Couldn’t verify this rig. Check again.';
      pending=false;paint();
    })));
    if (!rig) return box;
    line(rig.name+' · '+AMBIT_NAME[rig.layer]+' escorts');
    box.append(row(...escortTypes(rig.layer).map(t=>button(t.id,t.defaultCosmeticName,()=>{picked=t;paint();},picked===t))));
    const design=picked;
    if (design) {
      line((design.unit_defenses_label || design.passive_weaponry_label || design.type)+' · '+
        (design.primary_weapon_label || design.class)+' · '+formatDraw(design.passiveDraw)+' online');
      box.append(row(button('send','Suggest '+design.defaultCosmeticName,()=>void send({typeId:design.id,layer:rig.layer},async()=>{
        const fresh=await read();
        if (fresh?.facts===rig.facts && reading===rig && design===picked && Date.now()-at<60000) return true;
        reading=undefined;
        problem='Rig changed or reading expired. Nothing sent.';
        return false;
      }))));
    }
    return box;
  };
}
