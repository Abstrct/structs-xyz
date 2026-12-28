/** A muted game must leave the output device asleep on the first gesture.
 * No real browser, Web Audio graph or headphones are involved in this check. */
import assert from 'node:assert/strict';

const gestures=new EventTarget();
let attempts=0;
const opened=new Error('Audio device requested');
Object.assign(gestures,{AudioContext:class {constructor(){attempts++;throw opened;}}});
Object.assign(globalThis,{window:gestures,localStorage:{getItem:()=> '1',setItem:()=>{}}});
const {audio}=await import('../src/core/audio');
assert.equal(audio.muted,true);
for(const event of ['pointerdown','keydown','pointerdown']) gestures.dispatchEvent(new Event(event));
assert.equal(attempts,0);
assert.throws(()=>audio.setMuted(false),err=>err===opened);
assert.equal(attempts,1,'intentional unmute attempts to unlock the device');
console.log('Muted startup leaves audio idle until the pilot unmutes.');
