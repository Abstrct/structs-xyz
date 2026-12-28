/* Evaluate after landfall.setup(types) and bridgeFixture.installTactics().
 * These controls only change the local LCD readings of the test commander. */
export function installLife() {
  const f=window.fixture,{p,unit,day}=f;
  if (!window.__structs.txq.paused || p.address!=='fixture') throw Error('Install the offline commander first');
  p.ore=2;
  p.structsLoad=1800000n;
  for (const [id,slot,progress] of [[14,0,2],[15,1,3]]) {
    unit(id,{ambit:'land',slot,online:true,materialized:true,status:7});
    day(id,progress,{attempt:'2',online:true,solvedToday:false,hasOre:true,underRaid:false,
      activationBlocker:'active',submissionBlocker:'',firstLegalHeight:'992',
      job:{day:'820',step:progress+1,startHeight:'991',work:'1',challenge:'fixture-'+id}});
  }
  p.day.day='820';
  unit(19,{ambit:'land',slot:2,online:true,materialized:true,status:7});
  function visit(visiting) {
    for (const step of p.steps.values()) Object.assign(step,{
      underRaid:visiting,submissionBlocker:visiting?'under_raid':'',
    });
    f.home(visiting);
  }
  window.sceneLife={
    arrive:()=>visit(true),
    clear:()=>visit(false),
    power(on) {
      p.online=on;
      p.connectionCapacity=on?7000000n:0n;
      f.touch();
    },
  };
  visit(false);
  window.__structs.navigate(p.account<0?'/live/'+p.playerId:'/live');
}
