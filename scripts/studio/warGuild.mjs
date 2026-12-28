/** Offline Guild Campaigns round trip. Test-only joined Matrix room, no
 * account keys. Install the hook only in a temporary production build.
 * STUDIO_SHIFT_ONLY=1 runs the returning pilot fixture on its own.
 * STUDIO_WAR_ONLY=390 restricts the run to the touch profile. */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
  const pilot = { playerId: '1-17', address: 'fixture', guildId: '0-3', index: 0, account: 0, label: 'Mira', name: 'Mira',
    planetId: '2-80', fleetId: '9-123', pfp: '', ore: 1, alpha: 0n, load: 0n, structsLoad: 0n,
    capacity: 1000000n, connectionCapacity: 0n, readHeight: 820, readAt: Date.now(), online: true, lastAction: 800,
    structs: new Map(), steps: new Map(), builds: new Map(),
    planet: { Planet: { id:'2-80', name:'Helion', owner:'1-17', status:'active', land:[''], water:[''] }, gridAttributes: { ore:'5' } },
    fleet: { id:'9-123', owner:'1-17', status:'onStation', locationId:'2-80' },
  };
  const me = '@1-17:chat.invalid', alias = '#guild:chat.invalid';
  const room = newRoom('!guild:chat.invalid', 'join');
  const test = window.lobby = { pilot, commander: pilot, comms, sent: [], room };
  Object.defineProperties(wallet, { active: { get: () => pilot }, unlocked: { value: true }, state: { value: 'unlocked' },
    backedUp: { value: true }, accounts: { value: [pilot] } });
  Object.defineProperty(empire, 'commander', { get: () => test.commander });
  empire.players.set(pilot.playerId, pilot);
  empire.refresh = async () => {};
  txq.enqueue = () => { scoutWorld.writes++; throw Error('Unexpected order'); };
  comms.autoSignIn = () => {};
  wallet.emit();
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

// A returning commander. Use catalogue-backed units, actual slot data and
// the game's own observation writer, so the UI has to derive the changes.
function returnToHelion(typeOf, saveHome) {
  const p = window.lobby.pilot, w = p.planet.Planet, fleet = p.fleet;
  const slots = () => ({ space:['',''], air:['',''], land:['',''], water:['',''] });
  Object.assign(w, slots());
  Object.assign(fleet, slots(), { commandStruct:'5-1', locationType:'planet', status:'away', locationId:'2-44' });
  const unit = (typeId, ambit, slot, online) => {
    const type = typeOf(typeId), board = type.category === 'planet' ? w : fleet;
    const id = '5-' + typeId;
    p.structs.set(id, { id, type, typeId, locationType:type.category, locationId:board.id, ambit,
      slot, health:type.maxHealth, built:true, online, defenders:[] });
    if (type.slotBound) board[ambit][slot] = id;
    if (online) p.structsLoad += BigInt(type.passiveDraw);
  };
  unit(1, 'space', 0, true);
  unit(3, 'space', 1, true);
  unit(14, 'water', 0, false);
  unit(15, 'land', 0, false);
  unit(19, 'land', 1, true);
  p.connectionCapacity = 3000000n;
  p.day = { deadline:String((Math.floor(Date.now()/86400000)+1)*86400), rules:{ mineSteps:3, refineSteps:6 } };
  for (const [structId, kind, progress, required] of [['5-14',1,2,3],['5-15',2,5,6]]) {
    p.steps.set(structId, { structId, playerId:p.playerId, planetId:p.planetId, kind, progress,
      nextStep:progress + 1, required, solvedToday:kind === 1 });
  }
  Object.assign(p, { ore:7, readAt:Date.now()-7*3600000, readHeight:820 });
  saveHome(p);
  Object.assign(p, { ore:6, alpha:1000000n, readAt:Date.now(), readHeight:5000 });
  Object.assign(fleet, { status:'onStation', locationId:w.id });
  Object.assign(w, { locationListStart:'9-51', locationListCount:'1' });
}

