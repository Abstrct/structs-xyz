/** Search and the full manual are optional on every screen. Avoid opening
 * either over a new scene if the player has already navigated elsewhere. */
import { toast } from '../core/dom';

type Navigate=(path:string)=>void;
let request=0;
function load(open:Promise<()=>void>) {
  const id=++request, route=location.href;
  void open.then(show=>{
    if (id===request && route===location.href) show();
  }).catch(()=>{
    if (id===request && route===location.href) toast('Unable to open this tool. Try again.','warn');
  });
}
export function togglePalette(go:Navigate) {
  load(import('./palette').then(module=>()=>module.togglePalette(go)));
}
export function toggleManual(go:Navigate) {
  load(import('./manual').then(module=>()=>module.toggleManual(go)));
}
