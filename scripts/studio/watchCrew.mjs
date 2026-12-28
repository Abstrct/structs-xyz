/* Switch the Watch browser fixture from a guest to a locked commander.
 * Exercise the actual empire reader and never provide any signing key. */
import assert from 'node:assert/strict';

export function installCrew() {
  const { wallet, txq } = window.__structs;
  const a = { label: 'Crew', playerId: '1-17', address: 'fixture', index: 0 };
  const home = window.homeFixture = { ore: 7, visitors: 1, powered: true, enrolled: true, guild: '0-3' };
  const fleet = { id: '9-17', owner: a.playerId, status: 'onStation', locationId: '2-17', commandStruct: '5-17',
    space: ['5-17'], air: [], land: ['5-18'], water: [] };
  const fallback = window.fetch.bind(window);
  window.fetch = async (r, opts) => {
    if ((opts?.method || r.method || 'GET') !== 'GET') return fallback(r, opts);
    const path = new URL(r.url || r, location.href).pathname;
    if (path === '/structs/player/1-17') return Response.json({
      Player: { id: a.playerId, primaryAddress: a.address, name: a.label, planetId: '2-17', fleetId: fleet.id, guildId: home.guild },
      gridAttributes: { ore: String(home.ore), capacity: home.capacity ?? (home.powered ? '2000000' : '0'), load: '120000' },
    });
    if (path === '/structs/planet/2-17') return Response.json({ Planet: {
      owner: a.playerId, id: '2-17', status: 'active', locationListStart: home.visitors ? '9-23' : '',
      locationListCount: String(home.visitors), space: [], air: [], land: [], water: [],
    } });
    if (path === '/structs/fleet/9-17') return Response.json({ Fleet: fleet });
    const [id, type] = path.endsWith('/5-17') ? ['5-17', '1'] : ['5-18', '10'];
    if (path === '/structs/struct/' + id) return Response.json({
      Struct: { type, id, owner: a.playerId, locationType: 'fleet', locationId: fleet.id,
        slot: '0', operatingAmbit: type === '1' ? 'space' : 'land' },
      structAttributes: { status:'7', isBuilt:true, health:'3', isOnline:true },
    });
    return fallback(r, opts);
  };
  Object.defineProperties(wallet, {
    accounts: { get: () => home.enrolled ? [a, { ...a, playerId: '1-18', address: 'fixture-alt', index: 1 }] : [] },
    unlocked: { value: false }, state: { get: () => home.enrolled ? 'locked' : 'empty' },
  });
  txq.enqueue = () => { scoutWorld.writes++; throw Error('No transactions in this profile'); };
  wallet.emit();
}