// A separate, empty browser profile. The scout posted while Mira was away.
// No post, room join or live order should be necessary to find the request,
// follow it, or review the next shift's answer after a busy night in Chat.
async function checkShift(base, { read, tap, key, wait, receive, saved, shot }) {
  const world = '2-42', at = Date.now() - 6 * 3600000;
  const call = { id:'request', at, world, role:'scout', author:'Astrid',
    request:'maker', note:'Which escort can cover the sky?' };
  const op = { id:'northstar', title:'North Star', goal:'Check the escort before launch',
    emblem:7, world, at, entries:[call] };
  const message = campaign => 'Guild Watch · War Table · ' + campaign.title + '\n' + base + '/war' + encodeOp(campaign);
  const busyNight = after => read(`(() => {
    for (let i=1; i<=110; i++) lobby.receive('Chatter '+i, {ts:${after}+i*30000});
  })()`);
  const crew = '.lf .hw-shift-crew', card = '.hw-story[data-kind=incoming]';
  const home = async () => {
    await read("void __structs.navigate('/command')");
    await wait("$('.lf [data-k=hw-brief]')?.offsetWidth && !$('.lf [data-k=hw-brief]').disabled");
    assert.equal(await read("!!$('.hw-transmission')"), false, 'Homeworld was interrupted');
  };
  const open = async (label, entry) => {
    await wait("$('.lf .hw-shift-crew')?.offsetWidth");
    const summary = await read("$('.lf .hw-shift-crew').textContent");
    assert.ok(summary.includes(entry.author) && summary.includes(op.title), summary);
    await shot(label + '-planet');
    await tap(crew);
    await wait("$('.hw-story[data-kind=incoming]')?.offsetWidth");
    const text = await read("$('" + card + "').textContent");
    assert.match(text, /North Star/i);
    assert.ok(text.includes(entry.note), text);
    assert.equal(await read("$('.hw-sheet').scrollWidth > $('.hw-sheet').clientWidth + 1"), false, 'Shift overflow');
    assert.equal(await read("!!$('.hw-sheet [data-k=hw-earlier]')?.offsetWidth"), false, 'Offered history without a room cursor');
    await shot(label);
    if (entry === call) {
      const history = await read("$('.hw-history')?.textContent");
      for (const change of ['Fleet back home', 'Visiting fleets · 0 → 1', 'Ore held · 7 → 6', 'Alpha +1'])
        assert.ok(history?.includes(change), 'Missing ' + change + ' in ' + history);
      assert.deepEqual(await read("[...document.querySelectorAll('.hw-story')].map(e => e.dataset.k || e.dataset.kind)"),
        ['hw-lead-orbit','incoming','hw-lead-refine'], 'Urgent orbit, crew request and final step must all be reachable');
      assert.match(await read("$('.hw-story[data-k=hw-lead-orbit]').textContent"), /6 ore exposed/i);
      assert.match(await read("$('.hw-story[data-k=hw-lead-refine]').textContent"), /6 of 6/i);
    }
    // A hidden history button must not trap keyboard users on the final card.
    const focus = "[...document.querySelectorAll('.hw-sheet button:enabled')].filter(e=>e.offsetWidth)";
    const count = await read(focus + '.length');
    const start = await read(focus + ".indexOf($('" + card + "'))");
    assert.ok(count >= 2 && start >= 0 && await read("document.activeElement === $('" + card + "')"));
    for (let i=1; i<=count; i++) {
      await key('Tab');
      assert.equal(await read(focus + '.indexOf(document.activeElement)'), (start+i)%count, 'Shift keyboard loop');
    }
  };
  const preview = async (campaign, prior) => {
    await tap(card);
    await wait("location.pathname.endsWith('/war/inbox') && $('.wt-dialog .wt-follow')?.offsetWidth");
    assert.equal(await read('location.hash'), encodeOp(campaign));
    assert.deepEqual(await saved(), prior, 'Preview saved an unconfirmed copy');
  };
  const reject = async prior => {
    await tap('.wt-follow');
    await wait("$('.wt-dialog[data-library]') && !$('.wt-follow')");
    assert.match(await read("$('.wt-dialog [role=alert]').textContent"), /changed/);
    assert.deepEqual(await saved(), prior, 'Stale preview updated the campaign');
  };
  const empty = await saved();
  assert.deepEqual(empty, []);
  await read("window.returnToHelion()");
  await receive(message(op), { ts:at });
  await busyNight(at);
  await home();
  await open('first-shift', call);
  await preview(op, empty);
  await read('void (lobby.comms.session = { ...lobby.comms.session })');
  await reject(empty);
  await wait("$('.wt-incoming')?.offsetWidth");
  await tap('.wt-incoming');
  await tap('.wt-follow');
  await wait("!$('.wt-dialog') && location.pathname.endsWith('/war/northstar/request')");
  const followed = await saved();
  assert.notDeepEqual(followed, empty);

  const design = { id:'design', at:at + 3600000, world, role:'maker', author:'Tunde', parent:call.id,
    hull:3, layer:'space', request:'pilot', note:'Can a fighter cover us? Test the approach.' };
  const reply = { ...op, entries:[call, design] };
  await receive(message(reply), { sender:'@tunde:chat.invalid', id:'$design', ts:design.at });
  await busyNight(design.at);
  await home();
  await open('next-shift', design);
  await preview(reply, followed);
  // The room can change between deciding to review and accepting.
  await read("void Object.assign(lobby.room.timeline.find(m=>m.id==='$design'), {kind:'redacted', body:''})");
  await reject(followed);

  // A new sync may have loaded just the last 40 messages. Reaching back
  // should require an explicit tap and stop when the call is recovered.
  const earlier = { ...op, id:'morning', title:'Morning patrol',
    entries:[{ ...call, request:'captain', note:'Can we leave orbit?' }] };
  await read(`(() => {
    const {room, comms} = lobby;
    room.timeline = room.timeline.slice(-40);
    room.prevBatch = 'older';
    room.reachedStart = false;
    room.rev++;
    comms.chat.rooms.set(room.id, room);
    lobby.pages = [];
    comms.api = async (method, path, {query}) => {
      lobby.pages.push({method,path,query});
      return { end:'earlier', chunk:[{ type:'m.room.message', sender:'@astrid:chat.invalid',
        event_id:'$morning', origin_server_ts:${at},
        content:{ msgtype:'m.text', body:${JSON.stringify(message(earlier))} } }] };
    };
  })()`);
  await home();
  await tap('.lf [data-k=hw-brief]');
  await wait("$('.hw-sheet [data-k=hw-earlier]')?.offsetWidth");
  assert.deepEqual(await read('lobby.pages'), [], 'Read older messages before the player asked');
  await tap('.hw-sheet [data-k=hw-earlier]');
  await wait("$('.hw-story[data-kind=incoming]')?.textContent.includes('Morning patrol')");
  const pages = await read('lobby.pages');
  assert.equal(pages.length, 1);
  assert.equal(pages[0].method, 'GET');
  assert.equal(pages[0].path, '/v3/rooms/!guild%3Achat.invalid/messages');
  assert.equal(pages[0].query.from, 'older');
  assert.equal(pages[0].query.dir, 'b');
  assert.ok(pages[0].query.limit > 0 && pages[0].query.limit <= 50);
  await shot('catch-up');
  await preview(earlier, followed);
  assert.deepEqual(await read('[lobby.sent.length,scoutWorld.writes,__structs.txq.jobs.length]'), [0,0,0]);
}

