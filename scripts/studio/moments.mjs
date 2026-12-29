/** Make a portable, offline observer sheet using only the named fixture
 * frames from one six-role run. The pictures never enter the game bundle. */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const rounds = [
  ['New commander',
    ['390-preview', 'How would you save Spearpoint? Would a real ship be at risk?',
      'Moving to Space keeps Longshot in range. Change layer lets the pilot test a safer move. This is practice.'],
    ['390-saved', 'Why did the ship survive? What could put it in danger again?',
      'Spearpoint moved to Water, outside Longshot’s reach. Adding Leviathan makes Water dangerous.']],
  ['Returning pilot',
    ['rig-visitor-390', 'What interrupted the shift? What would you check first?',
      'Lyra is in orbit. Lasersword is still on step two. Inspect the visitor, fight or check the stopped machine.'],
    ['rig-new-390', 'What can you finish now? What still needs an order?',
      'The visitor has left. Greybox has five of six steps. The pilot can start refining or check the refinery first.']],
  ['Guild leader',
    ['coverage-320', 'Who needs you? What would you tell the crew?',
      'Vela has two unfilled requests at Rill. One asks for power, the other for a scouting report.'],
    ['result-320', 'Which part of the work can you verify? What is still uncertain?',
      'A volunteer replied. A separate reading confirms today’s credit at Greybox. It cannot prove who provided the power.']],
  ['Replicant builder',
    ['hold-320', 'What did pausing Kestrel change? What could still happen?',
      'The helper is paused. Previously queued work remains. Send 1 g to Nova previews a possible transfer.'],
    ['results-320', 'Whose instructions changed? Who can still act?',
      'Juno’s pause was removed. Shared orders remain off. Mira changed during review and needs another look.']],
  ['Energy trader',
    ['rent-390', 'Would you take this offer for Greybox? What if one more pilot joins?',
      'Billing starts on rental. Connect the feed to get 225 W each, with 25 W to spare. A fifth pilot leaves Greybox 20 W short.'],
    ['end-rental-390', 'Who would feel this decision? What would you check before leaving?',
      'Four connections lose 225 W each. The owner falls 100 W short. Check the exit fee and changing refund before ending service.']],
  ['Shipbuilder',
    ['field-borrow-390', 'Would you put Skylight on this job? Who pays for that choice?',
      'Skylight can answer fire from Space but cannot take a Land hit for Lasersword. Moving it costs Spearpoint its last interceptor.'],
    ['field-spare-390', 'Has the new arrival changed your choice? What can still be hit?',
      'Gambit keeps one interceptor on Spearpoint. Lasersword still needs a guard on Land to block the hit.']],
];

export function makeMoments(source, output, started, encounters) {
  const data = (encounters || rounds).map(([role, ...frames]) => ({
    role, frames: frames.map(([file, prompt, note]) => ({
      prompt, note, src: 'data:image/jpeg;base64,' + readFileSync(join(source, file+'.jpg')).toString('base64'),
    })),
  }));
  const page = readFileSync(new URL('moments.html', import.meta.url), 'utf8');
  mkdirSync(output, {recursive:true});
  const payload=JSON.stringify({ started, data, shores:!!encounters }).replaceAll('<','\\u003c');
  writeFileSync(join(output, 'index.html'), page.replace('/*FRAMES*/null', () => payload));
}
