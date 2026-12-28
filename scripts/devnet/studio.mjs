/** Opt-in playthroughs. Each case owns a fresh private chain and profiles.
 * Console diagnostics stay local. Only fixed scenario descriptions, outcomes
 * and timings go to the studio report, never identities, keys or chat text. */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { parseArgs } from 'node:util';

const scenarios = [
  ['relief','duel','Lyra arrives at Morning Star while Vela has a lock over Sundown. Release aim, stay, recall and defend home through counterfire.','--relief'],
  ['duel','duel','Both pilots see an exchange over Sundown and the visitor returns home.'],
  ['lookout','lookout','Free power for Greybox and restore the colony’s shield and cannon.'],
  ['invitation','invitation','Check the invitation, station and new power share before joining Horizon.'],
  ['remember','remember','Reopen the game after a missed shift and return to the chosen machine.'],
  ['admission','admission','Visit an applicant’s world, recheck approval rights and verify the new station share.'],
  ['team','helperTeam','Watch two helpers under a power cut, pause one and account for work already started.'],
  ['helper','helper','Pause one producer during construction and check the completed job.'],
  ['help-call','helpCall','Ask for help, visit a working rig and distinguish an answer from a completed shift.'],
  ['help-power','helpCall','Connect a spare feed, verify the recipient’s share, then watch the first credit.','--power'],
  ['rental','rental','Check power received and the early settlement on both sides of a rental.'],
  ['depot','depot','Review a changed price, buy a hull from initial stock and put it on guard.'],
  ['rebuild','duel','Lose a flagship, reclaim the empty berth and follow its replacement.','--last-stand'],
  ['night','duel','Close the defender’s browser before the last hit. Follow the recorded loss back to the berth.','--night'],
  ['cargo','duel','Run three shifts, raid the stored ore and compare both holds.','--cargo'],
];
const {values} = parseArgs({options:{only:{type:'string'},list:{type:'boolean'},recheck:{type:'boolean'}}});
const ids = values.only?.split(',') ?? scenarios.map(([id])=>id);
if (new Set(ids).size!==ids.length || ids.some(id=>!scenarios.some(s=>s[0]===id)))
  throw Error('Choose distinct checks from --list.');
const cases = ids.map(id=>scenarios.find(s=>s[0]===id));
if (values.list) {
  for (const [id,,goal] of cases) console.log(id+' · '+goal);
  process.exit(0);
}
if (!isAbsolute(process.env.STRUCTSD || '')) throw Error('Set STRUCTSD to your absolute local v0.24.0 binary path.');

const file=values.recheck?'studio/reports/helion-private-recheck.json':'studio/reports/helion-private.json';
mkdirSync('studio/reports',{recursive:true});
const report={
  started:new Date().toISOString(),
  scope:'Scripted Chrome, private structsd per case, local signup and simulated guild chat. Mining, remembered work and night returns use accelerated days. Depot starts with one hull in stock.',
  checks:cases.map(([id,,goal])=>({id,goal,status:'pending'})),
};
function save() {
  const tmp=file+'.'+process.pid;
  writeFileSync(tmp,JSON.stringify(report,null,2)+'\n');
  renameSync(tmp,file);
}

let stop=false,child;
for (const event of ['SIGINT','SIGTERM']) process.on(event,()=>{
  stop=true;
  child?.kill(event);
});
for (const [index,[id,script,,...args]] of cases.entries()) {
  if (stop) break;
  const check=report.checks[index], start=Date.now();
  check.status='running';
  save();
  console.log('Starting '+id);
  const code=await new Promise(resolve=>{
    const env={...process.env};
    const capture=env.STUDIO_PRIVATE_SHOTS;
    if (capture) {
      const dir=join(capture,id);
      mkdirSync(dir,{recursive:true});
      for (const name of ['STUDIO_DUEL_SHOTS','STUDIO_DEPOT_SHOTS','STUDIO_OPERATOR_SHOTS','LOOKOUT_SHOTS','REMEMBER_SHOTS'])
        env[name]=dir;
    }
    child=spawn(process.execPath,['scripts/devnet/'+script+'.mjs',...args],{stdio:'inherit',env});
    child.once('error',()=>resolve(1));
    child.once('close',resolve);
  });
  child=undefined;
  check.seconds=Math.round((Date.now()-start)/1000);
  check.status=stop?'interrupted':code===0?'passed':'failed';
  console.log(id+' · '+check.status+' · '+check.seconds+' s');
  save();
}
report.finished=new Date().toISOString();
save();
if (stop || report.checks.some(c=>c.status!=='passed')) process.exitCode=1;
