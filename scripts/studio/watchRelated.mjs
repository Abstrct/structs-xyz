/* Two namesakes, one planet, two shipyards and two attack transactions.
 * Run npm run test:watch:related with Chrome. All events are synthetic. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline, crewFixture } from './watchBrief.mjs';
import { scoutFixture } from './watchScout.mjs';

// Batch two distinct attacks. The second belongs to the selected
// commander. Capture Copy link inside the profile without OS clipboard access.
const archiveHash = 'BEAD'.repeat(16);
const tx = JSON.parse(readFileSync(new URL('../fixtures/attack-tx.json', import.meta.url), 'utf8'));
const attack = tx.events.find(e => e.type === 'structs.structs.EventAttack');
const detail = JSON.parse(attack.attributes.find(a => a.key === 'eventAttackDetail').value);
tx.txhash = archiveHash;
tx.height = '6200';
tx.events = ['1-19','1-27'].map((id,i) => ({ type:attack.type, attributes:[
  { key:'eventAttackDetail', value:JSON.stringify({ ...detail, attackerPlayerId:id, attackerStructId:'5-' + (200 + i) }) },
] }));
function archive(record) {
  const fetchOther = window.fetch.bind(window);
  window.fetch = (r,opts) => new URL(r.url || r,location.href).pathname.endsWith('/txs/' + record.txhash) ?
    Promise.resolve(Response.json({ tx_response: record })) : fetchOther(r,opts);
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async text => { window.copied = text; }}});
}

function nearby() {
  const { add, send, roster } = crew;
  roster('1-35', 'Flint');
  add('1-9', 'explore', 6001, 82, '2-42');
  add('1-19', 'raid', 6002, 68, '2-42');
  send(6003, 23, 'EventProduction', { action: 'credited', creditedStep: 2,
    production: { playerId:'1-27', planetId:'2-42', kind:1, required:3 } });
  // Same place in text, but mining may be associated with today's home.
  add('1-35', 'mine', 6004, 19, '2-42');
  add('1-35', 'raid', 6005, 18, '2-44');
  add('1-35', 'raid', 6006, 26 * 60, '2-42');
  add('1-35', 'raid', 6007, -70, '2-42');
  add('1-35', 'raid', 6008, 15, '2-42', { replay: true });
  add('1-38', 'raid', 6010, 13, '2-42');
}

async function check(base, view) {
  const guest = () => openBrowser(view, {
    siteBase: base, reducedMotion: view.mobile,
    init: '(' + offline + ')();(' + scoutFixture + ')();(' + archive + ')(' + JSON.stringify(tx) + ');',
    flags: ['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  });
  let b = await guest();
  const read = expr => b.evaluate(`(() => {
    const $ = sel => document.querySelector(sel);
    const root = $('.gw-recap'), panel = $('.gw-briefing'), face = $('.gw-briefing .gw-face');
    const group = $('.gw-related'), peers = Array.from(document.querySelectorAll('.gw-related button'));
    const active = document.activeElement;
    const get = key => $('[data-k="gw-brief' + (key ? '-' + key : '') + '"]');
    const path = a => a?.href?.slice(${base.length});
    return (${expr});
  })()`);
  const wait = async (expr, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(55)) if (await read(expr)) return;
    throw Error(expr + ' on ' + await read(`JSON.stringify([location.pathname,root?.innerText,active?.dataset.k])`));
  };
  const tap = async el => {
    await wait(`!!${el}?.offsetWidth`);
    await read(`${el}.scrollIntoView({block:'center', behavior:'instant'})`);
    await sleep(90);
    const pt = await read(`(() => {
      const e=${el},r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      return r.width>=44 && r.height>=44 && e.contains(document.elementFromPoint(x,y)) && {x,y};
    })()`);
    assert.ok(pt, el + ' is not reachable');
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[pt] });
      await b.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
    } else for (const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent', { type,...pt, button:'left',clickCount:1 });
  };
  const layout = async label => {
    await read("root.scrollIntoView({block:'center',behavior:'instant'})");
    await sleep(210);
    const width = await read('innerWidth');
    const overflow = await read(`[$('.gw'),root,panel,group,...peers].filter(e=>e && e.scrollWidth>e.clientWidth+1).map(e=>e.className)`);
    assert.deepEqual(overflow, [], label + ' overflow at ' + width);
    if (process.env.STUDIO_WATCH_SHOTS)
      writeFileSync(process.env.STUDIO_WATCH_SHOTS + '/related-' + label + '-' + width + '.jpg', await b.shot('jpeg', 92));
  };
  const role = (key, block) => wait(`get('${key}')?.getAttribute('aria-pressed')==='true' && face?.querySelector('time')?.dataset.height==='${block}'`);
  const jump = async (index, key, block) => {
    await tap('peers[' + index + ']');
    await role(key, block);
    assert.ok(await read(`active===get('${key}')`), 'Station did not take focus');
    if (view.mobile) assert.equal(await read('panel.getAnimations({subtree:true}).length'), 0);
  };
  try {
    await b.send('Network.setBlockedURLs', { urls:['https://*','wss://*'] });
    await b.send('Page.navigate', { url:base + '/watch' });
    await wait(`!$('#boot') && !!$('.gw-post') && !!window.logKey && !!__structs.store.coreLoaded`, 30000);
    await b.evaluate('(' + crewFixture + ')("")');
    await b.evaluate('(' + nearby + ')()');
    const marks = await read('localStorage.getItem(logKey)');
    await tap("get('')");
    await role('scout', 6001);
    await wait('peers.length===2');
    const peerNames = await read('peers.map(e=>e.querySelector("span").textContent)');
    assert.equal(peerNames[0], 'Aster');
    assert.match(peerNames[1], /^Juno · Contact/);
    assert.doesNotMatch(await read('group.innerText'), /\b[01259]-\d+\b/);
    assert.match(await read('group.innerText'), /Also at (Helion|Vega’s world|an uncharted world)/i);
    await layout('planet');
    await jump(1, 'captain', 6002);
    assert.equal(await read('path(get("source"))'), '/planet/2-42');
    assert.match(await read('peers[0].textContent'), /Juno · Contact/);
    assert.notEqual(await read('peers[0].querySelector("span").textContent'), peerNames[1]);
    assert.doesNotMatch(await read("peers[0].getAttribute('aria-label')"), /\b1-\d+\b/);
    await jump(1, 'maker', 6003);
    assert.match(await read('face.textContent'), /Mining 2\/3/);
    await jump(0, 'scout', 6001);
    if (view.mobile) {
      await read(`crew.roster('1-27','OrionSurveyCorpsNorthernTerritoriesDepartmentOfRadio')`);
      await wait(`peers[0]?.textContent.includes('Orion')`);
      for (const [width,height] of [[320,400],[568,320],[390,844]]) {
        await b.send('Emulation.setDeviceMetricsOverride',{width,height,mobile:true,deviceScaleFactor:1});
        await wait('innerWidth===' + width);
        await layout('long');
      }
      await read("crew.roster('1-27','Aster')");
    }
    // A departure cannot transfer the action to a similar ID or nickname.
    await read("peers[1].focus(), crew.roster('1-19','Juno','0-3')");
    await wait("peers.length===1 && active===get('scout')");
    assert.doesNotMatch(await read('group.textContent'), /1-19|Flint/);
    // Departure removes the old observation. Only a new arrival or a
    // replay can bring it back after rejoining.
    await read("crew.roster('1-19','Juno'), crew.add('1-19','raid',6002,68,'2-42')");
    await wait('peers.length===2');
    await read("crew.add('1-19','raid',6002,68,'2-99')");
    await wait('peers.length===1');
    assert.doesNotMatch(await read('group.textContent'), /1-19/);

    await read(`(() => {
      const trade = (p,h,t,d,buy) => crew.send(h, 10-(h-6100), buy ? 'EventFleetDepotShipIn' : 'EventFleetDepotShipOut',
        { playerId:p, structId:'5-'+h, typeId:t, depotId:d });
      trade('1-35',6100,'10','12-6',true);
      trade('1-9',6101,'9','12-5',true);
      trade('1-19',6102,'10','12-5',false);
    })()`);
    await wait(`$('.gw-feed').textContent.includes('Ship sold')`);
    await tap("get('maker')");
    await role('maker',6102);
    assert.equal(await read('path(get("source"))'), '/economy/depot/12-5-hull-10');
    assert.match(await read('group.innerText'), /Also at the depot/i);
    assert.equal(await read('peers.length'), 1);
    await layout('yard');
    await jump(0,'maker',6101);
    assert.equal(await read('path(get("source"))'), '/economy/depot/12-5-hull-9');
    assert.match(await read('path(get("test"))'), /^\/watch\/maker\/[a-z]+-9$/);
    await tap("get('test')");
    await wait(`!!$('.gw-design h2')`);
    await read('history.back()');
    await role('maker',6101);
    await wait("active===get('test') && peers.length===1");
    await jump(0,'maker',6102);
    await read(`(() => {
      const hit = (id, hash) => crew.add(id,'attack',6200,2,'2-42',{hash:hash.repeat(16)});
      hit('1-9','0123'); hit('1-19','BEAD'); hit('1-27','bead');
    })()`);
    await wait(`$('.gw-feed').textContent.includes('Attack recorded')`);
    await tap("get('captain')");
    await wait(`group?.textContent.includes('Reported together') && peers.length===1`);
    assert.doesNotMatch(await read('group.textContent'), /1-9|battle|win|victory/i);
    const fight = '/combat/' + archiveHash;
    assert.equal(await read("path(get('source'))"), fight + '/by/1-19');
    await layout('fleet');
    await jump(0,'captain',6200);
    assert.match(await read('group.textContent'), /Reported together/);
    assert.equal(await read("path(get('source'))"), fight + '/by/1-27');
    await tap("get('source')");
    await wait("$('.dw-atk .dw-name')?.textContent === 'Aster'", 18000);
    await read(`$('.combat-detail [aria-label="Copy link"]').click()`);
    await wait('!!window.copied');
    const exact = await read('copied');
    assert.equal(exact, base + fight + '/event/1');
    await read('history.back()');
    await role('captain',6200);
    await wait("active === get('source') && face.textContent.includes('Aster')");
    await read(`crew.jump(24 * 60 + 120)`);
    await wait('!!root?.hidden && !group');
    assert.equal(await read('localStorage.getItem(logKey)'), marks);
    assert.equal(await read('scoutWorld.reads+scoutWorld.writes+__structs.txq.jobs.length'), 0);
    assert.deepEqual(b.problems, []);
    // A recipient has neither the sender’s roster nor its browser cache.
    await b.close();
    b = await guest();
    await b.send('Network.setBlockedURLs', { urls:['https://*','wss://*'] });
    await b.send('Page.navigate', { url:exact });
    await wait("$('.dw-atk .dw-name')?.textContent==='1-27'", 20000);
    await b.send('Page.navigate', { url:base + fight + '/by/1-404' });
    await wait("$('.combat-detail [role=status]')?.textContent.includes('1-404')", 20000);
    assert.equal(await read("!!$('.dw-atk')"), false, 'Unrelated attacker selected');
    assert.deepEqual(b.problems, []);
    console.log('Crew context · ' + view.w + ' · namesakes, three stations, departure, conflict, two hulls, Back, second attack, copied link, missing actor and expiry. Zero scans, orders or marks.');
  } finally { await b.close(); }
}

const site = await serveSite();
try {
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(site.base).hostname));
  await check(site.base, { w:390,h:844,mobile:true });
  await check(site.base, { w:1440,h:900 });
} finally { await site.close(); }
