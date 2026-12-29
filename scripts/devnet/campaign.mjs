/* Opt-in campaigns on disposable chains. Use an isolated accelerated
 * world for multi-day play and the existing setup.sh node for short runs. */
import assert from 'node:assert/strict';
import { openBrowser, serveSite, sleep } from '../studio/cdp.mjs';
import { playShifts, privateShifts } from './shifts.mjs';

// Route the longer stories before opening any connection to setup.sh.
// A failed or incomplete private world must never select a shared node.
const args=process.argv.slice(2);
assert.ok(args.every(arg=>['--week','--crossing','--helion','--skirmish','--sortie'].includes(arg)),
  'Unknown campaign option');
if (args.includes('--week') || args.includes('--crossing')) {
  const story=args.filter(s=>s!=='--helion');
  assert.equal(story.length,1,'Choose --week or --crossing');
  await privateShifts(story[0]);
} else {
  await campaign();
}

async function campaign() {
  const lcd = 'http://127.0.0.1:31317';
  const rpc = 'http://127.0.0.1:36657';
  const helion = process.argv.includes('--helion');
  const skirmish = process.argv.includes('--skirmish');
  assert.ok(!skirmish || helion, 'Skirmish requires the Helion bridge.');
  assert.ok(!(helion && process.argv.includes('--sortie')), 'Choose one campaign per fresh browser.');
  const json = async url => (await fetch(url, { redirect: 'error' })).json();
  assert.equal((await json(rpc + '/status')).result.node_info.network, 'structs-devnet-1');
  assert.equal((await json(lcd + '/structs/guild/0-1')).Guild.endpoint, 'http://127.0.0.1:31318/guild.json');
  assert.equal((await json('http://127.0.0.1:31318/guild.json')).guild.name, 'Devnet Guild');
  delete process.env.STUDIO_DIST;
  delete process.env.STUDIO_URL;
  Object.assign(process.env, { VITE_GRASS_URL: 'off', VITE_DEFAULT_GUILD: '0-1', VITE_LCD_URL: lcd,
    VITE_RPC_URL: rpc, VITE_RPC_WS_URL: 'ws://127.0.0.1:36657/websocket' });
  const site = await serveSite();
  const b = await openBrowser({ w: 390, h: 844, mobile: true }, { siteBase: site.base,
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate(`(() => {const $=s=>document.querySelector(s), a=window.__structs, p=a?.empire.commander;return (${expr});})()`);
  const click = async sel => {
    await wait(`!!$(${JSON.stringify(sel)}) && !$(${JSON.stringify(sel)}).disabled`);
    await read(`$(${JSON.stringify(sel)}).click()`);
  };
  let last = '';
  async function wait(expr, ms = 60000) {
    const end = Date.now() + ms;
    do {
      const state = await read(`JSON.stringify([$('.lf h1')?.innerText || $('.su h1')?.innerText, $('.su-err')?.innerText, p?.playerId, p?.planetId, p?.ore, String(p?.alpha),a?.txq.jobs.slice(-2).map(j=>[j.label,j.status,j.height,j.error])])`);
      if (state !== last) { console.log(state); last = state; }
      if (await read(expr)) return;
      await sleep(400);
    } while (Date.now() < end);
    throw Error('Waiting for ' + expr + ' — ' + await read(`$('.hf-hud')?.innerText || $('.hl-dock')?.innerText || $('.lf-brief')?.innerText || $('.su-err')?.innerText || $('.fd')?.innerText`));
  }
  const next = '.su [data-act="next"]';
  const action = k => click('[data-k="' + k + '"]');
  const build = id => click('[data-k^="build-"][data-k$="-' + id + '"]');
  const done = type => wait(`a.txq.jobs.some(j=>j.status==='success' && j.msgs.some(m=>m.typeUrl.endsWith('.MsgStructBuildInitiate') && Number(m.value.structTypeId)===${type}))`);
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await b.send('Page.navigate', { url: site.base + '/lobby' });
    await wait(`!!$('.su-droid') && !$('#boot')`);
    await click('[aria-label="Next head"]');
    await click(next);
    await read(`($('.su-input').value='Nova'+Date.now().toString().slice(-6), $('.su-input').dispatchEvent(new Event('input')))`);
    await click(next);
    await click('button.su-guild[data-id="0-1"]');
    await click(next);
    await click('[data-act="launch"]');
    await click(helion ? '.su-arrival [data-act="bridge"]' : '.su-arrival [data-act="next"]');
    await wait(`!!$('${helion ? '.voyage[data-mode=command] [data-k=play-build]' : '.lf-hud'}') && !!p?.planetId && !!p.fleet && !!p.planet`);
    if (skirmish) { await nameHomeworld(); await helionRaid(); }
    else if (helion) await playShifts({read,until:wait,press:action,query:path=>json(lcd+'/structs/'+path)});
    else if (process.argv.includes('--sortie')) {
      // Aim for the local validator, or the empty home left by the last
      // disposable pilot. Both are outside the list of rival ore holders.
      const worlds = (await json(lcd + '/structs/planet')).Planet;
      const fleets = (await json(lcd + '/structs/fleet')).Fleet;
      const home = worlds.find(w => !w.locationListStart && (w.owner === '1-1' ||
        fleets.some(f => f.owner === w.owner && f.status === 'away')))?.id;
      assert.match(home || '', /^2-\d+$/);
      await action('track:raid');
      await action('scout');
      await wait(`!!$('.tg-tools input:enabled')`);
      await read(`($('.tg-tools input').value='${home}', $('.tg-tools input').dispatchEvent(new Event('input')))`);
      await click('.tg-lookup');
      await wait(`$('.tg-review')?.textContent==='Review raid'`);
      await click('.tg-review');
      await wait(`$('.confirm-back')?.innerText.includes('belongs to your guild')`);
      await click('.confirm-back .danger');
      await wait(`p.fleet.status==='away' && p.fleet.locationId==='${home}' && !a.txq.active.some(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgFleetMove')))`);
      assert.equal(await read(`a.txq.jobs.filter(j=>j.status==='success' && j.msgs.some(m=>m.typeUrl.endsWith('.MsgFleetMove'))).length`), 1);
      console.log('Fleet arrived at local planet ' + home);
    } else await industry();
    assert.deepEqual(b.problems, []);
  } finally {
    await b.close();
    await site.close();
  }

  async function namesOnly() {
    assert.doesNotMatch(await read("$('.voyage').innerText"),
    /\b\d+-\d+\b|\bslot\s*\d+\b/i,'Technical IDs must stay out of the player’s view');
  }

  // Publishing is optional. Opening the chart, entering a name or pressing
  // Enter must never publish it. Closing leaves the world unchanged.
  async function nameHomeworld() {
    const here=await read('p.planetId');
    const world=async()=> (await json(lcd+'/structs/planet/'+here)).Planet;
    const jobs="a.txq.jobs.filter(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgPlanetUpdateName')))";
    const type=async name=>read(`(()=>{const el=$('[aria-label="World name"]');el.value=${JSON.stringify(name)};el.dispatchEvent(new Event('input'));el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))})()`);
    await wait("!a.txq.active.length && !!$('[data-k=world-name]')");
    await action('world-name');
    await wait("!!$('[aria-label=\"World name\"]')");
    await type('2-346');
    assert.ok(await read("$('[data-k=publish-name]').disabled"));
    await type('Beacon Cove');
    assert.equal(await read(jobs+'.length'),0);
    await action('Close');
    assert.equal(await read(jobs+'.length'),0);
    await action('Bridge menu');
    await action('edit-world');
    await wait("!!$('[aria-label=\"World name\"]')");
    await type('Beacon Cove');
    await action('publish-name');
    await wait(jobs+".length===1 && "+jobs+"[0].status==='success' && !$('.hl-curtain')");
    await wait("$('[data-k=world-name]')?.innerText==='Beacon Cove'");
    assert.equal((await world()).name,'Beacon Cove');
    await action('world-name');
    await wait("!!$('[data-k=publish-name]')?.disabled");
    await action('Close');
    await namesOnly();
    await action('tab-now');
    console.log('Beacon Cove published once and confirmed by the node.');
  }

  // Both pilots start with a flagship in the same layer. Rill is a separate
  // local player with no guild. Use the chart and battle itself for every order.
  async function helionRaid() {
    const worlds=(await json(lcd+'/structs/planet')).Planet;
    const target=worlds.find(w=>w.name==='Rill' && !w.locationListStart);
    assert.ok(target,'Prepare a disposable chain with RIVAL_WORLD=1');
    const [home,fleet,ship,guild]=await read('[p.planetId,p.fleetId,p.fleet.commandStruct,p.guildId]');
    const foe=(await json(lcd+'/structs/player/'+target.owner)).Player;
    assert.notEqual(target.id,home);
    assert.notEqual(foe.guildId,guild,'Never attack a crew member');
    const enemy=(await json(lcd+'/structs/fleet/'+foe.fleetId)).Fleet;
    const defender=enemy.commandStruct;
    assert.match(defender,/^5-\d+$/);
    const hull=async id=>json(lcd+'/structs/struct/'+id);
    const old=await hull(defender);
    assert.equal(old.Struct.operatingAmbit,(await hull(ship)).Struct.operatingAmbit);
    const moves="a.txq.jobs.filter(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgFleetMove')) && j.status==='success')";
    await wait("!a.txq.active.length && p.structs.get(p.fleet.commandStruct)?.online");
    await action('play-raid');
    await action('chart');
    await wait("!!$('.hl-drawer input')");
    await read("(()=>{const el=$('.hl-drawer input');el.value='Vela';el.dispatchEvent(new Event('input'))})()");
    await action('scan-'+target.id);
    await wait("!!$('[data-k=review-launch]:enabled')");
    assert.match(await read("$('.voyage').innerText"),/Rill/i);
    await namesOnly();
    await action('review-launch');
    await wait(`p.fleet.status==='away' && p.fleet.locationId===${JSON.stringify(target.id)} && ${moves}.length===1`);
    await wait("!!$('.voyage[data-field=raid] .hr-strip')");
    const here=async()=> (await json(lcd+'/structs/fleet/'+fleet)).Fleet.locationId;
    assert.equal(await here(),target.id);
    await namesOnly();
    console.log('Followed the flagship to Rill.');
    await action('pin-'+ship);
    await action('pin-'+defender);
    await wait("!!$('[data-k=commit-fire]:enabled')");
    await namesOnly();
    await action('commit-fire');
    const fired="a.txq.jobs.filter(j=>j.msgs.some(m=>m.typeUrl.endsWith('.MsgStructAttack')))";
    await wait(fired+".some(j=>j.status==='success')");
    assert.equal(await read(fired+'.length'),1);
    const after=await hull(defender);
    assert.ok(Number(after.structAttributes.health)<Number(old.structAttributes.health),'The node must confirm damage');
    console.log('Confirmed a single hit over the defending world.');
    await wait("!!$('[data-k=return]:enabled') || !!$('[data-k=field-back]:enabled')");
    if (!await read("!!$('[data-k=return]:enabled')")) await action('field-back');
    await action('return');
    await click('.confirm-back .btn:not(.ghost)');
    await wait(`p.fleet.status==='onStation' && p.fleet.locationId===p.planetId && ${moves}.length===2 &&
      !$('.voyage[data-field=raid]')`);
    assert.equal(await here(),home);
    assert.equal(await read('location.pathname'),'/live');
    await namesOnly();
    console.log('Recalled the same fleet. Home confirmed by the node.');
  }

  async function industry() {
    await action('track:mine');
    if (await read(`$('.lf h1')?.innerText.toLowerCase().includes('wake')`)) await click('.lf-actions [data-k^="on-"]');
    await action('preview-14');
    await build(14);
    await done(14);
    await action('track:refine');
    await action('preview-15');
    await build(15);
    await done(15);
    // Use the step the network offers, including on a day boundary. Stop on
    // confirmed inventory changes, never on a local animation or queue label.
    const produce = async (track, enough) => {
      await action('track:' + track);
      const start = Date.now();
      const on = '.lf-actions [data-k^="on-"]';
      while (!(await read(enough)) && Date.now() - start < 600000) {
        await wait(`(${enough}) || !!$('${on}')`, 360000);
        if (await read(enough)) break;
        const next = await read('p.day.deadline * 1000 - a.live.now()');
        if (next < 5000) { await sleep(1000); continue; }
        await click(on);
        await sleep(1500);
      }
      assert.ok(await read(enough), 'No ' + track + ' output');
      console.log(track + ' output confirmed');
    };
    await produce('mine', 'p.ore === 1');
    await produce('refine', 'p.alpha > 0n && !p.ore');
    await action('track:depot');
    await action('go:/economy/depot');
    await action('depot:group:land');
    await action('depot:ship:9');
    const submit = async expected => {
      await wait(`$('[data-k="depot:review"]')?.textContent === '${expected}'`, 180000);
      await action('depot:review');
    };
    await submit('Build Tank');
    await done(9);
    // A newly built escort can be online already. Only activate a dark hull.
    const online = '[...p.structs.values()].some(s=>s.typeId === 9 && s.built && s.online)';
    await wait(`(${online}) || $('[data-k="depot:review"]')?.textContent === 'Activate Tank'`, 240000);
    if (!(await read(online))) await submit('Activate Tank');
    await wait(online);
    await action('depot:patrol');
    await wait(`!!$('.lf') && location.pathname.endsWith('/command/raid')`);
    console.log('Manufactured escort online and ready to patrol');
  }
}
