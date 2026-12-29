/** A test-only homeserver and LCD. A message cannot change the production
 * projection. Only the driver advances the independent colony reading. */
import {createServer} from 'node:http';
import {once} from 'node:events';

export const room='!lobby:crew.invalid';
export const pilots=[
  {id:'1-340',name:'Nova',planetId:'2-80',fleetId:'9-123',guildId:'0-53',primaryAddress:'fixture-nova',substationId:'4-5'},
  {id:'1-510',name:'Vela',planetId:'2-89',fleetId:'9-511',guildId:'0-53',primaryAddress:'fixture-vela',substationId:'4-5'},
];
const guild={id:'0-53',name:'Horizon',owner:pilots[1].id,endpoint:'https://crew.invalid/guild.json'};
const member=p=>'@'+p.id+':crew.invalid';
const roomState=(alias,name,members)=>[
  {type:'m.room.canonical_alias',state_key:'',content:{alias}},
  {type:'m.room.name',state_key:'',content:{name}},
  {type:'m.room.power_levels',state_key:'',content:{events_default:0}},
  ...members.map(p=>({type:'m.room.member',sender:member(p),state_key:member(p),content:{membership:'join',displayname:p.name}})),
];
const open=()=>Array(4).fill('');
const slots=()=>({air:open(),land:open(),space:open(),water:open(),airSlots:'4',landSlots:'4',spaceSlots:'4',waterSlots:'4'});
function readings(day,phase) {
  const [nova,vela]=pilots,raid=phase==='blockade',done=phase==='credited',running=phase==='working';
  const fleet=(p,commandStruct)=>({...slots(),id:p.fleetId,owner:p.id,status:'onStation',locationType:'planet',locationId:p.planetId,commandStruct});
  const fleets=[fleet(nova,'5-1'),fleet(vela,'5-89')];
  const planets=pilots.map((p,i)=>({...slots(),id:p.planetId,name:i?'Rill':'Helion',owner:p.id,status:'active',
    locationListStart:!i && raid?'9-506':'',locationListCount:!i && raid?'1':'0'}));
  const units=[];
  const unit=(p,id,type,locationType,locationId,slot,online=true)=>{
    const Struct={id,type:String(type),locationType,locationId,operatingAmbit:locationType==='planet'?'land':'space',owner:p.id,slot:String(slot)};
    units.push({Struct,structAttributes:{status:online?'7':'3',health:'6',isBuilt:true,isOnline:online,isMaterialized:true},structDefenders:[]});
  };
  for (const [i,p] of pilots.entries()) unit(p,fleets[i].commandStruct,1,'fleet',p.fleetId,0);
  planets[0].land[1]='5-15';
  planets[0].land[2]='5-19';
  unit(nova,'5-15',15,'planet',nova.planetId,1,running);
  unit(nova,'5-19',19,'planet',nova.planetId,2);
  const height=raid?'1001':running?'1003':'1004';
  const window={...day,height};
  const production={structId:'5-15',playerId:nova.id,planetId:nova.planetId,kind:2,required:6,
    progress:done?0:5,nextStep:done?0:6,hasSolved:true,solvedDay:done?day.day:String(Number(day.day)-1),solvedToday:done,
    underRaid:raid,hasOre:true,online:running,attempt:raid?'5':'6',firstLegalHeight:running?'1003':'0',
    activationBlocker:done?'solved_today':running?'active':'',submissionBlocker:running?'':'inactive',
    job:running?{day:day.day,step:6,startHeight:'1002',work:'1',challenge:'fixture'}:null};
  const data={
    '/guild.json':{guild:{id:guild.id,name:guild.name,tag:'HZ',services:{matrix:'https://crew.invalid'}}},
    '/structs/guild':{Guild:[guild]},'/structs/player':{Player:pilots},'/structs/fleet':{Fleet:fleets},
    '/structs/struct':{Struct:units.map(u=>u.Struct)},'/structs/planet':{Planet:planets},
    '/structs/production/window':{window},'/structs/production/struct/5-15':{window,production},
    '/structs/production/player/1-340':{window,refine:production},
    '/structs/substation/4-5':{gridAttributes:{connectionCapacity:raid?'600000':'1200000'}},
  };
  for(const [i,p] of pilots.entries()) {
    data['/structs/player/'+p.id]={Player:p,playerInventory:{rocks:{amount:done&&!i?'4000000':'3000000'}},
      gridAttributes:{ore:i?'0':done?'1':'2',capacity:'1000000',load:'0',structsLoad:i?'125000':running?'1800000':'1300000',lastAction:'980'}};
    data['/structs/owner/'+p.id+'/reactor-diversity']={stored:{ownerId:p.id},storedCapacity:'1000000',
      infusionInventoryComplete:true,usablePrimaryCapacity:'1000000'};
    data['/structs/fleet/'+p.fleetId]={Fleet:fleets[i]};
    data['/structs/planet/'+p.planetId]={Planet:planets[i],gridAttributes:{ore:'5'},planetAttributes:{planetaryShield:'40'}};
  }
  for(const unit of units) data['/structs/struct/'+unit.Struct.id]=unit;
  return data;
}