async function play(base, view, shift = false) {
  const b = await openBrowser(view, { siteBase: base,
    init: "localStorage.setItem('structs.muted','1');(" + offline + ')();(' + scoutFixture + ')();',
    flags: ['--mute-audio', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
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
  async function key(code) {
    for (const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent', { type, key:code, code });
  }
  async function dismiss() {
    if (!await read("!!$('.wt-dialog')")) return;
    await key('Escape');
    await wait("!$('.wt-dialog')");
  }
  const saved = () => read('Object.keys(localStorage).filter(k=>k.startsWith(' + JSON.stringify(libraryKey('')) + ')).map(k=>localStorage.getItem(k))');
  const receive = (body, extra) => read('lobby.receive(' + JSON.stringify(body) + ',' + JSON.stringify(extra) + ')');
  const shot = async label => {
    const dir = process.env.STUDIO_WAR_SHOTS;
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    if (!view.mobile) await b.send('Input.dispatchMouseEvent', { type:'mouseMoved', x:2, y:2 });
    await wait("!$('.toast')");
    await sleep(800);
    writeFileSync(join(dir, 'guild-' + label + '-' + view.w + '.jpg'), await b.shot('jpeg', 92));
  };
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
    if (shift) {
      await read('window.installLobby()');
      await checkShift(base, { read, tap, key, wait, receive, saved, shot });
      assert.deepEqual(b.problems, []);
      console.log(view.w, '· Your Shift discovered an unfollowed call and a later reply after 110 messages each. Earlier history on demand. Stale reviews blocked. No posts or orders.');
      return;
    }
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
    await dismiss();

    // Raise a call in this copy. A peer answers it, then a second pilot
    // follows that reply. A stale lobby read must never merge silently.
    await tap('.wt-calls');
    await tap('.wt-raise');
    await wait("$('.wt-request')?.offsetWidth");
    await read("$('.wt-author').value='Mira', $('.wt-request').value='maker', $('.wt-request').dispatchEvent(new Event('change')), $('.wt-note').value='Which escort can cover our approach?'");
    await tap('.wt-save');
    await wait("!$('.wt-dialog') && $('.wt-answer')?.offsetWidth");
    const local = (await share()).op;
    const call = local.entries.at(-1);
    assert.equal(call.request, 'maker');
    await dismiss();
    const design = { id:'escort', at:call.at + 1, author:'Tunde', role:'maker', world:call.world,
      hull:3, layer:'space', parent:call.id, note:'One fighter left. Try the approach before we launch.' };
    const order = { id:'decision', at:call.at + 2, author:'Ana', role:'captain', world:call.world,
      call:'hold', parent:design.id, note:'We’ll wait for a second escort. Keep that fighter at home.' };
    const reply = { ...local, entries: [...local.entries, design, order] };
    const link = base + '/war' + encodeOp(reply);
    const savedCall = await saved();
    await receive(link);
    await read("void __structs.navigate('/command')");
    await wait("$('.lf [data-k=hw-brief].unread')?.offsetWidth");
    assert.equal(await read("!!$('.hw-transmission')"), false, 'Briefing interrupted Homeworld');
    await tap('.lf [data-k=hw-brief]');
    const card = '.hw-story[data-kind=incoming]';
    await wait("$('" + card + "')?.offsetWidth");
    assert.match(await read("$('" + card + "').textContent"), /Tunde.*your call/i);
    await shot('incoming');
    await read('void lobby.room.timeline.pop()');
    await tap(card);
    await wait("!$('.hw-transmission') && location.pathname.endsWith('/command')");
    assert.deepEqual(await saved(), savedCall);
    await receive(link);
    await tap('.lf [data-k=hw-brief]');
    await wait("$('" + card + "')?.offsetWidth");
    await tap(card);
    await wait("location.pathname.endsWith('/war/inbox') && $('.wt-dialog .wt-follow')?.offsetWidth");
    assert.equal(await read('location.hash'), encodeOp(reply));
    assert.deepEqual(await saved(), savedCall);
    for (const race of ['retracted', 'session']) {
      if (race === 'retracted') await read('void lobby.room.timeline.pop()');
      else await read('void (lobby.comms.session = { ...lobby.comms.session })');
      await tap('.wt-follow');
      await wait("$('.wt-dialog[data-library]') && !$('.wt-follow')");
      assert.match(await read("$('.wt-dialog [role=alert]').textContent"), /changed/);
      assert.deepEqual(await saved(), savedCall, race);
      await dismiss();
      if (race === 'retracted') await receive(link);
      await tap('.wt-library');
      await tap(proposal);
      await wait("$('.wt-dialog .wt-follow')?.offsetWidth");
    }
    await tap('.wt-follow');
    await wait("!$('.wt-dialog') && location.pathname.endsWith('/war/astrid/escort')");
    assert.deepEqual((await share()).op, reply);
    await dismiss();
    await read("void __structs.navigate('/command')");
    await wait("$('.lf [data-k=hw-brief].unread')?.offsetWidth");
    assert.equal(await read("!!$('.hw-transmission')"), false, 'Briefing interrupted Homeworld');
    await tap('.lf [data-k=hw-brief]');
    await wait("$('.hw-story[data-kind=impact]')?.offsetWidth");
    assert.match(await read("$('.hw-story[data-kind=impact]').textContent"), /Ana.*your call/i);
    await shot('impact');
    await tap('.hw-story[data-kind=impact]');
    await wait("location.pathname.endsWith('/war/astrid/decision') && $('.wt-trace-list')?.textContent.includes('Mira (you)')");
    assert.match(await read("$('.wt-trace-list').textContent"), /Mira.*Tunde.*Ana/);
    await shot('debrief');
    await dismiss();
    await tap('.wt-calls');
    await tap('.wt-history');
    await wait("$('.wt-memory')?.textContent.includes('Tunde')");
    await tap('.wt-memory');
    await wait("$('.wt-trace-list')?.textContent.includes('Mira (you)')");
    assert.equal(await read("!!$('.hw-transmission')"), false);
    assert.deepEqual(await read('lobby.sent'), one);
    assert.equal(await read('scoutWorld.writes + __structs.txq.jobs.length'), 0);
    assert.deepEqual(b.problems, []);
    console.log(view.w, '· One post, stale reviews blocked, Homeworld handoff and personal campaign debrief passed offline.');
  } catch (error) {
    await shot(shift ? 'shift-failed' : 'failed').catch(() => {});
    throw error;
  } finally { await b.close(); }
}

const outDir = mkdtempSync(join(tmpdir(), 'xyz-war-guild-'));
try {
  delete process.env.STUDIO_URL;
  process.env.STUDIO_DIST = outDir;
  await build({ logLevel: 'warn', build: { outDir, emptyOutDir: true },
    plugins: [{ name: 'war-guild-fixture', transform(code, id) {
      if (!id.endsWith('/src/main.ts')) return;
      return code + '\nimport { newRoom } from "./chat/model";\nwindow.installLobby = () => (' + installLobby + ')(comms, newRoom);' +
        '\nimport { typeOf } from "./data/catalogue"; import { saveHome } from "./game/homeworld";' +
        '\nwindow.returnToHelion = () => (' + returnToHelion + ')(typeOf, saveHome);';
    } }] });
  const site = await serveSite();
  try {
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(site.base).hostname));
    const widths = (process.env.STUDIO_WAR_ONLY || '1440,390').split(',').map(Number);
    const views = [{ w:1440, h:900 }, { w:390, h:844, mobile:true }, { w:320, h:568, mobile:true },
      { w:844, h:390, mobile:true }, { w:640, h:480 }];
    assert.ok(widths.every(w => views.some(v => v.w === w)), 'Unknown STUDIO_WAR_ONLY viewport');
    for (const view of views.filter(v => widths.includes(v.w))) {
      await play(site.base, view, true);
      if (process.env.STUDIO_SHIFT_ONLY !== '1') await play(site.base, view);
    }
  } finally { await site.close(); }
} finally { rmSync(outDir, { recursive:true, force:true }); }
