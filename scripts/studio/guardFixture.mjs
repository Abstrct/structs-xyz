/** One bomber over Greybox. Only the shift host installs this exercise.
 * A flight is always the same successful primary hit, with or without
 * the player's chosen interceptor. Never stage a credit or a real order. */
export function installGuardTrial(catalogue,schedule=setTimeout) {
  const x=window.__structs,f=window.fixture,{p,touch,foes}=f;
  const offline=()=>x.txq.paused && p.address==='fixture' && !x.pow.settings.enabled;
  if (!offline()) throw Error('Practice commander required');
  const start=structuredClone(p.fleet), originals=structuredClone([...p.structs.values()].filter(s=>s.locationId===p.fleetId));
  const visitor=foes.get('5-90'), fleet=x.store.fleets.get(visitor.locationId);
  const bomber=catalogue.find(t=>t.id===6);
  const model=id=>p.structs.get(id);
  const air={...visitor,id:'5-406',type:bomber,typeId:bomber.id,ambit:'air',slot:0};
  // A local attack schedules a read. This scene publishes its own snapshot.
  x.empire.read=async()=>{};
  let round=0, active=false, flying=false, finished=false;
  function reset(scene) {
    round++;
    flying=finished=false;
    if (active) {
      for (const [id,s] of p.structs) if (s.locationId===p.fleetId) p.structs.delete(id);
      for (const s of structuredClone(originals)) p.structs.set(s.id,s);
      Object.assign(p.fleet,structuredClone(start));
      fleet.air[0]='';
      foes.delete(air.id);
    }
    active=scene===6;
    if (!active) return;
    // One Land berth and a Space escort. The latter can answer a
    // bomber without ever blocking its path to the ground.
    p.structs.delete('5-7');
    Object.assign(p.fleet,{land:[''],air:[],water:[],space:['5-4']});
    // Hold Lookout offline so every reply is due to an assigned ship.
    Object.assign(model('5-19'),{online:false,status:3});
    Object.assign(model('5-15'),{online:true,status:7});
    const step=p.steps.get('5-15');
    Object.assign(step,{online:true,activationBlocker:'active',submissionBlocker:'',
      job:{day:p.day.day,step:step.nextStep,startHeight:String(p.readHeight),work:'1',challenge:'practice'}});
    p.structsLoad=1200000n;
    // The training station can supply the whole load during launch.
    // A preview has no primary stake or diversity report.
    p.connectionCapacity=1500000n;
    p.planet.planetAttributes.planetaryShield='27';
    air.health=bomber.maxHealth;
    foes.set(air.id,air);
    fleet.air[0]=air.id;
    touch();
  }
  function stage({typeUrl,value:v}) {
    if (!active || flying || !offline()) return false;
    if (typeUrl.endsWith('.MsgStructBuildInitiate')) {
      const type=catalogue.find(t=>t.id===Number(v.structTypeId));
      if (!type?.canDefend || type.category!=='fleet' || v.operatingAmbit!=='land' || p.fleet.land[v.slot]!=='') return false;
      const id='5-'+(420+Number(v.slot)), here=round;
      const s={type,typeId:type.id,id,locationId:p.fleetId,locationType:'fleet',ambit:'land',slot:Number(v.slot),
        materialized:true,built:false,online:false,status:1,blockStartBuild:p.readHeight,health:type.maxHealth,
        defenders:[],protectedStructIndex:0};
      p.fleet.land[s.slot]=id;
      p.structs.set(id,s);
      p.structsLoad+=BigInt(type.buildDraw);
      schedule(()=>{
        if (!offline() || here!==round || model(id)!==s) return;
        Object.assign(s,{built:true,status:3});
        p.structsLoad-=BigInt(type.buildDraw);
        touch();
      },2200);
      return true;
    }
    const ship=model(v.structId || v.defenderStructId);
    if (typeUrl.endsWith('.MsgStructBuildCancel') && ship && !ship.built && ship.locationId===p.fleetId) {
      p.fleet[ship.ambit][ship.slot]='';
      p.structsLoad-=BigInt(ship.type.buildDraw);
      p.structs.delete(ship.id);
      return true;
    }
    if (!ship?.built || ship.locationId!==p.fleetId) return false;
    if (/\.MsgStruct(Activate|Deactivate)$/.test(typeUrl)) {
      const on=typeUrl.endsWith('.MsgStructActivate');
      if (ship.online!==on) p.structsLoad+=(on?1n:-1n)*BigInt(ship.type.passiveDraw);
      Object.assign(ship,{online:on,status:on?7:3});
      return true;
    }
    if (!/\.MsgStructDefense(Set|Clear)$/.test(typeUrl)) return false;
    const previous=model('5-'+ship.protectedStructIndex);
    if (previous) previous.defenders=previous.defenders.filter(id=>id!==ship.id);
    const to=model(v.protectedStructId);
    if (to) to.defenders.push(ship.id);
    ship.protectedStructIndex=to?Number(to.id.slice(2)):0;
    return true;
  }
  const identity=(k,s)=>({
    [k+'Id']:s.id,[k+'TypeId']:String(s.typeId),[k+'Type']:s.type.type,[k+'LocationType']:s.locationType,
    [k+'LocationId']:s.locationId,[k+'OperatingAmbit']:s.ambit,[k+'Slot']:String(s.slot)
  });
  const hp=(k,s,n)=>({[k+'HealthBefore']:String(s.health),[k+'HealthAfter']:String(s.health-n),
    [k+'HealthMax']:String(s.type.maxHealth)});
  async function flyby() {
    if (!active || !offline() || flying || finished || x.txq.jobs.length) return;
    const here=round, live=()=>here===round && active && offline();
    const v=x.screens().live, rig=model('5-15');
    v.choose('now');
    flying=true;
    window.sceneLife.arrive();
    const wait=ms=>new Promise(r=>schedule(r,ms));
    await wait(1800);
    if (!live()) return;
    const posted=rig.defenders.map(model).filter(s=>s?.online && s.protectedStructIndex===15);
    const guard=posted.find(s=>s.ambit===rig.ambit);
    const victim=guard || rig, armour=victim.type.attackReduction || 0;
    const damage=bomber.primaryWeaponDamage-armour;
    // All ships in this exercise use their primary weapon for Air.
    // Skylight and Longshot can cover the approach together.
    const counters=posted.filter(s=>s.type.counterAttack && (s.type.primaryWeaponAmbits & 8));
    const reply=counters.reduce((n,s)=>n+s.type.counterAttack,0);
    const shot={...identity('targetStruct',rig),targetPlayerId:p.playerId,...hp('target',rig,guard?0:damage),
      targetDestroyed:false,evaded:false,evadedByPlanetaryDefenses:false,blocked:!!guard,
      damage:String(damage),damageDealt:String(bomber.primaryWeaponDamage),damageReduction:String(armour),
      targetCountered:false,targetCounteredDamage:'0',targetCounterDestroyedAttacker:false,
      postDestructionDamageToAttacker:false,postDestructionDamage:'0',armourPiercing:false,
      ...(guard && {...identity('blockedByStruct',guard),...hp('blocker',guard,damage),blockerDestroyed:false}),
      eventAttackDefenderCounterDetail:counters.map(s=>({...identity('counterByStruct',s),
        counterByStructWeaponSystem:'primaryWeapon',counterByStructWeaponControl:s.type.primaryWeaponControl,
        counterByStructActiveWeaponry:s.type.primaryWeapon,counterDamage:String(s.type.counterAttack),counterDestroyedAttacker:false}))};
    const attack={...identity('attackerStruct',air),attackerPlayerId:air.owner,...hp('attacker',air,reply),
      weaponSystem:'primaryWeapon',weaponControl:bomber.primaryWeaponControl,activeWeaponry:bomber.primaryWeapon,
      eventAttackShotDetail:[shot],recoilDamageToAttacker:false,recoilDamage:'0',recoilDamageDestroyedAttacker:false,
      planetaryDefenseCannonDamageToAttacker:false,planetaryDefenseCannonDamage:'0',planetaryDefenseCannonDamageDestroyedAttacker:false};
    touch();
    const events=[{type:'structs.structs.EventAttack',attributes:[{key:'eventAttackDetail',value:JSON.stringify(attack)}]}];
    x.live.handle(JSON.stringify({result:{events:{'tx.hash':[p.readHeight.toString(16).toUpperCase().padStart(64,'D')]},
      data:{type:'tendermint/event/Tx',value:{TxResult:{height:String(p.readHeight),result:{code:0,events}}}}}}));
    await wait(1900);
    if (!live()) return;
    air.health-=reply;
    victim.health-=damage;
    touch();
    for (let i=0;i<100 && live() && v.world?.battle?.active;i++) await wait(100);
    if (!live()) return;
    window.sceneLife.clear();
    flying=false;
    finished=true;
    // Take a snapshot while the outcome still belongs to this exercise.
    // Inspecting the rig or changing its guard cannot rewrite this pass.
    const name=s=>s.type.defaultCosmeticName;
    const hull=s=>({name:name(s),health:s.health,max:s.type.maxHealth});
    return {hit:hull(victim),damage,reply:counters.map(name),bomber:hull(air)};
  }
  f.guardTrial={reset,stage,flyby,get active(){return active;}};
}