/** Only two fake identities, one joined room, no proxy and no other writes. */
export async function startRelay(origin,{power=false}={}) {
  const now=Date.now()/1000;
  // Select a chain window with room to complete the test, even near midnight.
  const seconds=86400-now%86400>600?86400:86399;
  const day=Math.floor(now/seconds);
  const window={chainId:'fixture',version:1,day:String(day),deadline:String((day+1)*seconds),
    rules:{windowSeconds:seconds,mineSteps:3,refineSteps:6,work:'1'},work:'1'};
  let lcd=readings(window,'blockade');
  const chat=await startRoom(origin,pilots,guild.name,'#horizon:crew.invalid',
    path=>{
      if (power && path.endsWith('/blocks/latest')) return {block:{header:{height:'1001',time:new Date().toISOString()}}};
      return Object.hasOwn(lcd,path)?lcd[path]:undefined;
    });
  if (power) {
    const [nova,vela]=pilots;
    const f={id:'6-8',type:'dynamic',controller:vela.id,sourceObjectId:vela.id,destinationId:''};
    Object.assign(lcd,{
      '/structs/substation/4-5':{Substation:{id:nova.substationId,name:'Sundown',owner:nova.id},gridAttributes:{
        capacity:'2000000',connectionCount:'2',connectionCapacity:'600000',connectionCapacityMaximum:'0',load:'600000'}},
      '/structs/address/fixture-vela':{address:vela.primaryAddress,playerId:vela.id,permissions:'2048'},
      '/structs/allocation':{Allocation:[f]},'/structs/allocation/6-8':{Allocation:f,gridAttributes:{power:'1000000'}},
      '/cosmos/tx/v1beta1/txs':{tx_responses:[]},
    });
  }
  return {...chat,day:window.day,
    stock:available=>{
      const hulls=available?['8','9']:['9'];
      lcd['/structs/fleet-depot']={depots:[{
        depot:{id:'12-53',substationId:'4-5',listings:hulls.map(typeId=>({typeId,stock:'1',maximum:'2',bid:'0',ask:'40000'}))},
        guildId:guild.id,denom:'uguild.'+guild.id,height:'1001',supply:'1000000',draw:'150000',vaultAddress:'structs1fixture',
        fills:hulls.map(typeId=>({typeId,bidQuantity:'0',askQuantity:'1'}))
      }]};
    },
    // Advance the public readings independently of both paused wallets.
    // The first extra pilot has left. Vela's idle supply was connected.
    connectCrewFeed:()=>{
      const f=lcd['/structs/allocation/6-8'].Allocation;
      f.destinationId='4-5';
      Object.assign(lcd['/structs/substation/4-5'].gridAttributes,
        {capacity:'3000000',connectionCount:'2',connectionCapacity:'1050000'});
      const message={'@type':'/structs.structs.MsgSubstationAllocationConnect',creator:pilots[1].primaryAddress,
        allocationId:f.id,destinationId:f.destinationId};
      lcd['/cosmos/tx/v1beta1/txs'].tx_responses.push({code:0,height:'1001',txhash:'D'.repeat(64),
        timestamp:new Date().toISOString(),tx:{body:{messages:[message]}}});
    },
    joinStation:()=>{
      const grid=lcd['/structs/substation/4-5'].gridAttributes;
      Object.assign(grid,{connectionCount:'3',connectionCapacity:grid.capacity==='3000000'?'700000':'400000'});
    },
    divert:()=>{lcd['/structs/allocation/6-8'].Allocation.destinationId='4-7';},
    blockade:held=>{
      const planet=lcd['/structs/planet/2-80'].Planet;
      planet.locationListStart=held?'9-506':'';
      planet.locationListCount=held?'1':'0';
      lcd['/structs/production/struct/5-15'].production.underRaid=held;
    },
    // Intentionally leave the machine and its production report unchanged.
    // Only a fresh read of Nova's planet can detect the missing refinery.
    greyboxPad:occupied=>{
      const land=lcd['/structs/planet/2-80'].Planet.land;
      if (land[1] !== (occupied?'':'5-15')) throw Error('Unexpected Greybox pad');
      land[1]=occupied?'5-15':'';
    },
    advance:phase=>{lcd=readings(window,phase);},
    mismatch:()=>{
      const slot=lcd['/structs/production/player/1-340'];
      slot.refine={...slot.refine,structId:'5-115'};
    }};
}

