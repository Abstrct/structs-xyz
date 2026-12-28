/** Pure station decisions. No wallet, browser, network or fabricated receipts. */
import assert from 'node:assert/strict';
import { DEC } from '../src/game/economy';
import type { AgreementRow, AllocRow, ProviderRow, SubRow } from '../src/ui/economy/data';
import { backupFeed, providerStations, previewStation, receivingShare, settlementAt } from '../src/ui/economy/providerForecast';

const me='1-4';
const station:SubRow={id:'4-1',name:'Forge',owner:me,raw:4_000_000n,capacity:3_600_000n,load:3_000_000n,share:300_000n,
  max:0n,connections:2n,closing:false,incomplete:false};
const offer:ProviderRow={id:'10-1',owner:me,creator:'',substationId:station.id,rate:{amount:'2',denom:'ualpha'},
  accessPolicy:'closedMarket',capacityMinimum:'250000',capacityMaximum:'5000000',durationMinimum:'5',durationMaximum:'500000',
  rateCapacity:'250000',providerPenalty:DEC/10n,consumerPenalty:0n,load:1_000_000n,shut:''};
const agreement:AgreementRow={id:'11-10',providerId:offer.id,owner:'1-8',creator:'',allocationId:'6-10',
  startBlock:4_900_000n,endBlock:5_001_000n,capacity:1_000_000n};
const height=5_000_000n;
const base:AllocRow={id:'6-10',type:'providerAgreement',controller:agreement.owner,sourceObjectId:station.id,
  destinationId:'4-2',creator:'',power:agreement.capacity};
const book={
  subs:new Map([[station.id,station]]),
  providers:[offer,{...offer,id:'10-2',accessPolicy:'openMarket'},{...offer,id:'10-3',owner:'1-9'}],
  agreements:[{...agreement,id:'11-2',providerId:'10-2',allocationId:'6-2',endBlock:5_001_500n},agreement],
  allocs:[{...base,id:'6-2',destinationId:''},base,{...base,id:'6-4',type:'dynamic'},
    {...base,id:'6-11',destinationId:station.id,sourceObjectId:'1-9',type:'dynamic'},
    {...base,id:'6-12',destinationId:station.id,sourceObjectId:'3-1',type:'dynamic',power:3_000_000n}]
};
const stations=providerStations(book,me);
assert.equal(stations.length,1,'offers share one spare pool');
assert.deepEqual(providerStations(book,'1-6'),[]);
const s=stations[0];
assert.equal(s.offers.length,2,'exclude another supplier');
assert.equal(s.leases[0].a.id,agreement.id,'nearest expiry first, even when closed');
assert.equal(s.committed,2_000_000n);
assert.equal(s.ready,true);
const expiry=previewStation(s,height)!;
assert.equal(expiry.spare,1_600_000n,'expiry releases the entire outgoing feed');
assert.equal(expiry.share,800_000n);
assert.equal(expiry.released,1_000_000n);
assert.equal(expiry.destinations.get('4-2'),1_000_000n);
const lost=previewStation(s,height,'6-11')!;
assert.deepEqual(lost.cuts.map(f=>f.id),['6-10'],'keeper byte order, including other offers');
assert.equal(lost.spare,700_000n,'90% of 3 kW less the 2 kW still committed');
assert.equal(lost.backup,333_334n,'round up the raw input needed to keep the full load');
assert.equal(expiry.backup,0n);
const spare={...base,id:'6-15',sourceObjectId:'4-8',destinationId:'',controller:me};
const candidate=(patch:Partial<AllocRow>,terms:Partial<AgreementRow>={})=>
  backupFeed({allocs:[{...spare,...patch}],agreements:[{...agreement,allocationId:spare.id,...terms}]},
    me,s.id,lost.input!.sourceObjectId,lost.backup,height);
