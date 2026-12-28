/* Two new planets, one changed owner, a reopened visitor slot and a saved
 * design. Use fresh observations through the public UI, not injected pins. */
import assert from 'node:assert/strict';

// Resize a single, active desk with three real reports. A fresh page at each
// size cannot catch lost selections or a stale focus target after rotation.
export async function checkRotation({ b, read, wait, shot }) {
  const resize = async (width, height) => {
    await b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await wait('innerWidth === ' + width + ' && innerHeight === ' + height);
  };
  await wait("!$('.gw-notices .toast') && !$('.gw-notices .banner')");
  const reports = "Array.from(document.querySelectorAll('.gw-trail a'), a=>a.href)";
  const before = await read(reports);
  const reads = await read('scoutWorld.reads');
  await resize(1440, 1120);
  await read("$('.gw').scrollTop=0");
  await shot('watch-history');
  await read("$('.gw-trail a.maker').focus()");
  for (const [w,h] of [[320,568],[568,320],[844,390],[390,844],[1440,900]]) {
    await resize(w,h);
    await read("document.activeElement.scrollIntoView({block:'center',behavior:'instant'})");
    await wait(`(() => {
      const el = $('.gw-trail a.maker'), r = el.getBoundingClientRect();
      return el === document.activeElement && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    })()`);
    assert.deepEqual(await read(reports),before,'rotation changed a local report');
    assert.ok(await read("$('.gw').clientWidth >= $('.gw').scrollWidth-1 && Array.from(document.querySelectorAll('.gw-trail a')).every(a=>a.clientHeight>=44 && a.scrollWidth<=a.clientWidth+1)"),'history reflow at ' + w);
  }
  assert.equal(await read('scoutWorld.reads'),reads);
  console.log('Watch · three linked records kept focus and touch sizes through five resizes');
}

