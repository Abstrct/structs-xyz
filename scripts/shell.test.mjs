/* An installed game should keep a working fallback during an incomplete
 * release, even when the same host serves other apps and private data. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('shell-worker.js',import.meta.url),'utf8');
const origin='https://example.invalid/', scope=origin+'game/';
const other='structs-shell-'+origin+'elsewhere/|one';
const legacy='structs-shell-m0n43bl9', sibling=origin+'elsewhere/helion';
const db=new Map([[other,new Map()],[legacy,new Map([[scope+'comms/room?probe=private','old'],[sibling,'keep']])]]);
const requests=new Map(),evicted=new Set(),deliveries=new Map();
let reads=0;
// Preserve the network metadata the real Cache API retains on cloning.
function copy(response) {
  if (!response) return;
  const clone=Response.prototype.clone.call(response);
  for (const key of ['url','type','redirected']) Object.defineProperty(clone,key,{value:response[key]});
  clone.clone=()=>copy(clone);
  return clone;
}
const caches={
  keys:async()=>[...db.keys()],
  delete:async key=>db.delete(key),
  async open(key) {
    if (!db.has(key)) db.set(key,new Map());
    return {
      keys:async()=>[...db.get(key).keys()].map(url=>requests.get(url) || new Request(url)),
      delete:async req=>db.get(key).delete(req.url || req),
      match:async req=>{reads++;return copy(db.get(key)?.get(req.url || req));},
      put:async(url,response)=>db.get(key).set(url,copy(response)),
    };
  },
  match:async(url,{cacheName})=>copy(db.get(cacheName)?.get(url)),
};
const attempts=[];
let online=false;
const fetch=async(url,opts)=>{
  if (opts?.cache==='only-if-cached') {
    assert.equal(opts.redirect,'error');
    assert.equal(opts.mode,'same-origin');
    attempts.push(url);
    if (url.endsWith('missing.js') || evicted.has(url)) throw Error('Cache miss');
    return served(url);
  }
  if (!online) throw Error('Offline');
  if (deliveries.has(url.url)) return copy(deliveries.get(url.url));
  return new Response('private',{headers:{'cache-control':'private'}});
};
async function install(id) {
  const listen={};
  const SHELL='<script src="/game/assets/'+id+'.js"></script>';
  const self={registration:{scope},location:{href:scope+'sw.js?v='+id},
    clients:{claim:async()=>{}}, addEventListener:(k,f)=>{listen[k]=f;}};
  runInNewContext(source,{self,caches,fetch,URL,Response,SHELL,setTimeout,clearTimeout});
  async function send(k,params) {
    const pending=[];
    let answer;
    listen[k]({...params,waitUntil:p=>pending.push(p),respondWith:r=>{answer=r;}});
    const value=await answer;
    await Promise.all(pending);
    return value;
  }
  await send('activate');
  return {
    seed:(visited,from=scope)=>send('message',{source:{url:from},data:{visited}}),
    get:(url,opts)=>send('fetch',{request:{method:'GET',url,headers:new Headers(),...opts}}),
    visit:async()=> (await send('fetch',{request:{method:'GET',mode:'navigate',
      url:scope+'live/1-33?some=private',headers:new Headers()}})).text(),
  };
}

const first=await install('one');
assert.deepEqual([...db.get(legacy).keys()],[sibling]);
db.delete(legacy);
const used=scope+'assets/harbor.js';
const forbidden=['api/img/avatar.svg','assets/photo.js?session=private','live/1-33','structs/player','img/../../data',
  'assets/app.js#private'].map(p=>scope+p).concat(origin+'game2/img/avatar.svg');
for (const url of forbidden) assert.equal(await first.get(url),undefined);
for (const headers of [{Authorization:'fixture'},{Range:'bytes=0-9'}])
  assert.equal(await first.get(used,{headers:new Headers(headers)}),undefined);
assert.equal(await first.get(used,{method:'POST'}),undefined);
await first.seed([used],origin+'other/');
assert.equal(attempts.length,0);
await first.seed([used,used,...forbidden]);
assert.deepEqual(attempts.sort(),[used,scope+'assets/one.js']);
const good=await first.visit();
assert.match(good,/one\.js/);
online=true;
assert.equal(await (await first.get(scope+'img/portrait.png')).text(),'private');
online=false;
const interrupted=await install('missing');
await interrupted.seed([used,scope+'assets/missing.js']);
assert.equal(await interrupted.visit(),good);
assert.equal(await (await interrupted.get(used)).text(),'cached '+used);
const latest=await install('three');
await latest.seed([used,scope+'assets/three.js']);
assert.match(await latest.visit(),/three\.js/);
assert.equal(attempts.filter(u=>u===used).length,1,'copy unchanged content from the last working release');
assert.equal(db.size,3);
assert.ok(db.has(other));
for (const rows of db.values()) for (const url of rows.keys())
  assert.ok(url===scope || url.startsWith(scope+'assets/'),'No private navigation or image cached');

// A legacy installation served these unchanged assets entirely out of
// CacheStorage. The HTTP cache no longer contains any of them.
db.clear();
const path=name=>scope+'assets/'+name;
const entry=path('index-cM4qyB_l.js'), css=path('4f-UM3vz.css'), scene=path('helion-NBsWqCse.js');
const stale=path('index-E3yUVXKo.js');
function served(url,headers={},metadata={}) {
  const type=url.endsWith('.css')?'text/css':'application/javascript';
  const r=new Response('cached '+url,{headers:{'content-type':type+'; charset=utf-8','cache-control':'public, max-age=600',...headers}});
  for (const [key,value] of Object.entries({url,type:'basic',...metadata})) Object.defineProperty(r,key,{value});
  return r;
}
const old=new Map([[sibling,'keep'],[scope+'comms/room?private','old']]);
db.set(legacy,old);
for (const url of [entry,css,scene,stale]) {
  old.set(url,served(url));
  evicted.add(url);
}
const rejected=[
  ['private-12345678.js',{'cache-control':'private'}],
  ['nostore-12345678.js',{'cache-control':'no-store'}],
  ['cookie-12345678.js',{vary:'Cookie'}],
  ['page-12345678.js',{'content-type':'text/html'}],
  ['wrong-12345678.css',{'content-type':'text/javascript'}],
  ['redirect-12345678.js',{},{redirected:true}],
  ['another-12345678.js',{},{url:stale}],
  ['fake-12345678.js',{},{type:'default',url:''}],
  ['session-12345678.js?private'],['not-hashed.js'],
  ['auth-12345678.js',{}, {},{Authorization:'test'}],
  ['range-12345678.js',{}, {},{Range:'bytes=0-9'}],
];
for (const [file,headers,meta,auth] of rejected) {
  const url=path(file);
  old.set(url,served(url,headers,meta));
  if (auth) requests.set(url,new Request(url,{headers:auth}));
}
const migrated=await install('index-cM4qyB_l');
assert.deepEqual([...old.keys()],[sibling,entry,css,scene,stale],'clear private and unverified entries on activation');
await assert.rejects(migrated.get(stale),/Offline/,'legacy cache never answers arbitrary requests');
old.set(scene,served(scene,{'content-type':'text/html'}));
await migrated.seed([css,scene]);
assert.equal(await migrated.visit(),'','re-check the copy before publishing the shell');
old.set(scene,served(scene));
await migrated.seed([css,scene]);
assert.match(await migrated.visit(),/index-cM4qyB_l\.js/);
for (const url of [entry,css,scene]) assert.equal(await (await migrated.get(url)).text(),'cached '+url);
assert.deepEqual([...old.keys()],[sibling]);
for (const rows of db.values()) assert.ok(!rows.has(stale),'discard unused hashes');

// A guest opens Live, loses one sheet and one script, then retries from
// the campaign. The page reports its resources just once. A worker can
// go idle between the two successes and a cached dependency can disappear.
db.clear();
const guest=await install('boot');
const boot=path('boot.js'),pending=scope+'.shell-pending';
await guest.seed([scene,css,...forbidden]);
const current=db.get('structs-shell-'+scope+'|boot');
assert.deepEqual((await current.get(pending).clone().json()).sort(),[scene,css,boot].sort());
assert.equal(await guest.visit(),'','No incomplete shell');
const tries=attempts.length;
online=true;
for (const response of [served(css,{'content-type':'text/plain'}),served(css,{'cache-control':'no-store'}),
  served(css,{},{url:scene}),served(css,{},{redirected:true})]) {
  deliveries.set(css,response);
  await guest.get(css);
  assert.ok(!current.has(css) && !current.has(scope),'Invalid styles cannot unblock launch');
}
deliveries.set(css,served(css));
await guest.get(css);
assert.ok(current.has(css) && !current.has(scope),'One missing file still blocks publication');
const before=reads;
await guest.get(css);
assert.equal(reads,before+1,'A cache hit does not search for missing files');
const resumed=await install('boot');
current.delete(boot);
deliveries.set(scene,served(scene));
await resumed.get(scene);
assert.ok(current.has(scene) && !current.has(scope),'Recheck the complete set after a worker restart');
deliveries.set(boot,served(boot));
await resumed.get(boot);
online=false;
assert.match(await resumed.visit(),/boot\.js/);
assert.ok(!current.has(pending),'Discard staging information after success');
assert.equal(attempts.length,tries,'Repairs use only the files already stored');
console.log('Offline shell · deployment, missing asset, static reuse and isolated scopes');
