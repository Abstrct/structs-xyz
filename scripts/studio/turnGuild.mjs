/** node scripts/studio/turnGuild.mjs
 * Build the actual game with the Watch inbox's fake joined room. Only the
 * private build can install the fixture. No keys, sign-ins or network writes. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline } from './watchBrief.mjs';
import { scoutFixture } from './watchScout.mjs';

function installLobby(comms, newRoom) {
  const { wallet, empire, txq } = window.__structs;
  const pilot = { playerId: '1-17', address: 'fixture', guildId: '0-3' };
  const me = '@1-17:chat.invalid', alias = '#guild:chat.invalid';
  const room = newRoom('!guild:chat.invalid', 'join');
  const sent = [];
  const test = window.lobby = { pilot, commander: pilot, comms, sent, room };
  Object.defineProperties(wallet, { active: { get: () => pilot }, unlocked: { value: true } });
  Object.defineProperty(empire, 'commander', { get: () => test.commander });
  txq.enqueue = () => { scoutWorld.writes++; throw Error('Unexpected order'); };
  Object.assign(comms, {
    state: 'live', session: { account: pilot.address, user_id: me, guildId: pilot.guildId, access_token: 'mock', expires_at: null },
    guildLobby: () => alias, roomByAlias: name => name === alias ? room : null,
    send: async (id, msg) => {
      sent.push({ id, msg });
      room.timeline.push({ ...msg, kind: 'text', id: '$' + sent.length, ts: Date.now(), sender: me });
      room.rev++;
      comms.emitChange(null);
    },
  });
}

async function play(base, view) {
  const b = await openBrowser(view, { siteBase: base,
    init: '(' + offline + ')();(' + scoutFixture + ')();',
    flags: ['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate('(() => {const $=q=>document.querySelector(q),turn=window.__structs?.screens().turn;return (' + expr + ');})()');
  const wait = async expr => {
    for (const end = Date.now() + 18000; Date.now() < end; await sleep(55)) {
      const v = await read(expr);
      if (v) return v;
    }
    throw Error('Waiting for ' + expr + '\n' + await read('document.body.innerText.slice(-800)') + '\n' + b.problems.join('\n'));
  };
  const tap = async selector => {
    const el = '$(' + JSON.stringify(selector) + ')';
    await wait(el + '?.offsetWidth && !' + el + '.disabled');
    await read(el + '.scrollIntoView({block:"center",behavior:"instant"})');
    const point = await wait('(() => {const e=' + el + ',r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return e.contains(document.elementFromPoint(x,y)) && {x,y}})()');
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[point] });
      await b.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
    } else for (const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent', { type, ...point, button:'left', clickCount:1 });
  };
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'ws://*', 'wss://*'] });
    const path = base + '/turn/riptide';
    const ready = "!$('#boot') && turn?.stage?.ready && !turn.busy && $('.turning')?.dataset.case === 'riptide'";
    await b.send('Page.navigate', { url: path });
    await wait(ready);
    await read('window.installLobby()');
    await tap('[data-order="0"]');
    await tap('.tp-share');
    const review = async () => {
      await tap('.tp-post');
      const text = await wait("$('.confirm-back')?.textContent");
      for (const part of ['Turning Point · Riptide', '1-17', '#guild:chat.invalid', '0-3', 'public', 'ending hidden'])
        assert.ok(text.includes(part), 'Missing disclosure ' + part);
      assert.equal(await read('lobby.sent.length'), 0);
    };
    for (const race of ['cancel','commander','session']) {
      await review();
      if (race === 'commander') await read("void (lobby.commander = { ...lobby.pilot, playerId:'1-18' })");
      // Replace the session even though its values are identical.
      if (race === 'session') await read('void (lobby.comms.session = { ...lobby.comms.session })');
      await tap(race === 'cancel' ? '.confirm-back .ghost' : '.confirm-back .danger');
      await wait("!$('.confirm-back') && !$('.tp-post').disabled");
      assert.deepEqual(await read('[lobby.sent.length,lobby.room.timeline.length]'), [0,0], race);
      await read('void (lobby.commander = lobby.pilot)');
    }
    await review();
    await tap('.confirm-back .danger');
    await wait("$('.tp-post')?.textContent === 'Posted' && $('.tp-post').disabled");
    const one = [{ id: '!guild:chat.invalid', msg: { msgtype: 'm.text', body: 'Guild Watch · Turning Point · Riptide\n' + path } }];
    assert.deepEqual(await read('lobby.sent'), one);
    await read("void __structs.navigate('/watch')");
    await tap('.gw-nav a[href$="/watch/inbox"]');
    await tap('.gw-turns summary');
    await wait("$('.gw-turns[open] a')?.offsetWidth");
    assert.equal(await read("document.querySelectorAll('.gw-turns a').length"), 1);
    assert.equal(await read("$('.gw-turns a').href"), path);
    await tap('.gw-turns a');
    await wait(ready);
    assert.equal(await read('location.href'), path);
    assert.equal(await read("$('.tp-commit').disabled && !$('.tp-original') && !turn.attempt"), true, 'Choice and outcome must stay hidden');
    // Link fragments must survive the inbox's stale-report check. Exercise
    // the actual encoder on a small encounter, then deliver a peer message.
    const peer = await read('window.peerChallenge()');
    assert.match(peer, /^T1\.R/);
    await read(`void lobby.room.timeline.push({ ...lobby.room.timeline[0], id:'$peer', sender:'@wing:chat.invalid',
      body: location.origin + '/turn#play=' + ${JSON.stringify(peer)} })`);
    await read("void __structs.navigate('/watch/inbox')");
    await tap('.gw-turns summary');
    await wait("document.querySelectorAll('.gw-turns[open] a').length === 2");
    await tap('.gw-turns a[href*="#play="]');
    await wait("turn?.stage?.ready && !turn.busy && $('.turning')?.dataset.case === 'custom'");
    assert.equal(await read('turn.t.code'), peer);
    assert.ok(await read("$('.tp-commit').disabled && !turn.attempt"));
    assert.deepEqual(await read('lobby.sent'), one);
    assert.equal(await read('scoutWorld.writes + __structs.txq.jobs.length'), 0);
    assert.deepEqual(b.problems, []);
    console.log(view.w, '· cancel and identity changes blocked. Reviewed drill and peer replay reopened through Handoffs.');
  } finally { await b.close(); }
}

// Scope the test hook to a temporary production bundle. Never attach it to
// a running server or modify the developer's dist directory.
const outDir = mkdtempSync(join(tmpdir(), 'xyz-turn-guild-'));
try {
  delete process.env.STUDIO_URL;
  process.env.STUDIO_DIST = outDir;
  await build({ logLevel: 'warn', build: { outDir, emptyOutDir: true },
    plugins: [{ name: 'turn-guild-fixture', transform(code, id) {
      if (!id.endsWith('/src/main.ts')) return;
      return code + '\nimport { newRoom } from "./chat/model";\nwindow.installLobby = () => (' + installLobby + ')(comms, newRoom);' +
        '\nimport { openTurn, turnFromReplay } from "./sim/turning";\nwindow.peerChallenge = () => turnFromReplay(openTurn("intercept").replay).code;';
    } }] });
  const site = await serveSite();
  try {
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(site.base).hostname));
    await play(site.base, { w:1440, h:900 });
    await play(site.base, { w:390, h:844, mobile:true });
  } finally { await site.close(); }
} finally { rmSync(outDir, { recursive:true, force:true }); }
