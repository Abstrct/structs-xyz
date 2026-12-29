/** Shared field controls. Joining a raid should not load the home yard. */
import { h } from '../core/dom';
import { WEAPON_SYSTEMS, hasWeapon, type WeaponSystem } from '../data/catalogue';
import { controls, currentReading } from '../game/bridge';
import type { Arena } from '../game/bridgeFight';
import { cost, operationBlock, type Review } from '../game/bridgeReadiness';
import type { OwnedStruct, PlayerState } from '../game/empire';
import type { FieldPiece, TacticalView } from '../gfx/voyage';
import { icon } from '../ui/icons';
import { pow } from '../pow/pow';
import { wallet } from '../wallet/wallet';
import type { OrderHost } from './helionTargeting';
import { asOwned, defenses } from './planetActions';

export type Item=HTMLElement|false|undefined|null;
export const badge=(name:string,n=19)=>h('span',{class:'hl-glyph',html:icon(name,n)});
export const chargeCost=(n:number)=>!!n && [' · '+n,h('span',{role:'img','aria-label':'charge',html:icon('charge',14)})];
export const key=(k:string,text:string,i:string,fn:()=>void,style='',help='',block='',charge=0)=>h('button',{
  class:'hf-key '+style,type:'button','data-k':k,onclick:fn,title:block||help||text+(charge?' · '+charge+' charge':''),disabled:!!block,
},i?badge(i):null,h('span',null,text,chargeCost(charge),
  help && h('small',null,help)));
export const info=(name:string,hint:string,sub='')=>h('div',{class:'hf-info','aria-live':'polite'},sub && h('small',null,sub),
  h('h2',null,name),hint && h('p',null,hint));
export const bar=(...bits:Item[])=>h('div',{class:'hf-bar'},bits);
export const nameOf=(s:OwnedStruct)=>s.type?.defaultCosmeticName || 'Unknown unit';
export const unit=(s:OwnedStruct,side:FieldPiece['side']='own',state?:FieldPiece['state']):FieldPiece & TacticalView['units'][number]=>({
  side,state,id:s.id,ambit:s.ambit,label:nameOf(s),typeId:s.typeId,health:s.health,built:s.built,online:s.online,hidden:s.hidden,
  value:!s.built?'Building':!s.online?'Off':s.hidden?'Stealth':s.health+'/'+s.type!.maxHealth,
});
export const weapons=(s:OwnedStruct)=>WEAPON_SYSTEMS.filter(w=>hasWeapon(s.type!,w));

/** The same sight picture on both shores. An off-screen escort still
 * matters, so name it on the pin even when no line can reach its hull. */
export function sight(f:Arena,actor:OwnedStruct,w:WeaponSystem,rivals:OwnedStruct[],
  blocked:(s:OwnedStruct,w:WeaponSystem)=>string|null,name:(s:OwnedStruct)=>string,lost:(id:string)=>boolean) {
  const opens=new Map<string,string>();
  const readings=new Map<string,ReturnType<typeof defenses>>();
  function read(s:OwnedStruct) {
    if (!readings.has(s.id)) readings.set(s.id,defenses(f,s,actor,w,lost));
    return readings.get(s.id)!;
  }
  for (const ward of rivals) {
    if (!ward.defenders.length || blocked(ward,w)) continue;
    const {guards,issue}=read(ward);
    if (!issue && guards.length===1) opens.set(guards[0],name(ward));
  }
  const exposure=(s:OwnedStruct)=>opens.has(s.id)?'If '+name(s)+' falls, '+opens.get(s.id)+' loses cover':'';
  const names=(ids:string[])=>ids.map(id=>name(asOwned(f.structs.get(id)!))).join(', ');
  return {
    mark(piece:FieldPiece,s:OwnedStruct) {
      const {guards,counters,cannon,issue}=read(s);
      Object.assign(piece,{guards,counters,cannon});
      piece.forecast=['In range',issue,guards.length && names(guards)+' may intercept',
        counters.length && names(counters)+' may counter',cannon && 'Cannon fire possible',exposure(s)].filter(Boolean).join(' · ');
    },
    line:(s:OwnedStruct)=>[read(s).line,exposure(s)].filter(Boolean).join(' · '),
  };
}

export const sightKey=(pieces:FieldPiece[])=>[
  pieces.some(s=>s.guards?.length) && 'Shields mark cover',
  pieces.some(s=>s.cannon) && 'Cannon fire possible',
  pieces.some(s=>s.counters?.length) && 'Arrows warn of counterfire',
].filter(Boolean).join(' · ');

/** A ship outside our range may still have the range to answer.
 * Keep the pin dim and leave the blocked action intact. */
export function markReplies(pieces:FieldPiece[]) {
  for (const s of pieces) if (s.state==='blocked' && s.value==='Out' &&
      pieces.some(target=>target.state==='locked' && target.counters?.includes(s.id))) s.value='Counter';
}

/** A cancelled completion and a manual shift both belong at their
 * machine. Require the same commander, site and attempt on the tap. */
export function finishHere(host:OrderHost,p:PlayerState,id:string) {
  const ready=()=>{
    const a=host.reading();
    if (!a || !controls(a) || !currentReading(a) || host.lost(id) ||
        a.playerId!==p.playerId || a.account!==p.account || a.address!==p.address ||
        a.planetId!==p.planetId || a.fleetId!==p.fleetId) return;
    return pow.readyAt(a,id);
  };
  const task=ready();
  if (!task) return;
  return key('finish-'+task.id,task.kind==='raid'?'Finish raid':task.kind==='build'?'Finish build':'Finish shift','check',()=>{
    if (document.hidden || ready()!==task) return host.update();
    if (!wallet.unlocked) return host.vault();
    pow.submit(task);
  },'prime');
}

export function check(host:OrderHost,p:PlayerState,review:Review) {
  const {order,label}=review;
  if (p.account<0) return key('field-vault','Choose commander','key',host.vault,'prime','Preview only');
  if (!wallet.unlocked) return key('field-vault','Unlock','key',host.vault,'prime');
  const why=operationBlock(host.reading(),order,review.arena);
  const c=cost(p,order);
  const icon=review.secondary?'':order.kind==='fire'?'target':order.kind==='defend' && p.structs.get(order.id)?.ambit===p.structs.get(order.ward)?.ambit?'shield':'check';
  return key('commit-'+order.kind,label,icon,
    ()=>host.send(review),order.kind==='off' || review.secondary?'':'prime',why,why,c);
}
