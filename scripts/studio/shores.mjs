/** Only use the named gameplay stills from one successful local run.
 * Never include whole directories, order forms, logs or setup screens. */
import {readFileSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {makeMoments} from './moments.mjs';

const encounters=[
  ['The second visitor',
    ['intervention/sundown-visitor-replay','Whose ship went down? What would you check before giving an order?',
      'This is a replay. Lyra destroyed Vela’s flagship. Back to live shows who is still over Sundown.'],
    ['intervention/sundown-new-threat','Who is here now? Which ship is hurt?',
      'Lyra still has all six health points. Nova has two. The player can select a target or scan again.']],
  ['The call from home',
    ['relief/morning-warning','Which world are you looking at? Where would your shot land?',
      'Vela has a shot lined up over Sundown. The alert is about Lyra over Morning Star. It does not redirect the weapon.'],
    ['relief/morning-choice','How would you check the danger? What would it cost to send your fleet back?',
      'See home leaves the fleet over Sundown. Stay returns to that fight with no target locked. Recall ends the raid.']],
  ['One load of ore',
    ['fronts/sundown-empty','What happened to Nova? Where would you start putting things right?',
      'Vela took one ore. Nova has an empty hold and a lost flagship. Select the berth to rebuild or follow the theft report to Vela.'],
    ['fronts/morning-return','What did the other pilot gain? Where could it go now?',
      'Vela returned with one ore. Plan refinery previews a site. The stolen ore still needs refining to become Alpha.']],
  ['The missing shift',
    ['night/sundown-history','What changed while you were away? Where would you look for the cause?',
      'Two records name Vela. Spearpoint was destroyed and the last ore was stolen. The player can replay the final hit or start over at the berth.'],
    ['night/sundown-berth','What have you spent so far? What would restore cover?',
      'Opening the berth has cost nothing. Nova still needs to build a flagship. Watching the replay leaves the hold empty.']],
  ['Standing orders',
    ['team/team-pause','What did the pause change? What could still happen?',
      'Only one helper paused. The other pilot still follows standing orders. Work already underway can finish.'],
    ['team/team-complete','Why is there a new ship? Would you expect another one?',
      'Gambit was already under construction. The completed build belongs to the paused pilot. New decisions stay paused.']],
  ['The spare feed',
    ['help-power/call-powered','What has Vela actually done? Whose move is next?',
      'Vela connected a feed. Other connections share that power. Nova still has to start Lasersword.'],
    ['help-power/call-received','What can Nova do with the power? Has any work counted yet?',
      'Nova can start Lasersword here. The crew can check for credit afterwards. A powered rig alone earns no credit.']],
  ['A place in Horizon',
    ['admission/admission-applicant','Would you ask to join? Who else has a stake in that decision?',
      'Nimbus would still have power to spare. A depot on Harbor would fall 75 W short. Officer approval moves the pilot automatically.'],
    ['admission/admission-short','What happened to the yard? What would you try first?',
      'Horizon admitted Nimbus and trade stopped. Stored ships are vulnerable. The officer can check supply at the shared station.']],
  ['The last escort',
    ['handover/reef-exposed','What did Reef give up in this deal? Where would you look next?',
      'Selling Breakaway paid Reef in guild tokens. Spearpoint lost its last guard. Inspect the flagship to find cover.'],
    ['handover/shoal-delivery','What did Shoal receive? Which orders came with it?',
      'Shoal bought a new Breakaway on Land. It draws 75 W and has no assignment. Reef’s guard orders stayed behind.']],
];

const source=process.env.STUDIO_PRIVATE_SHOTS;
if (!source) throw Error('Set STUDIO_PRIVATE_SHOTS to the capture folder from test:devnet:studio.');
const report=JSON.parse(readFileSync('studio/reports/helion-private'+(process.argv.includes('--recheck')?'-recheck':'')+'.json','utf8'));
for (const [, ...frames] of encounters) for (const [frame] of frames) {
  const id=frame.split('/')[0];
  if (!report.checks.some(c=>c.id===id && c.status==='passed')) throw Error('Missing completed playthrough of '+id);
  const f=lstatSync(join(source,frame+'.jpg'));
  if (!f.isFile() || !(f.mtimeMs>=Date.parse(report.started) && f.mtimeMs<Date.parse(report.finished)+1))
    throw Error('Use a fresh capture from the same playthrough for '+frame);
}
makeMoments(source,'studio/reports/both-shores',report.started,encounters);
console.log('Both shores · studio/reports/both-shores/index.html');
