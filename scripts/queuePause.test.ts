/** Two tabs share orders. Run the real storage and leadership handlers
 * headlessly, with the pump stopped and no access to a vault or network. */
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { leader } from '../src/core/leader';
import { storageError, txq, type TxJob } from '../src/wallet/queue';
import { PROTO_REF } from '../src/wallet/schema.gen';
import { wallet } from '../src/wallet/wallet';
import { deriveKey } from '../src/wallet/keys';
import { live } from '../src/chain/live';

const orders = 'structs.txq.v1', pause = 'structs.txq.paused';
const doctrine = JSON.stringify({ owner: 'Vela', paused: ['Lumen'] });
const draft = { id: 'a', account: 0, proto: PROTO_REF, msgs: [], status: 'queued', attempts: 0 };
const record = JSON.stringify([draft, { ...draft, id: 'b', account: 1, hash: 'sent', status: 'pending' }]);
const storage = new Map([[orders, record], ['structs.doctrine', doctrine]]);
let blocked = false, full = false;
const disk = () => { if (blocked) throw Error('No storage'); return storage; };
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (k: string) => disk().get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (full) throw Error('Storage full');
    disk().set(k,v);
  },
  removeItem: (k: string) => disk().delete(k),
} });
const keys = mock.method(wallet, 'key', () => { throw Error('Unexpected signing request'); });
const network = mock.method(globalThis, 'fetch', () => { throw Error('Unexpected request'); });
mock.timers.enable({ apis: ['setInterval'] });
Object.getPrototypeOf(txq).loop = async () => {};

function tab() {
  const page = new EventTarget();
  Object.assign(globalThis, { window: page });
  let elected!: (on: boolean) => void;
  leader.onChange = listen => { elected = listen; return () => false; };
  const q = new (txq.constructor as new () => typeof txq)();
  const pump = q as unknown as {step(): Promise<boolean>; send(job: TxJob): Promise<void>};
  return {
    q, pump,
    notify: (key=pause) => page.dispatchEvent(Object.assign(new Event('storage'), { key })),
    claim: () => { leader.isLeader = true; elected(true); },
  };
}

const a = tab(), b = tab(), c = tab();
const seen: boolean[] = [];
a.q.onChange(() => seen.push(a.q.paused));
b.q.jobs.length = 0; // This tab has a stale view. It must never overwrite the queue.
b.q.setPaused(true);
assert.equal(storage.get(orders), record);
assert.ok(b.q.paused && tab().q.paused, 'a new tab and a reload start paused');
a.notify();
assert.deepEqual(seen, [false, true], 'all order panels repaint on the pause');
assert.equal(c.q.paused, false, 'this tab has not received the event yet');
c.claim();
Object.defineProperty(wallet, 'unlocked', { value: true });
assert.ok(c.q.paused, 'a new signer checks the stored pause before running');
assert.equal(await c.pump.step(), false);
assert.deepEqual(c.q.jobs.map(j => j.status), ['queued', 'pending'], 'no signing and no recall');

b.q.setPaused(false);
c.notify();
assert.equal(c.q.paused, false);
// Pause while the signer awaits the review module. Do not deliver the
// storage event yet, exactly like a document that has just gained focus.
const job = c.q.jobs[0];
job.review = { kind: 'sweep', player: 'Lumen', operator: 'Vela', target: 'Vela', amount: '1', balance: '2' };
const sending = c.pump.send(job);
assert.equal(c.q.jobs[0].status, 'signing');
b.q.setPaused(true);
await sending;
assert.ok(c.q.paused && job.status === 'waiting' && !job.attempts && !job.hash);
assert.equal(c.q.jobs[1].hash, 'sent');
b.q.setPaused(false);
c.notify();
c.notify(); // delayed events must read the latest choice
a.notify();
assert.deepEqual(seen, [false, true, false]);
assert.equal(storage.get('structs.doctrine'), doctrine, 'resuming orders leaves Lumen paused');
assert.ok(!a.q.paused && !b.q.paused && !c.q.paused);