export async function checkLeads({ wait, tap, go, read, shot }) {
  await tap('unpin');
  await wait("!!$('.gw-intro')");
  const scan = async (planetId, owner, height, visitors = 0) => {
    const world = { planetId, owner, height, name: 'Delta', visitors, ore: 8, away: false, layer: 'air' };
    await go('/watch/scout/' + planetId);
    await wait("!$('.gw-lookup input')?.value && !!$('.gw-lookup button:not(:disabled)')");
    await read('Object.assign(scoutWorld,' + JSON.stringify(world) + ')');
    await tap('scan');
    await wait("$('.gw-summary')?.textContent.includes('block " + height + "')");
  };
  await scan('2-51', '1-51', 502, 1);
  await scan('2-52', '1-52', 503);
  const reads = await read('scoutWorld.reads');
  await tap('!.gw-pair summary');
  await wait("$('.gw-pair table')?.textContent.includes('Contact 2')");
  assert.equal(new Set(await read("Array.from($('.gw-pair table').tHead.rows[0].cells, c => c.innerText)")).size, 3);
  assert.equal(await read("$('.gw-pair a').pathname"), '/watch/scout/2-51');
  assert.doesNotMatch(await read("$('.gw-pair').innerText"), /\b[01259]-\d+\b/);
  assert.equal(await read("$('.gw-pair tbody tr:nth-child(4)').textContent"), 'Free slots1 / 10 / 1');
  assert.equal(await read('scoutWorld.reads'), reads);
  await shot('two-planets');
  await go('/watch');
  await wait("$('.gw-lead a')?.pathname === '/watch/maker/2-52'");
  await tap('!.gw-lead a');
  await tap('!.gw-power summary');
  await read("(() => { const e=$('.gw-power input'); e.value='55'; e.dispatchEvent(new Event('input')); })()");
  await wait("$('.gw-power summary').textContent.includes('55 W · 0/')");
  await tap('hull-10');
  await wait("$('.gw-projection')?.textContent.includes('Lightest counter needs 60 W')");
  assert.equal(await read("$('[data-k=gw-economize]').hidden"),true);
  await tap('raise');
  await wait("$('.gw-power summary').textContent.includes('60 W · 1/')");
  await shot('power-rehearsal');
  await wait("$('[data-k=gw-economize]')?.textContent === 'Fit Pursuit Fighter · save 15 W'");
  await read("$('.gw-projection').scrollIntoView({block:'center',behavior:'instant'})");
  await shot('power-swap');
  await tap('economize');
  await wait("$('.gw-design h2')?.textContent === 'Pursuit Fighter' && document.activeElement === $('.gw-design h2')");
  assert.equal(await read("$('.gw-power input').value"),'60');
  assert.equal(await read("$('[data-k=gw-economize]').hidden"),true);
  assert.ok(await read("$('.gw-design').textContent.includes('left at peak draw')"));
  const hull = await read("$('.gw-design h2').textContent");
  await tap('save-maker');
  await wait("!!$('.gw-design [data-k=gw-copy]')");
  await go('/watch');
  await wait("$('.gw-lead a')?.pathname === '/watch/captain/2-52'");
  assert.ok(await read("$('.gw-post.maker').textContent.includes(" + JSON.stringify(hull) + ")"));
  await tap('!.gw-post.maker');
  await wait("$('.gw-design h2')?.textContent===" + JSON.stringify(hull));
  await scan('2-51', '1-51', 504);
  await go('/watch');
  await wait("$('.gw-lead h2')?.textContent === 'A visitor slot reopened'");
  await shot('reopened');
  await tap('!.gw-trail summary');
  await wait("$('.gw-trail .scout')?.textContent.includes('Visitor slots')");
  assert.equal(await read("!!$('.gw-trail .maker')"), false);
  await tap('next-lead');
  assert.equal(await read("$('.gw-lead a').pathname"), '/watch/captain/2-52');
  await wait("$('.gw-trail .maker')?.textContent.includes('proposed')");
  await shot('shift-history');
  await tap('!.gw-trail a.maker');
  await wait("location.hash.startsWith('#brief=') && $('.gw-body').textContent.includes('unverified')");
  assert.ok(await read("$('.gw-body').textContent.includes(" + JSON.stringify(hull) + ")"));
  await go('/watch');
  await wait("$('.gw-lead h2')?.textContent === 'A visitor slot reopened'");
  await tap('next-lead');
  await tap('!.gw-lead a');
  await wait("$('.gw-body.captain')?.textContent.includes('Last blueprint')");
  assert.equal(await read("!!$('[data-k=gw-review]')"), false);
  await read("document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape',bubbles:true,cancelable:true}))");
  await wait("$('.gw-lead a')?.pathname === '/watch/captain/2-52' && document.activeElement === $('.gw-lead a')");
  await scan('2-52', '1-53', 505);
  await go('/watch');
  await wait("$('.gw-lead h2')?.textContent === 'Verify the new owner'");
  assert.equal(await read("$('.gw-post.maker').textContent.includes(" + JSON.stringify(hull) + ")"), false);
  await tap('!.gw-trail summary');
  await wait("$('.gw-trail .scout')?.textContent.includes('Owner')");
  assert.equal(await read("!!$('.gw-trail .maker')"), false);
  await tap('!.gw-post.maker');
  await wait("!!$('.gw-hulls button')");
  assert.equal(await read("!!$('.gw-design h2')"), false, 'previous owner’s design was loaded');
  await go('/watch/scout');
  await wait("!!$('.gw-contacts')");
  const baseline = await read(`(() => {
    const {players,planets,feed}=__structs.store;
    for (const n of [51,52,60,61,62,63,64,65])
      players.set('1-'+n,{id:'1-'+n,planetId:'2-'+n,guildId:'0-8'});
    for (const n of [64,65]) {
      players.get('1-'+n).name = 'Mira';
      planets.set('2-'+n,{active:true,owner:'1-'+n,name:'Solace'});
    }
    planets.set('2-60',{active:false});
    planets.set('2-61',{active:true,owner:'1-68'});
    for (const n of [65,60,61,52,51])
      feed.push({kind:'mine',playerId:'1-'+n,planetId:'2-'+n,at:Date.now()-5000});
    feed.push({kind:'mine',playerId:'1-63',planetId:'2-63',at:Date.now()-1000,replay:true});
    feed.push({kind:'mine',playerId:'1-64',planetId:'2-64',at:Date.now()-10000});
    return scoutWorld.reads;
  })()`);
  await tap('!.gw-contacts summary');
  await wait("$('.gw-readings button b')?.textContent.includes('Solace · Mira')");
  assert.equal(await read("$('.gw-readings button').dataset.k"), 'gw-pick-2-65');
  assert.equal(new Set(await read("Array.from(document.querySelectorAll('.gw-readings b'), b=>b.textContent)")).size, 3);
  assert.doesNotMatch(await read("$('.gw-readings').innerText"), /\b[01259]-\d+\b/);
  assert.equal(await read("!!$('.gw-readings button time')"),true);
  await shot('contacts');
  await tap('more-planets');
  const picked = await read("$('.gw-readings button').dataset.k.slice(8)");
  const label = await read("$('.gw-readings button b').textContent");
  assert.ok(!['2-51','2-52','2-60','2-61','2-65'].includes(picked));
  await tap('!.gw-readings button');
  await wait("!$('.gw-contacts').open && document.activeElement === $('[data-k=gw-scan]')");
  assert.equal(await read("$('.gw-lookup input').value"),'');
  assert.equal(await read("$('.gw-choice').textContent"),label);
  assert.equal(await read('scoutWorld.reads'),baseline,'browsing the roster triggered a network scan');
  await read("Object.assign(scoutWorld,{planetId:'"+picked+"',owner:'"+picked.replace(/^2-/,'1-')+"',height:506})");
  await tap('scan');
  await wait("location.pathname==='/watch/scout/"+picked+"' && $('.gw-summary')?.textContent.includes('506')");
  await go('/watch/scout/2-51');
  await wait("!!$('[data-k=gw-sentry]')");
  await tap('sentry');
  await wait("!!$('.gw-sentry.watching')");
  await read(`(() => {
    const key=Object.keys(localStorage).find(k=>k.startsWith('xyz.watch.v1:')&&k.endsWith(':guest'));
    localStorage.removeItem(key);
    dispatchEvent(new StorageEvent('storage',{key}));
  })()`);
  await wait("!$('.gw-sentry') && $('.gw-feedback').textContent.includes('Pin removed')");
  assert.equal(await read('scoutWorld.reads'),baseline+2,'a removed planet was checked');
  console.log('Watch · resumable leads, design, signal priority, owner boundaries and no automatic decision');
}
