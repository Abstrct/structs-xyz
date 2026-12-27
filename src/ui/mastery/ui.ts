import { h } from '../../core/dom';
import { icon } from '../icons';
import { badges, unit, type Station } from '../../game/mastery/catalogue';

export const glyph = (id:string, size=18) => h('i', {html:icon(id,size), 'aria-hidden':'true'});
export const small = (s:string) => h('small', null, s);
export const para = (s:string) => h('p', null, s);
export const row = (...kids: (HTMLElement | null | false)[]) => h('div',{class:'sm-row'},kids);
export const button = (key:string, title:string, ico:string, on:()=>void, css='') =>
  h('button', { type:'button', 'data-m':key, class:css, 'aria-label':title, onclick:on }, ico && glyph(ico), h('span',null,title));
export const metric = (name:string, value:string|number) => h('div', {class:'sm-metric'}, small(name), h('strong',null,value));
export const clock = (sec:number) => Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');
export function medal(s:Station, score:number) {
  const next = badges(s,score);
  return h('div',{class:'sm-medals','aria-label':next+' stars'},
    s.stars.map(goal=>h('i',{class:score>=goal?'earned':'',html:icon('record',24)})),
    small(next===3?'Mastered':unit(s,s.stars[next])+' for '+(next+1)+'★'));
}