// The other tab still sees a queued order while the signer is preparing
// it. A request is not a receipt. No storage event reaches the signer
// before the next await resumes.
const inbox='structs.txq.inbox';
leader.isLeader=false;
{
  const tabB=tab();
  const q=tabB.q;
  const add=()=>q.enqueue({typeUrl:'/structs.structs.MsgStructActivate',value:{creator:'local',structId:'5-1'}},{account:0});
  q.jobs.push({...q.jobs[0],id:'refused',status:'failed',error:'Denied'});
  q.jobs.push({...q.jobs[0],id:'paid',status:'success'});
  q.jobs.push({...q.jobs[0],id:'uncertain',status:'failed',unknown:true});
  const before=JSON.stringify(q.jobs);
  full=true;
  assert.throws(add,{message:storageError});
  assert.equal(q.retry('refused'),false);
  assert.equal(q.cancel('a'),false);
  assert.equal(q.move('a',1),false);
  assert.equal(q.clearDone(),false);
  assert.equal(JSON.stringify(q.jobs),before,'no local changes for commands that never reached the signer');
  assert.ok(!storage.has(inbox));
  full=false;
  const packed=JSON.stringify(Array.from({length:200},()=>({op:'cancel',id:'a'})));
  storage.set(inbox,packed);
  assert.throws(add,{message:storageError});
  assert.equal(storage.get(inbox),packed,'a full inbox cannot drop its oldest command');
  assert.equal(JSON.stringify(q.jobs),before);
  storage.delete(inbox);
  assert.equal(q.retry('paid'),false);
  assert.equal(q.retry('uncertain'),false);
  assert.ok(!storage.has(inbox),'never forward a retry of a paid or uncertain order');
  const queued=add();
  assert.ok(q.jobs.includes(queued));
  assert.ok(q.retry('refused'));
  assert.equal(q.jobs.find(j=>j.id==='refused')?.status,'queued');
  assert.deepEqual(JSON.parse(storage.get(inbox)!).map((o:{op:string})=>o.op),['add','retry']);
  storage.delete(inbox);
}
const other=tab(), acknowledged:string[]=[], signer:string[]=[];
other.q.onSettled(j=>acknowledged.push(j.id));
const stop=c.q.onSettled(j=>signer.push(j.id));
blocked=true;
assert.equal(other.q.cancel('a'),false,'failed transfer is visible to the caller');
blocked=false;
c.claim();
const racing=c.q.jobs[0];
racing.review=job.review;
const preparing=c.pump.send(racing);
assert.equal(racing.status,'signing');
leader.isLeader=false;
assert.ok(other.q.cancel('a'));
assert.deepEqual(acknowledged,[]);
assert.equal(other.q.jobs[0].status,'waiting');
leader.isLeader=true;
await preparing;
assert.deepEqual(signer,['a']);
assert.equal(racing.status,'cancelled');
assert.ok(!racing.attempts && !racing.hash);
assert.ok(!storage.has(inbox));
leader.isLeader=false;
other.notify(orders);
other.notify(orders);
assert.deepEqual(acknowledged,['a']);
assert.equal(other.q.jobs[0].status,'cancelled');
storage.set(orders,record);
c.claim();
const abandoned=c.q.jobs[0];
abandoned.review=job.review;
const interrupted=c.pump.send(abandoned);
c.claim(); // a second election, same id but a new signing context
await interrupted;
assert.equal(c.q.jobs[0].status,'queued');
assert.equal(keys.mock.callCount(),0);
// Once a marker exists, only the outcome can retire the job.
Object.assign(c.q.jobs[0],{status:'signing',hash:'broadcast'});
storage.set(inbox,JSON.stringify([{op:'cancel',id:'a'}]));
c.notify(inbox);
assert.equal(c.q.jobs[0].status,'signing');
assert.deepEqual(signer,['a']);
stop();
storage.set(orders,record);
c.claim();

