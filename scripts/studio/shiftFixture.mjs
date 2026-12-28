/* Four chapters for the same commander. Only the local read model changes.
 * Install after setup(types), installTactics() and installLife(). */
export function installShift(catalogue) {
  const {p,touch,clear}=window.fixture, x=window.__structs;
  if (p.address!=='fixture' || !x.txq.paused || x.pow.settings.enabled) throw Error('Offline commander required.');
  const home=p.planet, ground=[...p.structs.values()].filter(s=>s.locationId===p.planetId);
  const steps=structuredClone(p.steps);
  const rig=p.structs.get('5-15');
  const mine=p.structs.get('5-14');
  Object.assign(rig,{online:false,status:3});
  Object.assign(steps.get(rig.id),{progress:5,nextStep:6,job:null,online:false,activationBlocker:'',submissionBlocker:'inactive'});
  Object.assign(steps.get(mine.id),{progress:1,nextStep:2,job:{...steps.get(mine.id).job,step:2}});
  const original=structuredClone(ground);
  const placements=new Set();
  const read=window.fetch;
  window.fetch=async(r,o={})=>{
    if ((o.method || r.method || 'GET')!=='GET') throw Error('Offline exercise');
    const path=new URL(r.url || r,location.href).pathname;
    if (path==='/structs/planet/'+p.planetId) return Response.json(p.planet);
    for (const [id,production] of p.steps) if (path.endsWith('/production/struct/'+id))
      return Response.json({window:p.day,production});
    return read(r,o);
  };
  window.shiftChapter=(n,ore=2)=>{
    clear();
    p.ore=ore;
    p.planet=home;
    p.planetId=home.Planet.id;
    p.steps=structuredClone(steps);
    p.structsLoad=1300000n;
    p.connectionCapacity=n===0?600000n:1200000n;
    home.gridAttributes.ore=n===2?'0':'5';
    home.planetAttributes.planetaryShield='40';
    for (const id of placements) p.structs.delete(id);
    placements.clear();
    Object.assign(p.structs.get('5-1'),{online:true,destroyed:false});
    for (const s of structuredClone(original)) p.structs.set(s.id,s);
    if (n===3) {
      p.planet=structuredClone(home);
      p.planetId=p.planet.Planet.id='2-240';
      p.planet.Planet.name='Solace';
      p.planet.Planet.land=['','','',''];
      p.planet.planetAttributes.planetaryShield='0';
      p.steps.clear();
      p.structsLoad=125000n;
      for (const s of ground) p.structs.delete(s.id);
    }
    Object.assign(x.store.players.get(p.playerId),{planetId:p.planetId});
    if (n===0) window.sceneLife.arrive();
    else window.sceneLife.clear();
    touch();
  };
  // Only the interactive practice host supplies a catalogue. Model the
  // physical change locally without emitting a receipt or a credited step.
  if (catalogue) window.fixture.stageOrder=job=>{
    if (!x.txq.paused || p.address!=='fixture' || !x.txq.jobs.includes(job)) return;
    const {typeUrl,value:v}=job.msgs[0];
    const u=p.structs.get(v.structId);
    if (u?.locationId===p.planetId && u.built && /\.MsgStruct(Deactivate|Activate)$/.test(typeUrl)) {
      const on=typeUrl.endsWith('.MsgStructActivate');
      if (on===u.online) return;
      u.online=on;
      u.status=on?7:3;
      p.structsLoad+=(on?1n:-1n)*BigInt(u.type.passiveDraw);
      const a=p.planet.planetAttributes;
      a.planetaryShield=String(Number(a.planetaryShield)+(on?1:-1)*Number(u.type.planetaryShieldContribution || 0));
      const step=p.steps.get(u.id);
      if (step) Object.assign(step,{online:on,activationBlocker:on?'active':'',submissionBlocker:step.underRaid?'under_raid':on?'':'inactive',
        job:on?{day:p.day.day,step:step.nextStep,startHeight:String(p.readHeight),work:'1',challenge:'practice'}:null});
    } else if (typeUrl.endsWith('.MsgStructBuildInitiate') && p.planetId==='2-240') {
      const type=catalogue.find(t=>t.id===Number(v.structTypeId));
      const slots=p.planet.Planet[v.operatingAmbit];
      if (type?.category!=='planet' || slots?.[v.slot]!=='') return;
      const id='5-'+(400+placements.size);
      placements.add(id);
      slots[v.slot]=id;
      p.structs.set(id,{id,type,typeId:type.id,locationType:'planet',locationId:p.planetId,
        ambit:v.operatingAmbit,slot:v.slot,health:type.maxHealth,built:false,online:false,status:1,
        materialized:true,blockStartBuild:p.readHeight,defenders:[]});
      p.structsLoad+=BigInt(type.buildDraw);
    } else return;
    x.txq.jobs=x.txq.jobs.filter(j=>j!==job);
    touch();
  };
  window.shiftChapter(0);
}
