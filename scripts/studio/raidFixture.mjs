/* Evaluate after offline(), setup(types), installTactics() and installLife().
 * The receipts pass through the live decoder. The next LCD snapshot is a
 * separate step so a test can observe both sides of an arrival or impact. */
export function installRaid(catalogue) {
  const {live,store,txq,empire}=window.__structs;
  const f=window.fixture, {p,foes,target,unit,touch}=f;
  if (!txq.paused || p.address!=='fixture' || !window.sceneLife || !foes?.has('5-89'))
    throw Error('Install the offline commander and life fixtures first');
  // A real receipt schedules a fresh commander read. Publish it explicitly
  // here, without letting a timer overwrite the synthetic commander.
  empire.read=async()=>{};
  const {Planet:rill,planetAttributes:attrs}=target;
  const rival=foes.get('5-89'), guard=foes.get('5-88'), defending=store.fleets.get(rival.locationId);
  const flag=p.structs.get('5-1'), frigate=p.structs.get('5-4');
  unit(2,{online:true,materialized:true,status:7,ambit:'space',slot:1});
  const ship=p.structs.get('5-2');
  function site(typeId,ambit,slot) {
    const id='5-'+(80+typeId);
    const s={id,typeId,ambit,slot,locationType:'planet',locationId:rill.id,owner:rill.owner,
      health:6,built:true,online:true,defenders:[]};
    rill[ambit][slot]=id;
    foes.set(id,s);
    return s;
  }
  const rig=site(14,'land',0);
  site(15,'water',0);
  site(16,'space',0);
  site(17,'space',1);
  site(19,'land',1);
  // Base 25, orbital shield 25, jammer 12, cannon 13.
  Object.assign(attrs,{planetaryShield:'75',defensiveCannonQuantity:'1',
    lowOrbitBallisticsInterceptorNetworkQuantity:'1',oreMiningActiveQuantity:'1',oreRefiningActiveQuantity:'1',
    blockStartOreMine:'986',blockStartOreRefine:'992',blockRaiderArrived:'0',blockStartRaid:'0'});
  const read=window.fetch;
  let seized=0, cargo=0;
  window.fetch=async(request,init={})=>{
    if ((init.method || request.method || 'GET')!=='GET') throw Error('Unexpected network write');
    (init.signal || request.signal)?.throwIfAborted();
    const {pathname,searchParams}=new URL(request.url || request,location.href);
    if (pathname==='/structs/planet_attribute')
      return Response.json({planetAttributeRecords:[{attributeId:'0-'+rill.id,value:attrs.planetaryShield}]});
    if (pathname==='/structs/work/raid/'+p.fleetId && p.raid) return Response.json(p.raid);
    if (pathname==='/structs/work/raid/9-506' && p.planet.Planet.locationListStart==='9-506' && p.planet.planetAttributes.blockStartRaid) {
      const home=p.planet.planetAttributes;
      return Response.json({category:'raid',objectId:'9-506',planetId:p.planetId,height:String(p.readHeight),
        startHeight:home.blockStartRaid,status:'waiting',firstLegalHeight:String(p.readHeight+22),displayedShield:home.planetaryShield});
    }
    if (pathname==='/structs/production/struct/'+rig.id) {
      const trial=window.raidTrial;
      trial.inspections++;
      const active=trial.working;
      if (trial.delayRig) await new Promise(resolve=>{trial.finishRig=resolve;});
      return Response.json({window:{day:'1',deadline:String(Math.floor(live.now()/1000)+60)},production:{
        playerId:rill.owner,planetId:rill.id,structId:rig.id,kind:1,job:{day:'1',step:1,startHeight:'986',work:'1',challenge:'practice'},attempt:'1',hasOre:active,
        underRaid:true,online:true,progress:0,nextStep:1,activationBlocker:'active',submissionBlocker:'under_raid'}});
    }
    const result=await read(request,init);
    if (seized && pathname==='/structs/player/'+rill.owner) {
      const owner=await result.json();
      owner.gridAttributes.ore='0';
      return Response.json(owner);
    }
    if (seized && pathname==='/structs/grid' && searchParams.get('pagination.key')===btoa('0-1-'))
      return Response.json({gridRecords:[]});
    return result;
  };

  function receipt(verb,rows,match) {
    touch();
    const height=p.readHeight,hash=height.toString(16).toUpperCase().padStart(64,'D');
    const action='/structs.structs.Msg'+verb;
    const events=[{type:'message',attributes:[{key:'action',value:action}]},
      ...rows.map(([type,key,data])=>({type:'structs.structs.'+type,attributes:[{key,value:JSON.stringify(data)}]}))];
    const packet=JSON.stringify({result:{events:{'tx.hash':[hash]},data:{type:'tendermint/event/Tx',
      value:{TxResult:{height:String(height),result:{code:0,events}}}}}});
    live.handle(packet);
    // Only acknowledge the corresponding captured job. An opponent's shot
    // must never complete our outstanding attack or move.
    const job=f.orders.find(j=>j.status==='waiting' && j.msgs[0].typeUrl===action && match?.(j.msgs[0].value,j));
    if (job) Object.assign(job,{status:'success',height,hash,updatedAt:Date.now(),
      events:rows.map(([type,,data])=>({type,data:structuredClone(data)}))});
    return packet;
  }

  let transit, pending, packet, firstHomeOrder=Infinity;
  const fleetEvent=(locationId,commandStruct=p.fleet.commandStruct)=>['EventFleet','fleet',
    {...p.fleet,commandStruct,locationId,status:locationId===rill.id?'away':'onStation'}];
  const raidEvent=status=>['EventRaid','eventRaidDetail',{fleetId:p.fleetId,planetId:rill.id,status}];
  function move(away) {
    if (transit!=null || pending || (p.fleet.status==='away')===away) throw Error('Invalid fleet movement');
    const locationId=away?rill.id:p.planetId;
    transit=away;
    receipt('FleetMove',[fleetEvent(locationId),raidEvent(away?'initiated':'attackerRetreated')],
      v=>v.fleetId===p.fleetId && v.destinationLocationId===locationId);
  }
  function win() {
    if (pending || transit!=null || p.target!==target || seized) throw Error('No current raid');
    // A later proof can be submitted by a helper. The outcome identifies
    // the fleet, and only the separate theft event reports the actual loot.
    p.readHeight=Math.max(p.readHeight,Number(p.raid.firstLegalHeight)-1);
    transit=false;
    receipt('PlanetRaidComplete',[raidEvent('raidSuccessful'),['EventOreTheft','eventOreTheftDetail',
      {thiefPlayerId:p.playerId,victimPlayerId:rill.owner,amount:'8'}],fleetEvent(p.planetId)]);
    cargo=8;
  }
  function dock(away) {
    if (pending) throw Error('Publish the combat snapshot first');
    if (transit==null) move(away);
    if (transit!==away) throw Error('Unexpected destination');
    transit=undefined;
    firstHomeOrder=away?Infinity:f.orders.length;
    attrs.blockRaiderArrived=away?String(p.readHeight):'0';
    attrs.blockStartRaid='0';
    p.raid=away?{category:'raid',objectId:p.fleetId,planetId:rill.id,displayedShield:attrs.planetaryShield,
      status:'closed',challenge:'',height:String(p.readHeight+1),startHeight:'0',firstLegalHeight:'0',workRange:'62',
      requiredBits:256,work:'0',limit:'0'}:null;
    if (away) f.away();
    else {
      p.ore+=cargo;
      seized+=cargo;
      cargo=0;
      f.home(false);
    }
  }

  const model=s=>s.type || catalogue?.[s.typeId-1] || p.structs.get('5-'+s.typeId).type;
  const identity=(prefix,s)=>({
    [prefix+'Id']:s.id,[prefix+'TypeId']:String(s.typeId),[prefix+'Type']:model(s).type,
    [prefix+'LocationType']:s.locationType,[prefix+'LocationId']:s.locationId,
    [prefix+'OperatingAmbit']:s.ambit,[prefix+'Slot']:String(s.slot),
  });
  const hp=(prefix,s,damage)=>({
    [prefix+'HealthBefore']:String(s.health),[prefix+'HealthAfter']:String(Math.max(0,s.health-damage)),
    [prefix+'HealthMax']:String(model(s).maxHealth),
  });
  function fire(name) {
    if (name==='repeat' && packet) return live.handle(packet);
    if (transit!=null || pending || p.target!==target) throw Error('Wait for the current snapshot');
    exchange(name);
  }
  // Only rehearse the reviewed shot at the head of Helion's visitor queue.
  // Reject stale raid orders and copies, even if the two pilots fly the same hull.
  const intruder=foes.get('5-90'), visitor=store.fleets.get('9-506');
  function defend(value) {
    const job=f.orders.find((j,i)=>i>=firstHomeOrder && j.status==='waiting' && j.playerId===p.playerId && j.account===p.account &&
      j.msgs.length===1 && j.msgs[0].typeUrl==='/structs.structs.MsgStructAttack' && j.msgs[0].value===value);
    const home=p.planet.Planet, fleet=p.fleet, pilot=store.players.get('1-509');
    if (!job || !txq.paused || p.address!=='fixture' || empire.commander!==p || !p.online ||
        transit!=null || pending || p.raid || p.target || home.id!==p.planetId ||
        home.owner!==p.playerId || fleet.owner!==p.playerId || fleet.id!==p.fleetId ||
        fleet.status!=='onStation' || fleet.locationId!==home.id || !visitor || !intruder ||
        home.locationListStart!==visitor.id || visitor.locationId!==home.id || visitor.status!=='away' ||
        visitor.locationListForward || store.fleets.get(visitor.id)!==visitor || pilot?.id!=='1-509' ||
        pilot.fleetId!==visitor.id || pilot.id!==visitor.owner ||
        pilot.guildId===p.guildId || visitor.commandStruct!==intruder.id || intruder.owner!==pilot.id ||
        foes.get(intruder.id)!==intruder || intruder.typeId!==1 || intruder.defenders.length)
      throw Error('Wait for Lyra in orbit over Helion.');
    const {operatingStructId:id,targetStructId:targets,weaponSystem:weapon}=value;
    const from=p.structs.get(id), order=job.review?.order;
    const ready=(s,location)=>s?.locationType==='fleet' && s.locationId===location &&
      s.ambit==='space' && s.built && s.online && !s.destroyed && s.health>0 && s.health<=model(s).maxHealth;
    if (!Array.isArray(targets) || targets.length!==1 || targets[0]!==intruder.id ||
        (order && (order.kind!=='fire' || order.id!==id || order.weapon!==weapon ||
          order.targets?.length!==1 || order.targets[0]!==intruder.id)) ||
        !ready(intruder,visitor.id) || !ready(from,fleet.id) || ![flag,ship,frigate].includes(from) ||
        from.id!==id || (from.owner && from.owner!==p.playerId) || from.typeId!==from.type.id ||
        (from===flag ? fleet.commandStruct : fleet.space[from.slot])!==id ||
        weapon!==(from===ship?'secondaryWeapon':'primaryWeapon'))
      throw Error('Choose a ready ship and a weapon that reaches Lyra in Space.');
    const gun=model(from);
    // Space (16) or local (32) reaches the other ship in this same layer.
    if (!(gun[weapon+'Ambits'] & (16|32)) || gun[weapon+'Shots']!==1 || gun[weapon+'Targets']!==1 ||
        gun[weapon+'RecoilDamage'] || empire.charge(p)<gun[weapon+'Charge'])
      throw Error('That weapon is unavailable in this rehearsal.');
    exchange(value,job);
  }
  function exchange(name,homeJob) {
    const attacks={
      counter:[frigate,rival,guard],block:[frigate,rival,guard],hit:[frigate,rival],finish:[flag,rival],
      planet:[ship,rig],incoming:[rival,flag],loss:[rival,frigate],
    };
    // The practice preview supplies the reviewed MsgStructAttack, while
    // deterministic studio tests request a particular exchange by name.
    const selected=catalogue && typeof name==='object' && name;
    const [from,to,blocker]=selected ?
      [p.structs.get(selected.operatingStructId),foes.get(selected.targetStructId[0]),
        selected.targetStructId[0]===rival.id && guard.online?guard:undefined] : attacks[name] || [];
    if (!from || !to || (to===intruder && !homeJob)) throw Error('Unknown raid exchange '+name);
    const victim=blocker || to;
    if (!from.online || !to.online || !victim.online || (blocker && !to.defenders.includes(blocker.id)))
      throw Error('Unavailable combatant in '+name);
    const gun=model(from), weapon=selected?selected.weaponSystem:'primaryWeapon',damage=gun[weapon+'Damage'];
    const counter=selected?!!blocker && from.health>1:name==='counter';
    const cannon=selected?to.locationId===rill.id && foes.get('5-99').online:to===rig;
    // A surviving Spearpoint answers once after impact. A killing hit
    // silences it before that return shot, even against a wounded attacker.
    const answer=homeJob && to.health>damage && gun.attackCounterable && gun[weapon+'Counterable']
      ? model(to).counterAttackSameAmbit : 0;
    const reply=answer || Number(counter || cannon);
    if (counter && reply>=from.health) throw Error('This guard would destroy the attacker before impact');
    const shot={
      ...identity('targetStruct',to),targetPlayerId:to.owner || p.playerId,
      ...hp('target',to,blocker?0:damage),targetDestroyed:!blocker && damage>=to.health,
      evaded:false,evadedByPlanetaryDefenses:false,blocked:!!blocker,armourPiercing:!!gun[weapon+'ArmourPiercing'],
      damageDealt:String(damage),damageReduction:'0',damage:String(damage),
      ...(blocker && {...identity('blockedByStruct',blocker),...hp('blocker',blocker,damage),
        blockerDestroyed:damage>=blocker.health}),
      eventAttackDefenderCounterDetail:counter?[{...identity('counterByStruct',guard),
        counterByStructWeaponControl:'guided',counterByStructWeaponSystem:'primaryWeapon',
        counterByStructActiveWeaponry:'guidedWeaponry',counterDamage:'1',counterDestroyedAttacker:false}]:[],
      targetCountered:!!answer,targetCounteredDamage:String(answer),targetCounterDestroyedAttacker:!!answer && answer>=from.health,
      ...(answer && {targetCounterPassiveWeaponry:model(to).passiveWeaponry,targetCounterWeaponSystem:'primaryWeapon',
        targetCounterWeaponControl:model(to).primaryWeaponControl,targetCounterActiveWeaponry:model(to).primaryWeapon}),
      postDestructionDamageToAttacker:false,postDestructionDamage:'0',
    };
    const attack={
      ...identity('attackerStruct',from),attackerPlayerId:from.owner || p.playerId,...hp('attacker',from,reply),
      weaponSystem:weapon,weaponControl:gun[weapon+'Control'],activeWeaponry:gun[weapon],
      eventAttackShotDetail:[shot],recoilDamageToAttacker:false,recoilDamage:'0',recoilDamageDestroyedAttacker:false,
      planetaryDefenseCannonDamageToAttacker:cannon,planetaryDefenseCannonDamage:cannon?'1':'0',
      planetaryDefenseCannonDamageDestroyedAttacker:cannon && reply>=from.health,
    };
    pending=[[from,attack.attackerHealthAfter],[victim,blocker?shot.blockerHealthAfter:shot.targetHealthAfter]];
    const events=[['EventAttack','eventAttackDetail',attack]];
    if (shot.targetDestroyed && to===rival) events.push(raidEvent('shieldsVulnerable'));
    if (shot.targetDestroyed && to===flag || attack.planetaryDefenseCannonDamageDestroyedAttacker && from===flag) {
      events.push(raidEvent('attackerDefeated'),fleetEvent(p.planetId,''));
      transit=false;
    }
    if (homeJob) receipt('StructAttack',events,(v,j)=>j===homeJob && v===name);
    else packet=receipt('StructAttack',events,
      v=>v.operatingStructId===from.id && v.targetStructId?.[0]===to.id && v.weaponSystem===attack.weaponSystem);
  }
  function settle(home=false) {
    if (!pending || (pending[1][0]===intruder)!==home) throw Error('No attack awaiting a snapshot');
    for (const [s,after] of pending) {
      s.health=Number(after);
      if (s.health) continue;
      Object.assign(s,{online:false,destroyed:true,status:35,protectedStructIndex:0});
      const here=s.locationId===p.fleetId?p.fleet:s.locationId===rill.id?rill:s===intruder?visitor:defending;
      if (here.commandStruct===s.id) here.commandStruct='';
      else here[s.ambit][s.slot]='';
      if (s===guard) rival.defenders=[];
      if (s===rig) attrs.oreMiningActiveQuantity='0';
      if (catalogue && s.locationId===rill.id) {
        if (s.typeId===15) attrs.oreRefiningActiveQuantity='0';
        if (s.typeId===17) attrs.lowOrbitBallisticsInterceptorNetworkQuantity='0';
        if (s.typeId===19) attrs.defensiveCannonQuantity='0';
        const shield=Number(attrs.planetaryShield)-(model(s).planetaryShieldContribution || 0);
        attrs.planetaryShield=p.raid.displayedShield=String(shield);
        p.raid.workRange=String(25+Math.floor((shield-25)*.75));
      }
      if (s===rival) {
        guard.protectedStructIndex=0;
        rival.defenders=[];
        attrs.blockStartRaid=String(p.readHeight);
        // At 75 shield the first legal block is 40 blocks from shield drop.
        const delay=Math.ceil(Number(p.raid.workRange)**(225/252));
        Object.assign(p.raid,{status:'waiting',startHeight:attrs.blockStartRaid,firstLegalHeight:String(p.readHeight+delay)});
      }
    }
    pending=undefined;
    if (home) {
      if (intruder.health) touch();
      else window.sceneLife.clear();
      return intruder.health;
    }
    p.raid.height=String(p.readHeight+1);
    touch();
  }
  window.raidTrial={inspections:0,sail:()=>move(true),arrive:()=>dock(true),fire,settle:()=>settle(),win,recall:()=>move(false),home:()=>dock(false)};
  if (catalogue) Object.assign(window.raidTrial,{defend,settleDefense:()=>settle(true)});
  touch();
}
