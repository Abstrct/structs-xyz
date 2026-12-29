/** Shared field controls. Joining a raid should not load the home yard. */
import { h } from '../core/dom';
import { WEAPON_SYSTEMS, hasWeapon } from '../data/catalogue';
import { cost, operationBlock, type Review } from '../game/bridgeReadiness';
import type { OwnedStruct, PlayerState } from '../game/empire';
import type { FieldPiece, TacticalView } from '../gfx/voyage';
import { icon } from '../ui/icons';
import { wallet } from '../wallet/wallet';
import type { OrderHost } from './helionTargeting';
import '../styles/helionField.css';

export type Item=HTMLElement|false|undefined|null;
export const badge=(name:string,n=19)=>h('span',{class:'hl-glyph',html:icon(name,n)});
export const key=(k:string,text:string,i:string,fn:()=>void,style='',help='',block='')=>h('button',{
  class:'hf-key '+style,type:'button','data-k':k,onclick:fn,title:block||help||text,disabled:!!block,
},i?badge(i):null,h('span',null,text,help && h('small',null,help)));
export const info=(name:string,hint:string,sub='')=>h('div',{class:'hf-info','aria-live':'polite'},sub && h('small',null,sub),
  h('h2',null,name),hint && h('p',null,hint));
export const bar=(...bits:Item[])=>h('div',{class:'hf-bar'},bits);
export const nameOf=(s:OwnedStruct)=>s.type?.defaultCosmeticName || 'Unknown unit';
export const unit=(s:OwnedStruct,side:FieldPiece['side']='own',state?:FieldPiece['state']):FieldPiece & TacticalView['units'][number]=>({
  side,state,id:s.id,ambit:s.ambit,label:nameOf(s),typeId:s.typeId,health:s.health,built:s.built,online:s.online,hidden:s.hidden,
  value:!s.built?'Building':!s.online?'Off':s.hidden?'Stealth':s.health+'/'+s.type!.maxHealth,
});
export const weapons=(s:OwnedStruct)=>WEAPON_SYSTEMS.filter(w=>hasWeapon(s.type!,w));

export function check(host:OrderHost,p:PlayerState,review:Review) {
  const {order,label}=review;
  if (p.account<0) return key('field-vault','Choose commander','key',host.vault,'prime','Preview only');
  if (!wallet.unlocked) return key('field-vault','Unlock','key',host.vault,'prime');
  const why=operationBlock(host.reading(),order,review.arena);
  const c=cost(p,order);
  return key('commit-'+order.kind,label+(c?' · ⚡ '+c:''),order.kind==='fire'?'target':order.kind==='defend'?'shield':'check',
    ()=>host.send(review),order.kind==='off'?'':'prime',why,why);
}