assert.deepEqual(candidate({}),spare);
assert.equal(candidate({controller:'1-18'}),undefined);
assert.equal(candidate({sourceObjectId:s.id}),undefined);
assert.equal(candidate({sourceObjectId:lost.input!.sourceObjectId}),undefined);
assert.equal(candidate({destinationId:'4-9'}),undefined);
assert.equal(candidate({power:333_333n},{capacity:333_333n}),undefined);
assert.equal(candidate({},{endBlock:height}),undefined);
const backup={allocs:[spare],agreements:[{...agreement,allocationId:spare.id}]};
const until=(loss:bigint)=>backupFeed(backup,me,s.id,lost.input!.sourceObjectId,lost.backup,height,loss);
assert.equal(until(agreement.endBlock-1n),spare);
assert.equal(until(agreement.endBlock),undefined);
assert.equal(until(agreement.endBlock+1n),undefined);
assert.equal(lost.share,350_000n,'an entire rental can be lost, even if that raises the share locally');
const failed=previewStation(s,height,'6-12')!;
assert.deepEqual(failed.cuts.map(f=>f.id),['6-10','6-2','6-4']);
assert.equal(failed.destinations.get('4-2'),2_000_000n,'combine losses at a shared receiver and ignore unconnected feeds');
assert.equal(failed.share,450_000n);
assert.equal(station.share,300_000n,'preview never edits readings');
assert.equal(book.allocs[0].id,'6-2');
const relay={...station,id:'4-2',raw:1_000_000n,capacity:900_000n,load:0n,connections:4n,share:225_000n};
assert.equal(receivingShare(relay,1_000_000n),0n);
assert.equal(receivingShare({...relay,connections:5n,share:180_000n},500_000n),90_000n);
assert.equal(receivingShare({...relay,max:90_000n,share:90_000n},500_000n),90_000n);
assert.equal(receivingShare({...relay,load:800_000n,share:25_000n},500_000n),undefined,'no downstream promise after an overload');
assert.equal(receivingShare({...relay,incomplete:true},500_000n),undefined);
const tied=providerStations({...book,agreements:book.agreements.map(a=>({...a,endBlock:agreement.endBlock}))},me)[0];
assert.equal(previewStation(tied,height)!.released,2_000_000n);
const dueSoon={...agreement,id:'11-12',providerId:'10-3',allocationId:'6-12',endBlock:height+100n,capacity:3_000_000n};
const exposed=providerStations({...book,agreements:[...book.agreements,dueSoon]},me)[0];
assert.equal(exposed.nextLoss,height+100n,'upstream expiry can precede the first customer expiry');
assert.equal(exposed.urgent,true);
assert.equal(exposed.incoming[0].id,'6-12');
assert.equal(previewStation(exposed,height+100n),undefined,'never assume expired supply will persist');
for (const inconsistent of [
  {...book,allocs:book.allocs.slice(1)},
  {...book,allocs:book.allocs.map(f=>f.id==='6-11'?{...f,type:'providerAgreement'}:f)},
  {...book,allocs:book.allocs.map(f=>f.id==='6-11'?{...f,id:'6-12'}:f)},
  {...book,providers:[{...offer,loadUnknown:true},book.providers[1]]},
  {...book,providers:[{...offer,load:500_000n},book.providers[1]]},
  {...book,subs:new Map([[station.id,{...station,share:500_000n}]])},
  {...book,subs:new Map([[station.id,{...station,closing:true}]])},
  {...book,subs:new Map([[station.id,{...station,incomplete:true}]])},
  {...book,agreements:[agreement,agreement]},
]) assert.equal(previewStation(providerStations(inconsistent,me)[0],height),undefined);
assert.equal(previewStation(s,height,'6-99'),undefined);
assert.equal(previewStation(s,0n),undefined);
assert.equal(previewStation(s,agreement.endBlock),undefined,'expired awaiting settlement');
assert.deepEqual(settlementAt(offer,agreement,height),{unused:8000n,penalty:80000n});
assert.deepEqual(settlementAt(offer,agreement,agreement.startBlock+2n),{unused:807984n,penalty:1n},'floor on served units');
assert.equal(settlementAt({...offer,penaltyUnknown:true},agreement,height),undefined);
assert.equal(settlementAt({...offer,shut:'on hold'},agreement,height),undefined);
assert.equal(settlementAt(offer,{...agreement,capacity:200000n},height),undefined);
assert.equal(settlementAt(offer,agreement,agreement.endBlock),undefined);
console.log('Provider · shared supply, closed offers, expiry, lost routes, split shares and exact settlement passed.');