// Stop at dispatch. Count the moves that would reach the signer.
const ready: string[] = [];
wallet.account = () => ({ address: 'local', index: 0, role: 'primary', label: 'Vela', createdAt: 1 });
c.pump.send = async j => { ready.push(j.id); j.status = 'pending'; };
c.q.paused = true; // Studio's in-memory guard never writes shared settings.
c.claim();
c.notify();
assert.ok(c.q.paused, 'electing a signer leaves direct local guards in place');
assert.equal(await c.pump.step(), false);
assert.ok(!storage.has(pause));
c.q.paused = false;
await c.pump.step();
await c.pump.step();
assert.deepEqual(ready, ['a'], 'only the unsent order resumes, once');
// A follower does not own recovery. It cannot advertise a mid-signature
// job as safe to cancel, even on a fresh page.
storage.set(orders,JSON.stringify([{...draft,status:'signing'}]));
leader.isLeader=false;
const follower=tab();
assert.equal(follower.q.jobs[0].status,'signing');
assert.equal(follower.q.cancel('a'),false);
// The elected tab can recover it. A subsequent cancellation delivered by
// a follower settles the original request on the signer exactly once.
c.claim();
assert.equal(c.q.jobs[0].status,'queued');
const cancelled:string[]=[];
c.q.onSettled(j=>cancelled.push(j.id));
storage.set('structs.txq.inbox',JSON.stringify([{op:'cancel',id:'a'},{op:'cancel',id:'a'}]));
c.claim();
assert.deepEqual(cancelled,['a']);
assert.equal(c.q.jobs[0].status,'cancelled');
// An old, full history cannot erase the newest priority completion.
storage.set(orders,JSON.stringify([draft,...Array.from({length:200},(_,i)=>({
  ...draft,id:'old'+i,status:'success',updatedAt:i,
}))]));
c.claim();
assert.ok(c.q.cancel('a'));
const saved=JSON.parse(storage.get(orders)!);
assert.equal(saved.length,200);
assert.equal(saved[0].status,'cancelled');
assert.equal(saved[1].id,'old1');
blocked = true;
assert.equal(c.q.setPaused(true),false);
assert.ok(c.q.paused && c.q.sharedPauseFailed, 'blocked storage allows only a local pause');
assert.equal(c.q.setPaused(false),false);
assert.ok(!c.q.paused);
blocked=false;
assert.ok(c.q.setPaused(true) && !c.q.sharedPauseFailed);
blocked=true;
assert.equal(c.q.setPaused(false),false);
assert.ok(c.q.paused && storage.has(pause),'a failed resume never releases the shared pause');
blocked=false;
assert.ok(c.q.setPaused(false) && !c.q.paused);
assert.equal(keys.mock.callCount() + network.mock.callCount(), 0);

// A quota failure leaves the previous record readable. Exercise an
// actual marker write with a throwaway test key and only stubbed replies.
const fixture=deriveKey('special sign fit simple patrol salute grocery chicken wheat radar tonight ceiling');
keys.mock.restore();
wallet.key=()=>fixture;
wallet.account=()=>({address:fixture.address,index:0,role:'primary',label:'Vela',createdAt:1});
const requests:string[]=[];
globalThis.fetch=async input=>{
  const url=String(input);
  requests.push(url);
  if (url.endsWith('/node_info')) return Response.json({default_node_info:{network:'local'}});
  if (url.endsWith('/'+fixture.address)) return Response.json({account:{}});
  if (url.endsWith('/simulate')) return Response.json({gas_info:{gas_used:'1'}});
  throw Error('Unexpected request');
};
live.height=1; live.lastBlockAt=Date.now();
const local=JSON.stringify([{...draft,maxAttempts:1,msgs:[{typeUrl:'/structs.structs.MsgStructActivate',
  value:{creator:fixture.address,structId:'5-1'}}]}]);
storage.set(orders,local);
const quota=tab();
quota.claim();
full=true;
const candidate=quota.q.jobs[0];
await quota.pump.send(candidate);
assert.equal(candidate.status,'failed');
assert.equal(candidate.code,-4);
assert.ok(!candidate.hash && !candidate.txBytes && !candidate.signedSeq);
assert.ok(requests.some(url=>url.endsWith('/simulate')) && !requests.some(url=>url.endsWith('/txs')),
  'the order can be prepared, but must never broadcast without its recovery marker');
assert.equal(storage.get(orders),local);
// A full history cannot hide a newly prioritized order, and the arrows
// move between waiting orders even if older receipts lie between them.
full=false;
const rows=tab();
rows.claim();
const queued=(id:string,status:TxJob['status']='queued',updatedAt=0):TxJob=>({
  ...draft,id,status,updatedAt,label:id,lane:'immediate',source:'you',maxAttempts:1,createdAt:0,
});
rows.q.jobs=[queued('priority'),...Array.from({length:45},(_,i)=>queued('done'+i,'success',i)),
  queued('sent','pending'),queued('ordinary','waiting')];
assert.deepEqual(rows.q.display.slice(0,4).map(j=>j.id),['priority','sent','ordinary','done44']);
assert.ok(rows.q.move('ordinary',-1));
assert.deepEqual(rows.q.display.slice(0,4).map(j=>j.id),['ordinary','sent','priority','done44']);
assert.ok(rows.q.move('ordinary',1));
assert.deepEqual(rows.q.active.map(j=>j.id),['priority','sent','ordinary']);
mock.timers.reset();
console.log('Order pause follows every pilot across tabs, reloads and signer changes.');