/** Chat only. Both newly registered pilots must explicitly join. The node
 * remains the sole source of player, planet, rig and production data. */
export function startDevnetChat(origin,members) {
  if (new URL(origin).hostname!=='127.0.0.1' || members.length!==2 || members[0].id===members[1].id ||
      !members.every(p=>/^1-[1-9]\d*$/.test(p.id) && p.guildId==='0-1' && p.name))
    throw Error('Expected two fresh local pilots in the signup guild');
  return startRoom(origin,members,'Devnet Guild','#devnet-guild:crew.invalid');
}

async function startRoom(origin,members,name,alias,fixtureRead) {
  const state=roomState(alias,name,members);
  const log=[],requests=[],failures=[],waiting=new Set(),joined=new Set(),joins=[];
  if (fixtureRead) joined.add(member(members[1]));
  let delay=false,resume;
  const api='/_matrix/client/v3';
  const server=createServer(async(req,res)=>{
    const send=(status,value)=>{
      res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});
      res.end(JSON.stringify(value));
    };
    try {
      if(req.headers.origin!==origin) return send(403,{});
      res.setHeader('access-control-allow-origin',origin);
      res.setHeader('access-control-allow-headers','authorization,content-type');
      res.setHeader('access-control-allow-methods','GET, PUT, POST, OPTIONS');
      if(req.method==='OPTIONS') return send(204,{});
      const {pathname:path,searchParams:q}=new URL(req.url,'http://127.0.0.1');
      const data=req.method==='GET' && fixtureRead?.(path);
      if(data) {
        requests.push(path);
        return send(200,data);
      }
      const pilot=members.find(p=>req.headers.authorization==='Bearer local-'+p.id);
      if(!pilot) throw Error('Unexpected session on '+path);
      const sender=member(pilot);
      if(req.method==='POST' && path===api+'/join/'+encodeURIComponent(alias) &&
          q.get('server_name')==='crew.invalid' && !joined.has(sender)) {
        joins.push(sender);
        joined.add(sender);
        send(200,{room_id:room});
        for(const wake of waiting) wake();
        return;
      }
      if(req.method==='GET' && path===api+'/sync') {
        const initial=!q.has('since'),since=Number(q.get('since') || 0);
        if(!Number.isSafeInteger(since) || since<0 || since>log.length) throw Error('Invalid sync cursor');
        if(!initial && since===log.length) await new Promise(resolve=>{
          const wake=()=>{clearTimeout(timer);waiting.delete(wake);resolve();};
          const timer=setTimeout(wake,3000);
          waiting.add(wake);
          res.once('close',wake);
        });
        if(res.destroyed) return;
        if(!joined.has(sender)) return send(200,{next_batch:'0',rooms:{join:{}}});
        const events=log.slice(since).map(({txn,...event})=>event.sender===sender?{...event,unsigned:{transaction_id:txn}}:event);
        return send(200,{next_batch:String(log.length),rooms:{join:{[room]:{
          state:{events:state.filter(e=>!e.sender || joined.has(e.sender))},timeline:{events,limited:false}}}}});
      }
      const prefix=api+'/rooms/'+encodeURIComponent(room)+'/send/m.room.message/';
      if(req.method!=='PUT' || !joined.has(sender) || !path.startsWith(prefix) || !path.slice(prefix.length)) throw Error('Unexpected chat operation');
      const txn=path.slice(prefix.length);
      const repeat=log.find(e=>e.sender===sender && e.txn===txn);
      if(repeat) return send(200,{event_id:repeat.event_id});
      let raw='';
      for await (const chunk of req) {raw+=chunk;if(raw.length>8192) throw Error('Oversized call');}
      const content=JSON.parse(raw);
      if(content.msgtype!=='m.text' || !content.body.includes('Guild Watch · ')) throw Error('Unexpected message');
      if (delay) {
        delay=false;
        await new Promise(resolve=>{resume=resolve;});
        resume=undefined;
        if (res.destroyed) return;
      }
      const event_id='$relay'+(log.length+1);
      log.push({txn,sender,event_id,type:'m.room.message',origin_server_ts:Date.now(),content});
      send(200,{event_id});
      for(const wake of waiting) wake();
    } catch(e) {failures.push(e.message);send(400,{});}
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return {base:'http://127.0.0.1:'+server.address().port,log,joins,requests,failures,
    delayNext:()=>{delay=true;},pending:()=>!!resume,release:()=>resume?.(),
    close:async()=>{resume?.();for(const wake of waiting) wake();server.close();server.closeAllConnections();await once(server,'close');}};
}

