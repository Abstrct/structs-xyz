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
  ['A quiet harbor',
    ['withdrawal/sundown-silence','What can you tell from the harbor? Where would you look for the missing part?',
      'The first fleet has changed. The game could not find the battle reports. Check again reads the same night without issuing an order.'],
    ['withdrawal/sundown-withdrawal','Who left? What did it cost Nova?',
      'Vela withdrew. The hold and flagship are unchanged. No shot was recorded, so there is nothing to replay.']],
  ['Back to Lasersword',
    ['return-shift/sundown-withdrawal','What has changed for the extractor? Whose move is next?',
      'Vela is gone. Lasersword has no credit yet. Returning to the rig lets Nova inspect it and decide whether to mine.'],
    ['return-shift/sundown-credit','What did the work earn? When can Nova do more?',
      'Nova chose Mine and earned the first of three credits. The ore stays underground. The next shift opens at reset.']],
  ['An engine in the dark',
    ['blockade/sundown-choice','What can Nova start right now? What will it cost to wait for Vela to leave?',
      'Nova can defend first or spend charge and power to start Lasersword now. If Vela stays until reset, the shift cannot earn credit.'],
    ['blockade/morning-blockade','Which part of Nova’s work can Vela see? What happens if Vela recalls?',
      'Vela sees the rig running. The blockade still prevents credit. Recall opens the way for work to count before reset.']],
  ['An empty socket',
    ['cancel-finish/sundown-ready','What is Lasersword waiting for? How many shifts have counted?',
      'Nova cancelled the last order. The hollow diamond and two lamps mean the work is ready. Finish shift can earn the first credit before reset.'],
    ['cancel-finish/sundown-counted','What changed on the machine? What is in the hold?',
      'One socket is lit. The shift counted once. Nova needs two more daily credits for the first ore.']],
  ['A shot from behind',
    ['live-intervention/inlet-second-in-line','Whose flagship is Lyra aiming at? Who else is here?',
      'Lyra is targeting Vela, a fellow visitor. Nova still has a defending fleet over Sundown.'],
    ['live-intervention/sundown-live-rivals','Who took the shot? Who can Nova fire at now?',
      'Lyra destroyed Vela’s flagship and is now in front. Nova must select a new target. The shot tells us nothing about Lyra’s intentions toward Nova.']],
  ['The open breach',
    ['manual-fronts/sundown-open','Where is the ore now? What would bring it home?',
      'Sundown still has the ore. Vela can finish the raid from orbit. Recalling the fleet would give up the opening.'],
    ['manual-fronts/morning-return','How did the raid turn out? What could that load become?',
      'Vela brought back one ore. Refining still takes work. Previewing the refinery spends nothing.']],
  ['Standing orders',
    ['team/team-pause','What did the pause change? What could still happen?',
      'Only one helper paused. The other pilot still follows standing orders. Work already underway can finish.'],
    ['team/team-complete','Why is there a new ship? Would you expect another one?',
      'Gambit was already under construction and came online at completion. New decisions stay paused.']],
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
