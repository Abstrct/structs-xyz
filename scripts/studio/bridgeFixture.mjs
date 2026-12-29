/* Evaluate after landfall.offline() and setup(types). All reads below use
 * the same mutable positions as the bridge. setup captures outgoing orders. */
export function installTactics(secondVisitor=false) {
  const {live, store, empire, txq} = window.__structs;
  const fixture = window.fixture;
  const {p, unit} = fixture;
  if (!txq.paused || p.address !== 'fixture') throw Error('Install the offline commander first');
  const space = () => Array(4).fill('');
  const slots = () => ({space:space(),air:space(),land:space(),water:space(),
    spaceSlots:'4',airSlots:'4',landSlots:'4',waterSlots:'4'});
  const queue = (id='') => ({locationListStart:id,locationListLast:id,locationListCount:id?'1':'0',locationListExtra:'0'});
  const locationList = {locationListForward:'',locationListBackward:''};
  Object.assign(p,{substationId:'4-5',alpha:3000000n,ore:0,raid:null,target:null,structsLoad:125000n});
  Object.assign(p.planet.Planet,slots(),queue());
  p.planet.planetAttributes={planetaryShield:'40'};
  Object.assign(p.fleet,locationList);
  unit(4,{online:true,ambit:'space',slot:0});
  unit(7,{online:false,ambit:'air',slot:0});
  for (const s of p.structs.values()) Object.assign(s,{
    status:s.online ? 7:3,materialized:true,hidden:false,destroyed:false,locked:false,
    protectedStructIndex:0,blockStartBuild:0,ore:0,
  });
  const nova = {id:p.playerId,name:p.name,planetId:p.planetId,fleetId:p.fleetId,guildId:p.guildId,
    substationId:p.substationId,primaryAddress:p.address};
  const vela = {id:'1-510',name:'Vela',planetId:'2-89',fleetId:'9-511',guildId:'0-6',substationId:'4-510'};
  const lyra = {id:'1-509',name:'Lyra',planetId:'2-82',fleetId:'9-506',guildId:'0-6',substationId:'4-509'};
  const pilots = [nova,vela,lyra];
  const foes = new Map();
  function enemy(owner,flag,guard) {
    const ship = {id:owner.fleetId,owner:owner.id,status:'onStation',locationType:'planet',
      locationId:owner.planetId,commandStruct:flag,...slots(),...locationList};
    const core = {owner:owner.id,locationType:'fleet',locationId:ship.id,ambit:'space',slot:0,built:true,online:true};
    foes.set(flag,{...core,id:flag,typeId:1,health:6,defenders:guard?[guard]:[]});
    if (guard) {
      ship.space[0]=guard;
      foes.set(guard,{...core,id:guard,typeId:4,health:3,defenders:[],protectedStructIndex:Number(flag.slice(2))});
    }
    return ship;
  }
  const defending = enemy(vela,'5-89','5-88');
  const visitor = enemy(lyra,'5-90');
  const fleets = [p.fleet,defending,visitor];
  const world = (owner,name) => ({Planet:{...slots(),...queue(),id:owner.planetId,name,owner:owner.id,status:'active'},
    gridAttributes:{ore:'5'},planetAttributes:{planetaryShield:'40',defensiveCannonQuantity:'0'}});
  const target = world(vela,'Rill');
  const planets = [p.planet,target,world(lyra,'Inlet')];
  // A second, independent raider shares the defender's station. Its
  // escort must still be verified when the player returns to Rill.
  const extra={id:'1-514',name:'Iris',planetId:'2-86',fleetId:'9-518',guildId:'0-7',substationId:vela.substationId};
  const second=secondVisitor && enemy(extra,'5-91','5-92');
  if (second) {
    fleets.push(second);
    pilots.push(extra);
    planets.push(world(extra,'Drift'));
  }
  function touch() {
    live.height=++p.readHeight;
    p.readAt=live.lastBlockAt=Date.now();
    live.state='live';
    for (const player of pilots) {
      store.players.set(player.id,player);
      store.homeOf.set(player.planetId,player.id);
    }
    for (const fleet of fleets) store.fleets.set(fleet.id,fleet);
    empire.emit();
  }
  function position(away,visiting) {
    Object.assign(p.fleet,{status:away?'away':'onStation',locationId:away?target.Planet.id:p.planetId});
    Object.assign(visitor,{status:visiting?'away':'onStation',locationId:visiting?p.planetId:lyra.planetId});
    Object.assign(p.planet.Planet,queue(visiting?visitor.id:''));
    Object.assign(target.Planet,queue(away?p.fleetId:''));
    if (second) {
      Object.assign(second,{status:away?'away':'onStation',locationId:away?target.Planet.id:extra.planetId,
        locationListForward:away?p.fleetId:''});
      p.fleet.locationListBackward=away?second.id:'';
      if (away) Object.assign(target.Planet,{locationListLast:second.id,locationListCount:'2'});
    }
    p.target=away?target:null;
    touch();
  }
  function record(s) {
    const status=1+(s.built?2:0)+(s.online?4:0)+(s.hidden?16:0)+(s.destroyed?32:0)+(s.locked?64:0);
    return {
      Struct:{id:s.id,owner:s.owner || p.playerId,type:String(s.typeId),locationType:s.locationType,
        locationId:s.locationId,operatingAmbit:s.ambit,slot:String(s.slot)},
      structAttributes:{status:String(status),health:String(s.health),isMaterialized:true,isBuilt:s.built,
        isOnline:s.online,isHidden:!!s.hidden,isDestroyed:!!s.destroyed,isLocked:!!s.locked,
        protectedStructIndex:String(s.protectedStructIndex || 0),blockStartBuild:String(s.blockStartBuild || 0)},
      structDefenders:s.defenders || [],
    };
  }
  const offlineRead=window.fetch;
  window.fetch=async(request,init={})=>{
    if ((init.method || request.method || 'GET') !== 'GET') throw Error('Unexpected network write');
    (init.signal || request.signal)?.throwIfAborted();
    const url = new URL(request.url || request,location.href);
    const [,kind,id] = /^\/structs\/([a-z_]+)(?:\/(\d+-\d+))?$/.exec(url.pathname) || [];
    const json = value=>Response.json(value);
    const stored=String(p.storedCapacity ?? p.capacity);
    if (url.pathname==='/structs/owner/'+p.playerId+'/reactor-diversity')
      return json({stored:{ownerId:p.playerId},storedCapacity:stored,
        usablePrimaryCapacity:String(p.capacity),infusionInventoryComplete:true});
    if (kind === 'player') {
      if (!id) return json({Player:pilots});
      const Player=pilots.find(x=>x.id===id);
      if (Player) return json({Player,gridAttributes:id===p.playerId ?
        {ore:String(p.ore),lastAction:String(p.lastAction),capacity:stored,load:String(p.load),structsLoad:String(p.structsLoad)} :
        {ore:id===vela.id?'8':'0',lastAction:'800',capacity:'0',load:'0',structsLoad:'175000'}});
    }
    if (kind === 'fleet') {
      if (!id) return json({Fleet:fleets});
      const Fleet=fleets.find(x=>x.id===id);
      if (Fleet) return json({Fleet});
    }
    if (kind === 'planet') {
      if (!id) return json({Planet:planets.map(x=>x.Planet)});
      const result=planets.find(x=>x.Planet.id===id);
      if (result) return json(result);
    }
    if (kind === 'struct') {
      if (!id) return json({Struct:[...p.structs.values(),...foes.values()].map(s=>record(s).Struct)});
      const s=p.structs.get(id) || foes.get(id);
      if (s) return json(record(s));
    }
    if (kind === 'struct_attribute') {
      const structAttributeRecords=[];
      for (const s of [...p.structs.values(),...foes.values()]) {
        const a=record(s).structAttributes;
        for (const [prefix,value] of [[0,a.health],[1,a.status],[5,a.protectedStructIndex]])
          structAttributeRecords.push({attributeId:prefix+'-'+s.id,value});
      }
      return json({structAttributeRecords});
    }
    if (kind==='substation' && id===p.substationId)
      return json({gridAttributes:{connectionCapacity:String(p.connectionCapacity)}});
    if (kind==='substation' && (id===vela.substationId || id===lyra.substationId))
      return json({Substation:{id},gridAttributes:{connectionCapacity:
        (id===vela.substationId ? fixture.guardSupply : fixture.visitorSupply) ?? '175000'}});
    if (kind==='grid') {
      const last=url.searchParams.get('pagination.key')===btoa('11-1-');
      return json({gridRecords:[{attributeId:(last?'11-':'0-')+vela.id,value:last?'800':'8'}]});
    }
    if (kind==='planet_attribute') return json({planetAttributeRecords:[{attributeId:'0-'+vela.planetId,value:'40'}]});
    if (kind==='guild' && !id) return json({Guild:[]});
    if (url.origin===location.origin) return offlineRead(request,init);
    throw Error('Offline fixture has no '+url.pathname);
  };
  Object.assign(fixture,{foes,target,touch,home:(visiting=true)=>position(false,visiting),away:(visiting=false)=>position(true,visiting)});
  fixture.home();
}
