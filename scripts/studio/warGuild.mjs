/** Offline Guild Campaigns round trip. Test-only joined Matrix room, no
 * account keys. Install the hook only in a temporary production build. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tsImport } from 'tsx/esm/api';
import { build } from 'vite';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline } from './watchBrief.mjs';
import { scoutFixture } from './watchScout.mjs';

const { decodeOp, encodeOp, libraryKey } = await tsImport('../../src/game/campaign.ts', import.meta.url);

function installLobby(comms, newRoom) {
  const { wallet, empire, txq } = window.__structs;
  const pilot = { playerId: '1-17', address: 'fixture', guildId: '0-3' };
  const me = '@1-17:chat.invalid', alias = '#guild:chat.invalid';
  const room = newRoom('!guild:chat.invalid', 'join');
  const test = window.lobby = { pilot, commander: pilot, comms, sent: [], room };
  Object.defineProperties(wallet, { active: { get: () => pilot }, unlocked: { value: true } });
  Object.defineProperty(empire, 'commander', { get: () => test.commander });
  txq.enqueue = () => { scoutWorld.writes++; throw Error('Unexpected order'); };
  test.receive = (body, extra = {}) => {
    room.timeline.push({ kind: 'text', msgtype: 'm.text', body, sender: '@astrid:chat.invalid',
      id: '$' + room.timeline.length, ts: Date.now(), ...extra });
    room.rev++;
    comms.emitChange(null);
  };
  Object.assign(comms, {
    state: 'live', session: { account: pilot.address, user_id: me, guildId: pilot.guildId, access_token: 'mock', expires_at: null },
    guildLobby: () => alias, roomByAlias: name => name === alias ? room : null,
    send: async (id, msg) => {
      test.sent.push({ id, msg });
      test.receive(msg.body, { sender: me });
    },
  });
}

async function play(base, view) {
  const b = await openBrowser(view, { siteBase: base,
    init: '(' + offline + ')();(' + scoutFixture + ')();',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate('(() => {const $=q=>document.querySelector(q), incoming=[...document.querySelectorAll(".wt-incoming")];return (' + expr + ');})()');
  const wait = async expr => {
    for (const end = Date.now() + 24000; Date.now() < end; await sleep(60)) {
      const value = await read(expr);
      if (value) return value;
    }
    throw Error('Waiting for ' + expr + '\n' + await read('document.body.innerText.slice(-1000)') + '\n' + b.problems.join('\n'));
  };
  const tap = async selector => {
    const el = selector.startsWith('.') ? '$(' + JSON.stringify(selector) + ')' : selector;
    await wait(el + '?.offsetWidth && !' + el + '.disabled');
    await read(el + '.scrollIntoView({block:"center",behavior:"instant"})');
    const pt = await wait('(() => {const e=' + el + ',r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return e.contains(document.elementFromPoint(x,y)) && {x,y}})()');
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[pt] });
      await b.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
    } else for (const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent', { type, ...pt, button:'left', clickCount:1 });
  };
  async function dismiss() {
    if (!await read("!!$('.wt-dialog')")) return;
    for (const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape' });
    await wait("!$('.wt-dialog')");
  }
  const saved = () => read('Object.keys(localStorage).filter(k=>k.startsWith(' + JSON.stringify(libraryKey('')) + ')).map(k=>localStorage.getItem(k))');
  const receive = (body, extra) => read('lobby.receive(' + JSON.stringify(body) + ',' + JSON.stringify(extra) + ')');
  const share = async () => {
    await tap('.wt-share');
    const url = await wait("$('.wt-dialog .wt-url')?.value");
    assert.equal(url.split('#')[0], base + '/war');
    const op = decodeOp(new URL(url).hash);
    assert.ok(op, 'Share link must open on the same build');
    return { op, url };
  };
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'ws://*', 'wss://*'] });
    await b.send('Page.navigate', { url: base + '/galaxy' });
    await wait("!$('#boot') && !!window.__structs?.screens().galaxy");
    await read("window.installLobby(), void __structs.navigate('/war')");
    await wait("$('.war')?.offsetWidth");
    const { op, url } = await share();
    const review = async () => {
      await tap('.wt-post');
      const text = await wait("$('.confirm-back')?.textContent");
      for (const part of [op.title, '1-17', '#guild:chat.invalid', '0-3', 'public'])
        assert.ok(text.includes(part), 'Missing disclosure ' + part);
      assert.equal(await read('lobby.sent.length'), 0);
    };
    for (const race of ['cancel','commander','session','room']) {
      await review();
      if (race === 'commander') await read("void (lobby.commander = { ...lobby.pilot, playerId:'1-18' })");
      if (race === 'session') await read('void (lobby.comms.session = { ...lobby.comms.session })');
      if (race === 'room') await read("void (lobby.room.membership = 'leave')");
      await tap(race === 'cancel' ? '.confirm-back .ghost' : '.confirm-back .btn:not(.ghost)');
      await read("lobby.commander = lobby.pilot, lobby.room.membership = 'join'");
      await wait("!$('.confirm-back') && !$('.wt-post').disabled");
      assert.deepEqual(await read('[lobby.sent.length,lobby.room.timeline.length]'), [0,0], race);
    }
    await review();
    await tap('.confirm-back .btn:not(.ghost)');
    await wait('lobby.sent.length === 1');
    const one = [{ id: '!guild:chat.invalid', msg: { msgtype: 'm.text', body: 'Guild Watch · War Table · ' + op.title + '\n' + url } }];
    assert.deepEqual(await read('lobby.sent'), one);
    await dismiss();

    // Open a peer proposal from the room. Neither receiving the message
    // nor reading its preview may write the proposal to the player's library.
    const before = await saved();
    const peer = { ...op, id: 'astrid', title: 'Étoile polaire' };
    const peerUrl = base + '/war' + encodeOp(peer);
    const unwanted = { ...peer, id: 'forged', title: 'Ignore this snapshot' };
    const badUrl = base + '/war' + encodeOp(unwanted);
    await receive(badUrl, { pending: true });
    await receive(badUrl, { failed: true });
    await receive(badUrl, { html: '<b>Unrelated HTML</b>' });
    await receive(badUrl, { replyTo: '$456' });
    await receive(badUrl.replace(base, 'https://example.invalid'));
    await receive(badUrl + '?extra');
    await receive(peerUrl);
    await tap('.wt-library');
    const proposal = 'incoming.find(e=>e.textContent.includes(' + JSON.stringify(peer.title) + '))';
    await wait(proposal + '?.offsetWidth');
    assert.match(await read(proposal + '.textContent'), /astrid/i);
    assert.equal(await read('incoming.some(e=>e.textContent.includes("Ignore this snapshot"))'), false);
    // Redaction between viewing the card and opening it must invalidate it.
    await read('void lobby.room.timeline.pop()');
    await tap(proposal);
    await wait('!(' + proposal + ')');
    assert.equal(await read("!!$('.wt-follow')"), false);
    await dismiss();
    await receive(peerUrl, { edited: true });
    await tap('.wt-library');
    await wait(proposal + '?.offsetWidth');
    assert.match(await read(proposal + '.textContent'), /edited/i);
    await tap(proposal);
    await wait("$('.wt-follow')?.offsetWidth");
    assert.deepEqual(await saved(), before);
    await tap('.wt-follow');
    await wait("!$('.wt-dialog')");
    assert.notDeepEqual(await saved(), before);
    assert.deepEqual((await share()).op, peer);
    await dismiss();

    // A titled follow-up from the same player should merge only after
    // review. The peer cannot unilaterally close the local campaign.
    const addition = { id: 'new-observation', at: Date.now(), author: 'Astrid', role: 'scout', world: peer.world, note: 'Fleet in orbit' };
    const next = { ...peer, entries: [...peer.entries, addition], closed: true };
    const followup = 'Guild Watch · War Table · ' + peer.title + '\n' + base + '/war' + encodeOp(next);
    const prior = await saved();
    await receive(followup);
    await tap('.wt-library');
    await tap(proposal);
    await wait("$('.wt-follow')?.offsetWidth");
    assert.deepEqual(await saved(), prior);
    await tap('.wt-follow');
    await wait("!$('.wt-dialog')");
    assert.deepEqual((await share()).op, { ...peer, entries: next.entries });
    await dismiss();

    // A peer cannot rewrite a dispatch with an existing ID.
    const conflict = { ...next, entries: [...peer.entries, { ...addition, note: 'Edited in transit' }] };
    const merged = await saved();
    await receive(base + '/war' + encodeOp(conflict));
    await tap('.wt-library');
    await tap(proposal);
    await wait("$('.wt-dialog')?.textContent.includes('conflict')");
    assert.equal(await read("!!$('.wt-follow')"), false);
    assert.deepEqual(await saved(), merged);
    assert.deepEqual(await read('lobby.sent'), one);
    assert.equal(await read('scoutWorld.writes + __structs.txq.jobs.length'), 0);
    assert.deepEqual(b.problems, []);
    console.log(view.w, '· Reviewed one post, blocked identity and room changes, previewed and merged a peer campaign offline.');
  } finally { await b.close(); }
}

const outDir = mkdtempSync(join(tmpdir(), 'xyz-war-guild-'));
try {
  delete process.env.STUDIO_URL;
  process.env.STUDIO_DIST = outDir;
  await build({ logLevel: 'warn', build: { outDir, emptyOutDir: true },
    plugins: [{ name: 'war-guild-fixture', transform(code, id) {
      if (!id.endsWith('/src/main.ts')) return;
      return code + '\nimport { newRoom } from "./chat/model";\nwindow.installLobby = () => (' + installLobby + ')(comms, newRoom);';
    } }] });
  const site = await serveSite();
  try {
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(site.base).hostname));
    await play(site.base, { w:1440, h:900 });
    await play(site.base, { w:390, h:844, mobile:true });
  } finally { await site.close(); }
} finally { rmSync(outDir, { recursive:true, force:true }); }
