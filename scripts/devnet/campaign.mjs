/* An opt-in write test on the disposable single-node chain from setup.sh.
 * Builds its own client with loopback endpoints and a fresh browser profile.
 * No user accounts, seed imports, injected transactions or public services. */
import assert from 'node:assert/strict';
import { openBrowser, serveSite, sleep } from '../studio/cdp.mjs';

const lcd = 'http://127.0.0.1:31317';
const rpc = 'http://127.0.0.1:36657';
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
  throw Error('Waiting for ' + expr + ' — ' + await read(`$('.lf-brief')?.innerText || $('.su-err')?.innerText || $('.fd')?.innerText`));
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
  await click('.su-arrival [data-act="next"]');
  await wait(`!!$('.lf-hud') && !!p?.planetId && !!p.fleet && !!p.planet`);
  if (process.argv.includes('--sortie')) {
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
    await click('.confirm-back .solid');
  };
  await submit('Review build');
  await done(9);
  // A newly built escort can be online already. Only activate a dark hull.
  const online = '[...p.structs.values()].some(s=>s.typeId === 9 && s.built && s.online)';
  await wait(`(${online}) || $('[data-k="depot:review"]')?.textContent === 'Activate'`, 240000);
  if (!(await read(online))) await submit('Activate');
  await wait(online);
  await action('depot:patrol');
  await wait(`!!$('.lf') && location.pathname.endsWith('/command/raid')`);
  console.log('Manufactured escort online and ready to patrol');
}
