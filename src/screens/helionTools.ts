/** Shared controls for the bridge drawers. Prefix action keys by panel so focus can follow an update. */
import {h} from '../core/dom';

export const note=(text:string)=>h('p',null,text);
export const tag=(text:string)=>h('span',{class:'hl-tag'},text);
export const row=(...items:HTMLElement[])=>h('div',{class:'hc-actions'},items);
export const buttons=(prefix:string)=>(key:string|number,label:string,onclick:()=>void,pressed?:boolean)=>
  h('button',{class:'hl-tool','data-k':prefix+key,onclick,'aria-pressed':pressed?.toString()},label);
export const button=buttons('crew-');
