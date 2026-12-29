import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { build } from 'vite';
import { openBrowser, serveSite, sleep } from '../studio/cdp.mjs';

/**
 * Run one fresh v0.24.0 world per script. No public network, shared dist,
 * running devnet, remembered credentials or existing Chrome profile.
 * STRUCTSD must name the absolute path of the pinned binary.
 */
export async function privateWorld(run,{view={w:390,h:844,mobile:true},prestock=false,twoVisitors=false,blockTime='350ms',shortDays=false}={}) {
  assert.ok(!prestock || !twoVisitors,'Choose one starting world');
  assert.match(blockTime,/^[1-9]\d*(ms|s)$/);
  const binary=process.env.STRUCTSD;
  assert.ok(binary && isAbsolute(binary),'Set STRUCTSD to the absolute path of a v0.24.0 binary.');
  const host='127.0.0.1';
  const ports=['API_PORT','RPC_PORT','P2P_PORT','GRPC_PORT','MOCK_GUILD_PORT'];
  const sockets=ports.map(()=>createServer());
  const reserved={};
  try {
    for (const [i,socket] of sockets.entries()) {
      await new Promise((resolve,reject)=>socket.once('error',reject).listen(0,host,resolve));
      const {port}=socket.address();
      assert.ok(![31317,31318,36657,36656,39090].includes(port));
      reserved[ports[i]]=String(port);
    }
  } finally { for (const socket of sockets) if (socket.listening) socket.close(); }

  const root=mkdtempSync(join(tmpdir(),'helion-world-'));
  let home=join(root,'node');
  let chain='structs-private-'+Date.now()+'-'+root.slice(-6);
  const lcd='http://'+host+':'+reserved.API_PORT, rpc='http://'+host+':'+reserved.RPC_PORT;
  const guildUrl='http://'+host+':'+reserved.MOCK_GUILD_PORT+'/guild.json';
  const env={...reserved,PATH:process.env.PATH,HOME:root,TMPDIR:root,STRUCTSD:binary,
    DEVNET_HOME:home,CHAIN_ID:chain,BLOCK_TIME:blockTime,NO_PROXY:host};
  if (shortDays) Object.assign(env,{DAY_SECONDS:'24',STEP_WORK:'10000000'});
  const setup=command=>execFileSync('bash',['scripts/devnet/setup.sh',command],
    {env,stdio:['ignore','ignore','inherit'],timeout:command==='start'?30000:0});
  const args=()=>['--home',home,'--keyring-backend','test'];
  const cli=(...options)=>execFileSync(binary,[...options,...args()],{env,encoding:'utf8'}).trim();
  const runCli=async (...options)=>(await promisify(execFile)(binary,[...options,...args()],
    {env,encoding:'utf8',timeout:30000})).stdout.trim();
  const address=name=>cli('keys','show',name,'-a');
  const request=async(url)=>{
    assert.equal(new URL(url).hostname,host);
    const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(8000)});
    if (!response.ok) throw Error(response.status+' reading '+url);
    return response.json();
  };
  const api=path=>request(lcd+path);
  const query=path=>api('/structs/'+path);
  async function guard() {
    assert.equal((await request(rpc+'/status')).result.node_info.network,chain);
    assert.equal((await api('/cosmos/base/tendermint/v1beta1/node_info')).default_node_info.network,chain);
  }
  async function ready() {
    // After importing a nonzero genesis height, RPC can report a height
    // before the LCD can read a block. Never retry a network mismatch.
    for (let i=0;;i++) {
      try { return await guard(); }
      catch(e) {
        if (i>=50 || !(e.cause?.code==='ECONNREFUSED' || /^50[023] reading /.test(e.message))) throw e;
        await sleep(150);
      }
    }
  }
  async function receipt(hash) {
    assert.match(hash,/^[0-9a-f]{64}$/i);
    for (let i=0;i<70;i++) {
      const response=await fetch(lcd+'/cosmos/tx/v1beta1/txs/'+hash,{redirect:'error',signal:AbortSignal.timeout(8000)});
      if (response.status===404) { await sleep(250);continue; }
      assert.ok(response.ok,'Receipt lookup failed with '+response.status);
      const {tx_response:tx}=await response.json();
      assert.equal(tx.txhash,hash);
      assert.equal(Number(tx.code),0,tx.raw_log);
      return BigInt(tx.height);
    }
    throw Error('Private node did not commit the transaction.');
  }

  // Use only disposable test signers and the node started by this run.
  async function seed(signer,...command) {
    await guard();
    const raw=await runCli('tx',...command,'--from',signer,'--chain-id',chain,'--node',rpc.replace('http:','tcp:'),
      '--gas','auto','--gas-adjustment','1.5','--output','json','--yes');
    const tx=JSON.parse(raw.split('\n').at(-1));
    assert.equal(Number(tx.code),0,tx.raw_log);
    return receipt(tx.txhash);
  }

  let browser, site;
  const clean=()=>{
    try { setup('stop'); }
    finally { rmSync(root,{recursive:true,force:true,maxRetries:5}); }
  };
  process.once('exit',clean);
  try {
    setup('init');
    const emptyState=(prestock || twoVisitors) && readFileSync(join(home,'data/priv_validator_state.json'));
    setup('start');
    await ready();
    setup('bootstrap');
    // Export an idle world into a separate disposable genesis. The node
    // validates the new fixture before any of the tested moves take place.
    async function configuredWorld(planet,depot='12-1') {
      setup('stop');
      const path=join(root,'bootstrap.json');
      await sleep(500);
      execFileSync(binary,['export','--home',home,'--output-document',path],{env});
      const genesis=JSON.parse(readFileSync(path,'utf8'));
      assert.equal(genesis.chain_id,chain);
      const state=genesis.app_state.structs;
      if (planet) {
        // Queue links are generated exclusively by actual fleet moves.
        const row=state.planetList.find(p=>p.id===planet);
        assert.equal(Number(row.locationListCount||0),0);
        assert.equal(Number(row.locationListExtra||0),0);
        row.locationListExtra='1';
      } else {
        // No hull is built, sold or destroyed to supply the depot test.
        const yard=state.fleetDepotList.find(d=>d.id===depot);
        assert.ok(yard,'Missing initial shipyard');
        const row=yard.listings.find(l=>l.typeId==='9');
        assert.equal(Number(row.stock||0),0);
        row.stock='1';
        row.maximum='1';
      }
      const label=planet?'rivals':'stocked';
      const next=join(root,label);
      mkdirSync(next);
      for (const name of ['config','keyring-test']) cpSync(join(home,name),join(next,name),{recursive:true});
      mkdirSync(join(next,'data'));
      writeFileSync(join(next,'data/priv_validator_state.json'),emptyState);
      env.DEVNET_HOME=home=next;
      genesis.chain_id=env.CHAIN_ID=chain=chain+'-'+label;
      writeFileSync(join(home,'config/genesis.json'),JSON.stringify(genesis));
      execFileSync(binary,['genesis','validate','--home',home],{env});
      try { setup('start'); }
      catch(e) { console.error(readFileSync(join(home,'node.log'),'utf8').slice(-1800));throw e; }
      await ready();
    }
    async function startGuild() {
      setup('guild');
      assert.equal((await query('guild/0-1')).Guild.endpoint,guildUrl);
      for (let i=0;;i++) {
        try { assert.equal((await request(guildUrl)).guild.name,'Devnet Guild');break; }
        catch (e) { if (i>=50 || e.cause?.code!=='ECONNREFUSED') throw e; await sleep(100); }
      }
    }
    if (prestock) {
      // A second guild needs to exist in the export before it can have
      // starting inventory. No transaction is under test during setup.
      const depot=typeof prestock==='function'?await prestock({address,query,seed,guildUrl}):'12-1';
      assert.match(depot,/^12-[1-9]\d*$/);
      await configuredWorld(undefined,depot);
    }
    await startGuild();
    delete process.env.STUDIO_URL;
    process.env.STUDIO_DIST=join(root,'site');
    Object.assign(process.env,{VITE_GRASS_URL:'off',VITE_DEFAULT_GUILD:'0-1',VITE_LCD_URL:lcd,
      VITE_RPC_URL:rpc,VITE_RPC_WS_URL:rpc.replace('http:','ws:')+'/websocket'});
    // The prebuilt-site path pins preview to loopback, even with host:true
    // in the project's development config. Never reuse another run's build.
    await build({build:{outDir:process.env.STUDIO_DIST,emptyOutDir:true},logLevel:'warn'});
    site=await serveSite();
    assert.equal(new URL(site.base).hostname,host);
    browser=await openBrowser(view,{siteBase:site.base,
      flags:['--remote-debugging-address=127.0.0.1','--disable-background-networking',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
    await browser.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await guard();
    let resident;
    if (twoVisitors) {
      resident=await joinPilot({browser,base:site.base,receipt},'Nova');
      // The exported state has balances and sequence numbers but not
      // the first chain's transaction index. Finish the signup first.
      const planet=await resident.until('p.fleet?.commandStruct && !a.txq.active.length && p.planetId');
      await resident.committed('MsgPlanetExplore');
      await browser.restart(async()=>{
        await configuredWorld(planet);
        assert.equal(Number((await query('planet/'+planet)).Planet.locationListExtra),1);
        await startGuild();
      });
      await browser.send('Page.navigate',{url:site.base+'/live'});
      await resident.until(`p?.playerId==='${resident.pilot}' && p?.planetId==='${planet}' && !!$('.voyage[data-mode=command]')`);
    }
    return await run({browser,base:site.base,resident,ports:reserved,lcd,rpc,guildUrl,cli,address,request,api,
      query,seed,guard,receipt,setup,home,chain});
  } finally {
    try { await browser?.close(); }
    finally {
      try { await site?.close(); }
      finally { process.off('exit',clean); clean(); }
    }
  }
}

/** Join the local guild through the same lobby and key setup as a new pilot. */
export async function joinPilot({browser,base,receipt},name='Reef'+Date.now().toString().slice(-6)) {
  const read=expr=>browser.evaluate(`(()=>{const $=s=>document.querySelector(s), a=window.__structs, p=a?.empire.commander;return (${expr});})()`);
  async function until(expr,ms=60000) {
    for (const end=Date.now()+ms;Date.now()<end;await sleep(250)) {
      const value=await read(expr);
      if (value) return value;
      const failure=await read("a?.txq.jobs.find(j=>j.status==='failed')?.error");
      if (failure) throw Error(failure);
    }
    throw Error(expr+' · '+await read('document.body.innerText.slice(-700)'));
  }
  const click=async selector=>{
    const el='$('+JSON.stringify(selector)+')';
    await until(el+' && !'+el+'.disabled');
    await read(el+'.click()');
  };
  const press=key=>click('[data-k="'+key+'"]');
  const seen=[];
  const committed=async name=>{
    const jobs=`a.txq.jobs.filter(j=>!${JSON.stringify(seen)}.includes(j.hash) && j.status==='success' && j.msgs.some(m=>m.typeUrl.endsWith('.${name}')))`;
    const hash=await until(jobs+'[0]?.hash');
    assert.equal(await read(jobs+'.length'),1);
    assert.equal(await read('location.pathname'),'/live');
    seen.push(hash);
    return receipt(hash);
  };
  await browser.send('Page.navigate',{url:base+'/lobby'});
  await until("!!$('.su-droid') && !$('#boot')");
  await click('[aria-label="Next head"]');
  const next='.su [data-act="next"]';
  await click(next);
  await read(`($('.su-input').value=${JSON.stringify(name)},$('.su-input').dispatchEvent(new Event('input')))`);
  await click(next);
  await click('button.su-guild[data-id="0-1"]');
  await click(next);
  await click('[data-act="launch"]');
  await click('.su-arrival [data-act="bridge"]');
  const pilot=await until("!!$('.voyage[data-mode=command]') && !!p?.planetId && p.playerId");
  return {read,until,click,press,committed,pilot};
}