// The app resumes a fresh per-profile session through its own lifecycle. The
// directory and LCD hosts resolve only inside this fixture. No traffic leaves
// loopback, including attempts made before the first UI frame.
export function localOnly(base,power=false) {
  const send=window.fetch.bind(window);
  localStorage.setItem('structs.muted','1');
  window.WebSocket=class extends EventTarget {close() {}};
  window.blockedWrites=[];
  window.fetch=async(input,init={})=>{
    const url=new URL(input.url || input,location.href);
    const method=init.method || input.method || 'GET';
    if(url.origin===base && url.pathname.startsWith('/_matrix/client/v3/')) return send(input,init);
    if(method!=='GET') {window.blockedWrites.push(method);throw Error('Unexpected write');}
    if(url.origin===location.origin) return send(input,init);
    if(power && url.pathname==='/cosmos/tx/v1beta1/txs' &&
      url.searchParams.get('query')==="message.action='/structs.structs.MsgSubstationAllocationConnect'" &&
      url.searchParams.get('order_by')==='ORDER_BY_DESC' && url.searchParams.get('limit')==='16')
      return send(base+url.pathname,init);
    if(power && ['/structs/address/fixture-vela',
      '/structs/allocation','/structs/allocation/6-8','/cosmos/base/tendermint/v1beta1/blocks/latest'].includes(url.pathname))
      return send(base+url.pathname,init);
    if(url.pathname==='/structs/fleet-depot' || url.href==='https://crew.invalid/guild.json' ||
      /^\/structs\/owner\/1-(?:340|510)\/reactor-diversity$/.test(url.pathname) ||
      /^\/structs\/(?:player|fleet|planet|struct|guild)$/.test(url.pathname) ||
      /^\/structs\/(?:player|fleet|planet|struct|substation)\/\d+-\d+$/.test(url.pathname) ||
      url.pathname.startsWith('/structs/production/'))
      return send(base+url.pathname,init);
    throw Error('Offline fixture');
  };
}

export function connect(base,pilot) {
  const {wallet,empire,txq,pow,live,navigate}=window.__structs;
  const address=pilot.primaryAddress;
  if(wallet.accounts.length || !address.startsWith('fixture-')) throw Error('A fresh profile is required');
  const account={index:0,address,playerId:pilot.id,label:pilot.name,role:'primary'};
  const session={homeserver:base,user_id:'@'+pilot.id+':crew.invalid',device_id:'fixture',access_token:'local-'+pilot.id,
    account:address,guildId:pilot.guildId,expires_at:null,refresh_token:null,client_id:null,token_endpoint:null};
  localStorage.setItem('structs.comms.session.'+address,JSON.stringify(session));
  Object.defineProperties(wallet,{accounts:{value:[account]},active:{value:account},unlocked:{value:true},state:{value:'unlocked'}});
  txq.paused=true;pow.settings.enabled=false;
  wallet.key=txq.enqueue=()=>{window.blockedWrites.push('order');throw Error('No signing or orders');};
  const tick=()=>{live.state='live';live.lastBlockAt=Date.now();};
  live.height=1001;
  tick();
  wallet.emit();
  setInterval(()=>{tick();void empire.refresh(pilot.id);},15000);
  navigate('/live');
}