export async function checkCrew({ b, wait, tap, go, read, shot }) {
  await go('/watch/captain');
  await wait("!!$('.gw-body.captain .gw-summary')");
  await b.evaluate('(' + installCrew + ')()');
  await wait("!!__structs.empire.commander?.structs.get('5-18') && !!$('.gw-intro')");
  assert.equal(await read("!!$('.gw-summary')"), false, 'guest pins carried over into a player journal');
  await read("(() => { const el=$('.gw-lookup input'); el.value='2-42'; el.dispatchEvent(new Event('input')); Object.assign(scoutWorld,{away:false,visitors:0,layer:'air',guildId:'0-3'}); })()");
  await tap('scan');
  await wait("!!$('.gw-friendly:not([hidden])')");
  await tap('assess');
  await wait("$('.gw-body').textContent.includes('7 ore exposed') && $('.gw-body').textContent.includes('Visitors at home')");
  assert.ok(await read("$('.gw-body').textContent.includes('1 escort can hit Air')"));
  await shot('commander');
  // Override only the queue's read view. No fake job is ever enqueued, saved
  // or made available to the transaction worker.
  await read(`(() => {
    const q = __structs.txq;
    window.pendingFleet = playerId => {
      if (!playerId) delete q.active;
      else Object.defineProperty(q, 'active', { configurable:true, value:[{
        playerId, status:'pending', label:'Fixture', msgs:[{typeUrl:'/structs.structs.MsgFleetMove',value:{}}]
      }] });
      q.emitLocal();
    };
    window.crewPins = (fn, notify=true) => {
      const key = Object.keys(localStorage).find(k=>k.startsWith('xyz.watch.v1:')&&k.endsWith(':1-17'));
      const book = JSON.parse(localStorage.getItem(key));
      fn(book.sightings);
      localStorage.setItem(key,JSON.stringify(book));
      if (notify) window.dispatchEvent(new StorageEvent('storage',{key}));
    };
    window.crewHidden = hidden => {
      if (hidden) Object.defineProperty(document,'hidden',{configurable:true,value:true});
      else delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    pendingFleet('1-18');
  })()`);
  assert.equal(await read("$('[data-k=gw-review]').disabled"), false, 'another commander locked this review');
  await read("pendingFleet('1-17')");
  await wait("$('[data-k=gw-review]').disabled && $('.gw-results').textContent.includes('already in your orders')");
  await read("(() => {crewHidden(true);pendingFleet();crewHidden(false)})()");
  await wait("!$('[data-k=gw-review]').disabled && !$('.gw-results').textContent.includes('already in your orders')");
  // A save from the planner itself produces no storage event in this tab.
  await tap('review');
  await wait("!!$('.targets-back .tg-world')");
  await read(`(() => {
    crewPins(rows => { rows[0].target.ore++; }, false);
    $('.targets-back [aria-label="Close raid planner"]').click();
  })()`);
  await wait("!$('.targets-back') && !$('[data-k=gw-review]') && $('.gw-feedback').textContent.includes('Check again')");
  await tap('scan');
  await wait("!!$('[data-k=gw-review]')");
  await tap('review');
  await wait("!!$('.targets-back')");
  await read("(() => {crewHidden(true);crewPins(rows => {rows.length=0});crewHidden(false)})()");
  await wait("!$('.targets-back') && !$('.gw-summary') && !$('[data-k=gw-save-review]')");
  await tap('scan');
  await wait("!!$('[data-k=gw-assess]') && !!$('[data-k=gw-review]')");
  await tap('assess');
  await read("(() => { Object.assign(homeFixture,{ore:0,visitors:0,powered:false,guild:'0-6'}); return __structs.empire.refresh('1-17'); })()");
  await wait("$('.gw-body').textContent.includes('Restore power') && !$('.gw-friendly:not([hidden])')");
  assert.equal(await read("$('.gw-body').textContent.includes('7 ore exposed') || $('.gw-body').textContent.includes('Visitors at home')"), false);
  await tap('save-hold');
  await wait("!!$('.gw-save [data-k=gw-copy]')");
  await wait("$('.gw-last').textContent.includes('Hold position')");
  // Continue the same commander's hold at the scout desk. An explicit
  // two-scan attachment is optional even after opening its preview.
  const before = await read('scoutWorld.reads');
  await tap('!.gw-save a[href$="/watch/scout/2-42"]');
  await wait("$('.gw-results')?.textContent.includes('answer the hold')");
  assert.equal(await read('scoutWorld.reads'),before);
  await read('scoutWorld.height++');
  await tap('scan');
  await wait("$('.gw-after')?.textContent.includes('Local hold') && !!$('[data-k=gw-include]')");
  await tap('!.gw-save .gw-both summary');
  await wait("$('.gw-save .gw-both tbody')?.children.length===17");
  assert.equal(await read("$('[data-k=gw-include]').getAttribute('aria-pressed')"),'false');
  await tap('save-scout');
  await wait("!!$('.gw-save [data-k=gw-copy]')");
  assert.deepEqual(await read(`(() => {
    const key = Object.keys(localStorage).find(k=>k.startsWith('xyz.watch.v1:')&&k.endsWith(':1-17'));
    const book = JSON.parse(localStorage.getItem(key));
    return book.reports.slice(0,2).map(b=>[b.role,!!b.prior]);
  })()`), [['scout',false],['captain',false]]);
  assert.equal(await read('scoutWorld.reads'),before+2);
  await go('/watch/maker/2-42');
  // Another tab can see the flagship cloak first. Race the storage event
  // at each action to check the click itself drops the old target.
  for (const selector of ['[data-k=gw-save-maker]', '.gw-design a[href^="/sim/"]', '.gw-design a[href^="/economy/depot/"]']) {
    await tap('hull-10');
    await wait("!!$('.gw-design h2') && $('.gw-design h2').textContent === 'SAM Launcher'");
    const counts = await read(`(() => {
      const key=Object.keys(localStorage).find(k=>k.startsWith('xyz.watch.v1:')&&k.endsWith(':1-17'));
      const before=JSON.parse(localStorage.getItem(key)).reports;
      const btn=$(${JSON.stringify(selector)});
      btn.focus();
      crewPins(rows=>{rows[0].target.hidden=true;},false);
      btn.click();
      return [before,JSON.parse(localStorage.getItem(key)).reports];
    })()`);
    assert.deepEqual(counts[1],counts[0]);
    await wait("$('.gw-feedback')?.textContent.includes('Pin updated') && !$('.gw-design h2') && !$('[data-k=gw-hull-10]')");
    assert.equal(await read("location.pathname.endsWith('/watch/maker/2-42') && document.activeElement === $('.gw-feedback a')"), true);
    await read("crewPins(rows=>{rows[0].target.hidden=false;})");
    await wait("!!$('[data-k=gw-hull-10]')");
  }
  await read("(() => {crewHidden(true);crewPins(rows=>{window.savedPins=rows.splice(0)});crewHidden(false)})()");
  await wait("$('.gw-feedback')?.textContent.includes('Pin removed') && !$('.gw-friendly')");
  await read('crewPins(rows=>rows.push(...savedPins))');
  await wait("!!$('.gw-friendly')");
  assert.equal(await read('scoutWorld.reads'),before+2,'yard revalidation polled the network');
  await tap('!.gw-hulls button');
  await wait("$('.gw-power summary').textContent.includes('deficit')");
  await read("(() => { homeFixture.capacity='120000'; return __structs.empire.refresh('1-17'); })()");
  await wait("$('.gw-power summary').textContent.includes('Grid · 0 mW · 0/')");
  assert.ok(await read("$('.gw-projection').textContent.includes('short') && $('[data-k=gw-economize]').hidden"));
  await read("(() => { delete homeFixture.capacity; return __structs.empire.refresh('1-17'); })()");
  await wait("$('.gw-power summary').textContent.includes('deficit')");
  // Change the active wallet index without an emit, then act before the
  // browser delivers the second tab's storage event.
  await read(`(() => {
    localStorage.setItem('structs.wallet.active', '1');
    $('[data-k=gw-save-maker]').click();
  })()`);
  await wait("!!$('.gw-hulls') && !$('.gw-design h2') && !$('.gw-pins a')");
  assert.equal(await read("Object.keys(localStorage).some(k=>k.startsWith('xyz.watch.v1:')&&k.endsWith(':1-18'))"), false);
  await read(`(() => {
    localStorage.setItem('structs.wallet.active', '0');
    window.dispatchEvent(new StorageEvent('storage', {key:'structs.wallet.active'}));
  })()`);
  await wait("!!$('.gw-pins a[href$=\"2-42\"]')");
  await go('/watch/captain/2-42');
  await tap('scan');
  await wait("!!$('[data-k=gw-save-hold]')");
  await read("crewPins(rows => {rows[0].height++})");
  await wait("!$('[data-k=gw-save-hold]') && $('.gw-feedback').textContent.includes('Check again')");
  // The now unverified cached summary must also follow removal.
  await read("crewPins(rows => {rows.length=0})");
  await wait("!$('.gw-summary') && !$('.gw-last')");
  await read("(() => { homeFixture.enrolled=false; __structs.wallet.emit() })()");
  await wait("!!$('.gw-body.captain .gw-summary') && !$('.gw-save [data-k=gw-copy]')");
  assert.ok(await read("$('.gw-summary').textContent.includes('Orbit full')"),'guest watch lost its own observation');
  await go('/watch/scout');
  await wait("!!$('.gw-body.scout .gw-summary')");
  await read('scoutWorld.height=200');
  await tap('scan');
  await wait("$('.gw-feedback').textContent.includes('predates your last scan')");
  assert.ok(await read("$('.gw-summary').textContent.includes('Orbit full')"), 'outdated network overwrote a newer scan');
  await read(`(() => {
    Object.assign(scoutWorld, { height: 500, name: '星'.repeat(94) });
    window.keepSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k,v) {
      if (k.startsWith('xyz.watch.v1:')) throw new DOMException('Storage full','QuotaExceededError');
      keepSet.call(this,k,v);
    };
  })()`);
  await tap('scan');
  await wait("$('.gw-pins').textContent.includes('this tab only')");
  await shot('storage');
  await tap('save-scout');
  await wait("$('.gw-save').textContent.includes('this tab only')");
  await go('/watch/inbox');
  await wait("document.querySelectorAll('details.gw-entry').length===4 && $('.gw-split').textContent.includes('this tab only')");
  await tap('!details.gw-entry summary');
  await tap('remove');
  await wait("document.querySelectorAll('details.gw-entry').length===3 && document.activeElement.matches('summary')");
  await read('Storage.prototype.setItem=keepSet');
  await go('/watch/scout');
  await wait("$('.gw-summary')?.textContent.includes('500')");
  await read('scoutWorld.height=501');
  await tap('scan');
  await wait("$('.gw-summary')?.textContent.includes('501') && !$('.gw-pins .gw-caution')");
  assert.equal(await read('scoutWorld.writes + __structs.txq.jobs.length'), 0);
  console.log('Watch · guest to player and back, guild and power changes, home ore and visitors, stale tip, quota recovery, no writes');
}
