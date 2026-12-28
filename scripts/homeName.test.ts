import assert from 'node:assert/strict';
import { lcd } from '../src/chain/lcd';
import { homeNameProblem, type NameReview } from '../src/game/homeName';
import { matchesReview, reviewActor } from '../src/wallet/orderReview';
import type { TxJob } from '../src/wallet/queue';
import type { VaultAccount } from '../src/wallet/vault';

for (const s of ['Aster','Öre',"Marlin's Rest",'贝壳湾','Echo-2','Nova_9','𐐀'.repeat(25),'E\u0301toile'])
  assert.equal(homeNameProblem(s),'',s);
for (const s of ['','a','mm','2-3','Planet 2-3','A  B',' Aster','Aster ','𐐀'.repeat(26),'Ash🌙','Cape\u200bBay','Cape\nBay','Cape\u202eBay'])
  assert.ok(homeNameProblem(s),s);

const player='1-7',world='2-4',address='pilot-key',name='Beacon Cove';
const r:NameReview={kind:'world-name',address,player,world,previous:'',name};
const msg={typeUrl:'/structs.structs.MsgPlanetUpdateName',value:{creator:address,planetId:world,name}};
const job:TxJob={id:'fixture',source:'you',signer:address,account:0,playerId:player,review:r,msgs:[msg],
  label:'Name',lane:'immediate',status:'signing',attempts:1,maxAttempts:1,createdAt:0,updatedAt:0};
const actor={index:0,address,playerId:player} as VaultAccount;
assert.ok(reviewActor(job,actor,actor,actor));
assert.ok(!reviewActor(job,actor,{...actor,index:1},actor));
assert.ok(!reviewActor(job,{...actor,address:'other'},actor,actor));
const p={id:player,planetId:world};
const w={id:world,owner:player,status:'active',name:''};
const key={address,playerId:player};
Object.assign(lcd,{player:async()=>({Player:p}),planet:async()=>({Planet:w}),address:async()=>key});
assert.ok(await matchesReview(job));
for (const changed of [{source:'replicant'},{playerId:'1-2'},{msgs:[msg,msg]},{signer:'replacement'},
  {msgs:[{...msg,value:{...msg.value,name:'Another'}}]},{msgs:[{...msg,value:{...msg.value,planetId:'2-6'}}]},
  {review:{...r,previous:name}},{review:{...r,address:'other'}}])
  assert.equal(await matchesReview({...job,...changed}),false);
for (const [object,field,wrong] of [[w,'owner','1-8'],[w,'id','2-1'],[w,'status','complete'],[w,'name','New name'],
  [p,'planetId','2-6'],[p,'id','1-11'],[key,'playerId','1-3'],[key,'address','other']] as const) {
  const row:Record<string,string>=object, before=row[field];
  row[field]=wrong;
  assert.equal(await matchesReview(job),false,field);
  row[field]=before;
}
assert.ok(await matchesReview(job));
console.log('World names · validation, signer, prior name and home ownership passed');
