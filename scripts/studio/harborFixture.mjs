/* Install after installLife() in a private browser. The bridge receives
 * EventAttack through the production Tendermint decoder. A separate LCD
 * refresh lets us exercise the window between a receipt and new hull HP. */
export function installBattle() {
  const {live,store,txq,empire}=window.__structs;
  const {p,foes,touch,unit}=window.fixture;
  if (!txq.paused || p.address!=='fixture') throw Error('Install the offline commander first');
  // Keep the fixture authoritative when a receipt would request an LCD read.
  empire.read=async()=>{};
  const flagship=p.structs.get('5-1'), escort=p.structs.get('5-4'), rig=p.structs.get('5-14');
  flagship.defenders=[escort.id];
  escort.protectedStructIndex=1;
  p.planet.planetAttributes.defensiveCannonQuantity='1';
  const visitor=foes.get('5-90'), fleet=store.fleets.get(visitor.locationId);
  const fighter={...visitor,id:'5-91',typeId:3,health:2,slot:0};
  const ship={...visitor,id:'5-92',typeId:2,health:3,slot:1};
  for (const hull of [fighter,ship]) {
    fleet.space[hull.slot]=hull.id;
    foes.set(hull.id,hull);
  }
  const hull=id=>p.structs.get(id) || foes.get(id);
  const identity=(prefix,s)=>({
    [prefix+'Id']:s.id,[prefix+'TypeId']:String(s.typeId),
    [prefix+'Type']:s.type?.type || ({1:'Command Ship',2:'Battleship',3:'Starfighter',4:'Frigate',
      5:'Pursuit Fighter',6:'Stealth Bomber',7:'High Altitude Interceptor',
      8:'Mobile Artillery',10:'SAM Launcher',11:'Cruiser',13:'Submersible'})[s.typeId],
    [prefix+'LocationType']:s.locationType,[prefix+'LocationId']:s.locationId,
    [prefix+'OperatingAmbit']:s.ambit,[prefix+'Slot']:String(s.slot),
  });
  const hp=(prefix,s,loss)=>({
    [prefix+'HealthBefore']:String(s.health),
    [prefix+'HealthAfter']:String(Math.max(0,s.health-loss)),
    [prefix+'HealthMax']:String(s.type?.maxHealth || (s.typeId===1?6:3)),
  });
  // Only the combined arms cases need these hulls. The ordinary fleet exercise
  // depends on its original free slots and command roster.
  const units={
    armor:[8,10,9], strait:[8,11,12], coast:[11,14], launch:[10,1], channel:[13,11],
    barrage:[8,14,9], shore:[11,14,9], bunker:[8,18], breach:[2,18], factory:[11,15], collapse:[8,14],
    plasma:[2,1], pursuit:[5,7], bomb:[6,14], intercept:[7,1],
  };
  function opponents([attacker,target,blocker]) {
    function add(i,slot) {
      if (!p.structs.has('5-'+i)) unit(i,{online:true,materialized:true,status:7,ambit:i<11?'land':'water',slot});
      return p.structs.get('5-'+i);
    }
    const to=add(target,0), guard=blocker && add(blocker,1);
    for (const id of to.defenders) hull(id).protectedStructIndex=0;
    to.defenders=[];
    if (guard) {
      const old=hull('5-'+guard.protectedStructIndex);
      if (old) old.defenders=old.defenders.filter(id=>id!==guard.id);
      to.defenders=[guard.id];
      guard.protectedStructIndex=target;
    }
    if (attacker===2) return {from:ship,to,guard};
    const id='5-'+(100+attacker);
    const from=foes.get(id) || {...visitor,id,typeId:attacker,health:3,
      ambit:attacker<8?'air':attacker<11?'land':'water',slot:attacker<8?attacker-5:0};
    fleet[from.ambit][from.slot]=from.id;
    foes.set(from.id,from);
    return {from,to,guard};
  }
  function exchange(name) {
    const counter=name==='counter',reply=name==='channel';
    const planet=name==='planet', miss=name==='miss', burst=name==='burst', finish=name==='finish';
    const {from,to,guard}=units[name]?opponents(units[name]):{
      from:name==='return'?escort:name==='kill'||finish||miss?flagship:planet?ship:burst?fighter:visitor,
      to:name==='return'||finish?visitor:name==='kill'?fighter:planet?rig:miss?ship:burst?escort:flagship,
      guard:name==='block'||counter?escort:undefined,
    };
    const blocked=!!guard, cannon=to.typeId>=14, guided=name==='plasma' || !burst && from.typeId!==8 && from.typeId!==2;
    const reduction=guard?.type.attackReduction || 0;
    const damage=planet || miss ? 0 : burst ? 3 : 2-reduction;
    const shot={
      ...identity('targetStruct',to),targetPlayerId:to.owner || p.playerId,
      ...hp('target',to,blocked?0:damage),targetDestroyed:!blocked && damage>=to.health,
      evaded:miss,evadedByPlanetaryDefenses:planet,blocked,
      damage:String(damage),damageDealt:String(burst?1:damage+reduction),damageReduction:String(reduction),
      targetCountered:reply,targetCounteredDamage:reply?'1':'0',targetCounterDestroyedAttacker:false,
      ...(reply && {targetCounterWeaponControl:'guided',targetCounterActiveWeaponry:'guidedWeaponry'}),
      postDestructionDamageToAttacker:false,postDestructionDamage:'0',armourPiercing:planet,
      ...(blocked && {...identity('blockedByStruct',guard),...hp('blocker',guard,damage),
        blockerDestroyed:damage>=guard.health}),
      eventAttackDefenderCounterDetail:counter?[{...identity('counterByStruct',escort),
        counterByStructWeaponControl:'guided',counterByStructWeaponSystem:'primaryWeapon',
        counterByStructActiveWeaponry:'guidedWeaponry',counterDamage:'1',counterDestroyedAttacker:false}]:[],
    };
    if (name==='away') {
      // The same visitor attacks Vela at another planet, away from the viewer.
      Object.assign(shot,identity('targetStruct',foes.get('5-89')),{targetPlayerId:'1-510'});
    }
    // Attack Run reports three projectiles but rolls up damage only on
    // the final row. Signal jamming belongs to Cataclysm against guided fire.
    const pellet={...shot,targetHealthAfter:'0',targetDestroyed:false,damage:'0',eventAttackDefenderCounterDetail:null};
    return {...identity('attackerStruct',from),attackerPlayerId:from.owner || p.playerId,
      ...hp('attacker',from,Number(counter||reply||cannon)),eventAttackShotDetail:burst?[pellet,pellet,shot]:[shot],
      weaponSystem:burst || name==='plasma'?'secondaryWeapon':'primaryWeapon',weaponControl:guided?'guided':'unguided',
      activeWeaponry:burst?'attackRun':guided?'guidedWeaponry':'unguidedWeaponry',
      recoilDamageToAttacker:false,recoilDamage:'0',recoilDamageDestroyedAttacker:false,
      planetaryDefenseCannonDamageToAttacker:cannon,planetaryDefenseCannonDamage:cannon?'1':'0',
      planetaryDefenseCannonDamageDestroyedAttacker:false};
  }

  let last, packet;
  function fire(name,count=1,height) {
    if (name!=='repeat') {
      if (!units[name] && !['block','counter','return','hit','miss','planet','kill','multi','away','failed','burst','finish'].includes(name))
        throw Error('Unknown harbor exchange '+name);
      touch();
      last=name==='multi'?[exchange('miss'),exchange('hit')]:Array.from({length:count},()=>exchange(name));
      const hash=p.readHeight.toString(16).toUpperCase().padStart(64,'A');
      const events=last.map(attack=>({type:'structs.structs.EventAttack',
        attributes:[{key:'eventAttackDetail',value:JSON.stringify(attack)}]}));
      const result={code:name==='failed'?4:0,events};
      packet=JSON.stringify({result:{events:{'tx.hash':[hash]},data:{type:'tendermint/event/Tx',
        value:{TxResult:{height:String(height ?? p.readHeight),result}}}}});
      if (result.code || name==='away') last=[];
    }
    live.handle(packet);
  }
  function settle() {
    for (const attack of last || []) {
      hull(attack.attackerStructId).health=Number(attack.attackerHealthAfter);
      for (const s of attack.eventAttackShotDetail.slice(-1)) {
        const target=hull(s.blocked ? s.blockedByStructId : s.targetStructId);
        target.health=Number(s.blocked ? s.blockerHealthAfter : s.targetHealthAfter);
        if (!target.health) {
          target.destroyed=true;
          target.online=false;
          if (target.locationId===fleet.id && target.id!==fleet.commandStruct) fleet[target.ambit][target.slot]='';
        }
      }
    }
    last=[];
    touch();
  }
  function replaceFlag() {
    fleet.commandStruct='5-93';
    foes.set('5-93',{...visitor,id:'5-93',health:6,destroyed:false,online:true});
    touch();
  }
  // A second colony read releases a destroyed escort's berth. Keep this
  // separate so the fixture can show both the loss and the real vacancy.
  function releaseEscort() {
    if (!escort.destroyed || p.fleet.space[0]!==escort.id) throw Error('No lost escort in this slot');
    p.fleet.space[0]='';
    flagship.defenders=flagship.defenders.filter(id=>id!==escort.id);
    escort.protectedStructIndex=0;
    touch();
  }
  window.battleTrial={arrive:()=>window.sceneLife.arrive(),clear:()=>window.sceneLife.clear(),fire,settle,replaceFlag,releaseEscort};
  touch();
}
