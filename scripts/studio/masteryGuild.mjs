/** Club records and daily replay challenge. An isolated production build
 * adds a clock driver and joined room, never shipped from src/main.ts.
 * The guild endpoints below return their real envelopes, entirely offline. */
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { tsImport } from 'tsx/esm/api';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { setup, types } from './landfall.mjs';
import { offline } from './watchBrief.mjs';
import { scoutFixture } from './watchScout.mjs';

const { decode, start, advance, input, encode } = await tsImport('../../src/game/mastery/engine.ts', import.meta.url);

function guildFixture() {
  const fallback = window.fetch.bind(window);
  const api = window.club = { queries: [], posts: [], sent: [], player:'1-340', best:0 };
  const guild = '0-5', host = 'https://club.invalid', id = 'mine-blaster';
  const roster = ['Nova', 'Astrid', 'Tunde'].map((username,i) => ({
    id:'1-' + (340 + i), username, guild_id:guild, guild_name:'Sol', tag:'SOL',
    pfp:'', pfp_client_render_attributes:'', alpha:'0', alpha_p:'0',
  }));
  const env = data => Response.json({ success:true, errors:[], data });
  window.fetch = async (req, opts={}) => {
    const u = new URL(req.url || req, location.href);
    const path = u.pathname, method = opts.method || req.method || 'GET';
    if (path === '/structs/guild' && method === 'GET') return Response.json({ Guild:[{ id:guild, name:'Sol', endpoint:host + '/guild.json' }] });
    if (u.origin !== host) return fallback(req, opts);
    if (path === '/guild.json' && method === 'GET') return Response.json({ guild:{
      id:guild, name:'Sol', tag:'SOL', services:{ guild_api:host + '/api' },
    } });
    api.queries.push({ path, method, credentials:opts.credentials });
    if (opts.credentials !== 'include') return Response.json({ success:false, data:null, errors:['Login required'] }, {status:401});
    const now = new Date().toISOString();
    if (method === 'GET') {
      if (path === '/api/block') return env({height:1000,tip_height:1000,lag_blocks:0,status:'current',updated_at:now});
      if (path === '/api/guild/0-5/roster') return env(roster);
      if (path === '/api/player-address/fixture/state') return env({
        chain:{address:'fixture',player_id:api.player,registered_player_id:api.player},
        indexed:{address:'fixture',player_id:api.player,guild_id:guild,status:'approved'}, pending:null,
      });
      const member = roster.findIndex(r => path === '/api/player/' + r.id + '/mini-game/structs-xyz');
      if (member !== -1) {
        const score = [api.best, 1200, 150][member];
        const rows = [{game_name:'reconnect',score:9,updated_at:now}];
        if (score) rows.push({game_name:id,score,updated_at:now});
        return env(rows);
      }
      return env([]);
    }
    if (path === '/api/player/mini-game/progress' && method === 'PUT') {
      const body = JSON.parse(opts.body);
      api.posts.push(body);
      api.best = Math.max(api.best, body.score);
      return env({...body, score:api.best, created_at:now, updated_at:now});
    }
    throw Error('Unexpected guild write');
  };
}

function install(comms, session, newRoom, input, advance) {
  const { wallet, empire, txq, store, screens } = window.__structs;
  const { unit, day, p } = window.fixture;
  unit(14,{ ambit:'land', slot:0 }); day(14,1);
  unit(14,{ id:'5-54', ambit:'water', slot:1 });
  store.guilds.set(p.guildId, {id:p.guildId,name:'Sol'});
  store.players.set(p.playerId, {id:p.playerId, guildId:p.guildId, name:p.name});
  empire.refresh = async () => {};
  wallet.signMessage = () => { scoutWorld.writes++; throw Error('Signing disabled'); };
  txq.enqueue = () => { scoutWorld.writes++; throw Error('Unexpected transaction'); };
  const me = '@1-340:chat.invalid', alias = '#sol:chat.invalid', room = newRoom('!sol:chat.invalid','join');
  const api = window.club;
  api.comms = comms;
  api.session = session;
  api.receive = (body, extra={}) => {
    room.timeline.push({ kind:'text', msgtype:'m.text', sender:'@astrid:chat.invalid', body,
      id:'$' + room.timeline.length, ts:Date.now(), rev:0, pills:[], ...extra });
    room.rev++;
    comms.emitChange(null);
  };
  api.retract = () => {
    const msg = room.timeline.find(m => m.sender === '@astrid:chat.invalid');
    msg.kind = 'redacted'; msg.body = ''; room.rev++;
    comms.emitChange(null);
  };
  Object.assign(comms, {
    state:'live', session:{ account:p.address, user_id:me, guildId:p.guildId, access_token:'mock', expires_at:null },
    guildLobby:() => alias, roomByAlias:name => name === alias ? room : null,
    send: async (id, msg) => {
      api.sent.push({id, msg});
      api.receive(msg.body, {sender:me});
    },
  });
  // Use the production simulation for the rest of the run. Let the normal
  // RAF tick expire the clock, persist the input tape and open the debrief.
  api.finish = () => {
    const r = screens().mastery.flight.mine;
    while (!r.done && r.blasts < 3) {
      advance(r, r.tick + 1);
      if (r.shot === 'aim' && r.segments[r.cursor]?.clear) input(r,'lock');
    }
    advance(r, r.tick + r.left - 12);
    return r.score;
  };
  return session.kick();
}

async function play(base, view) {
  const b = await openBrowser(view, {siteBase:base, init:'(' + offline + ')();(' + scoutFixture + ')();(' + guildFixture + ')();',
    flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const read = s => b.evaluate(`(() => {
    const $ = s => document.querySelector(s), el = k => $('[data-m="'+k+'"]');
    const mine = window.__structs?.screens().mastery?.flight?.mine;
    return (${s});
  })()`);
  const wait = async s => {
    for (const deadline = Date.now() + 18000; Date.now() < deadline; await sleep(65)) {
      const value = await read(s);
      if (value) return value;
    }
    throw Error('Waiting for ' + s + '\n' + await read('document.body.innerText.slice(-1100)') + '\n' + b.problems.join('\n'));
  };
  const tap = async k => {
    const target = k === 'canvas' ? '$("canvas.sm-glass")' : k==='identities' ? '$(".sm-break summary")' : 'el(' + JSON.stringify(k) + ')';
    await wait(target + '?.offsetWidth && !' + target + '.disabled');
    await read(target + '.scrollIntoView({block:"nearest",behavior:"instant"})');
    const p = await wait(`(() => { const e=${target}, r=e.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
      return e.contains(document.elementFromPoint(x,y)) && { x,y }; })()`);
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[p] });
      await b.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
    } else {
      for (const type of ['mousePressed','mouseReleased']) await b.send('Input.dispatchMouseEvent',{type,...p,button:'left',clickCount:1});
    }
  };
  const key = async (key, code) => {
    for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', {type,key,code});
  };
  const shot = async name => {
    const dir = process.env.STUDIO_MASTERY_SHOTS;
    if (!dir) return;
    mkdirSync(dir, {recursive:true});
    if (name !== 'failed') await wait('!$(".toast")');
    await sleep(450);
    writeFileSync(join(dir, 'guild-' + name + '-' + view.w + '.jpg'), await b.shot('jpeg', 91));
  };
  const run = async mode => {
    await tap(mode);
    await wait(`mine?.mode === "${mode}" && mine.tick > 3 && !mine.done`);
    assert.match(await read('$(".sm-info small").textContent'), /Lasersword · Water/);
    assert.match(await read('$(".sm-telemetry>small").textContent'), /Nova · Helion/);
    await tap('canvas');
    await wait('mine?.locks === 1 && mine.tick - mine.inputs[0].tick >= 9');
    await key(' ', 'Space');
    await wait('mine?.locks === 2 && mine.tick - mine.inputs[1].tick >= 9');
    await key('r', 'KeyR');
    await wait('mine?.resets === 1');
    assert.equal(await read('club.finish()'), 600);
    await wait('el("guild")?.offsetWidth');
    assert.match(await read('el("home").textContent'), /Return to Lasersword/);
  };
  const noKeys=async()=>assert.doesNotMatch(await read('$(".mastery").innerText'),/\b[0125]-\d+\b|chat\.invalid/);
  const review = async action => {
    await tap(action);
    await wait('el("confirm")?.offsetWidth && el("cancel")?.offsetWidth');
    await noKeys();
    const contents = await read('$(".mastery [role=dialog]").innerText');
    for (const word of ['Nova','Sol','600',...(action === 'submit' ? ['standings','highest score'] : ['lobby','forward'])])
      assert.ok(contents.includes(word),'Review missing ' + word);
    assert.equal(await read('$(".sm-break details").open'),false);
    await tap('identities');
    const ids=await read('$(".sm-break details").innerText');
    for(const id of ['1-340','0-5',...(action==='post'?['#sol:chat.invalid']:[])]) assert.ok(ids.includes(id));
    await tap('identities');
    assert.equal(await read('club.sent.length'), 0);
  };
  try {
    await b.send('Network.setBlockedURLs', { urls:['https://*','ws://*','wss://*'] });
    await b.send('Page.navigate', {url:base + '/command'});
    await wait('!$("#boot") && $(".lf-guest")?.offsetWidth');
    await b.evaluate(`(${setup})(${JSON.stringify(types)})`);
    await read('window.installMastery()');
    await wait('club.session.open');
    await read('void __structs.navigate("/mastery/mine-blaster/5-54")');
    await wait('el("home")?.offsetWidth');
    await noKeys();
    await tap('systems');
    await wait('el("mine-blaster")?.offsetWidth');
    await noKeys();
    await tap('mine-blaster');
    await run('classic');
    await tap('guild');
    await wait('document.body.innerText.toLowerCase().includes("astrid")');
    await review('submit');
    await tap('cancel');
    await wait('!el("confirm")');
    assert.deepEqual(await read('club.posts'), []);
    // A different browser sign-in may have replaced the guild cookie.
    await review('submit');
    await read('club.player="1-341"');
    await tap('confirm');
    await wait('club.queries.some(q=>q.path.endsWith("/state")) && !el("confirm")');
    assert.deepEqual(await read('club.posts'), []);
    await read('club.player="1-340"');
    await review('submit');
    await tap('confirm');
    await wait('club.posts.length === 1 && !el("confirm")');
    await wait('$(".mastery [role=status]")?.textContent.includes("Sol · Your best · 600")');
    assert.deepEqual(await read('club.posts'), [{ interface_name:'structs-xyz', game_name:'mine-blaster', score:600 }]);
    await wait('document.body.innerText.toLowerCase().includes("tunde")');
    const standings = await read('[...document.querySelectorAll(".sm-standings .sm-entry")].map(r=>r.textContent)');
    assert.match(standings[0], /#1.*Astrid.*1,?200/);
    assert.match(standings[1], /#2.*Nova.*600/);
    assert.match(standings[2], /#3.*Tunde.*150/);
    await noKeys();
    await shot('club');
    await tap('back');
    await run('daily');
    await review('post');
    await tap('cancel');
    await wait('!el("confirm")');
    await review('post');
    await read('void (club.comms.session={ ...club.comms.session })');
    await tap('confirm');
    await wait('!el("confirm")');
    await review('post');
    await tap('confirm');
    await wait('club.sent.length === 1');
    await wait('$(".mastery [role=status]")?.textContent.includes("Sol lobby · Challenge sent")');
    const [{id,msg}] = await read('club.sent');
    assert.equal(id, '!sol:chat.invalid');
    assert.equal(msg.msgtype, 'm.text');
    const [title,url] = msg.body.split('\n');
    const code = url.split('#run=')[1], local = decode(code);
    assert.equal(local?.score, 600);
    assert.equal(local.mode, 'daily');
    assert.equal(title, 'Guild Watch · Struct Mastery · Mine Blaster · ' + local.seed);
    assert.equal(url, base + '/mastery/mine-blaster#run=' + code);
    // Replay a different commander's run and discard a local echo and a forged link.
    const peer = start('daily', local.seed);
    while (!peer.done) {
      advance(peer,peer.tick + 1);
      if (peer.blasts < 5 && peer.shot === 'aim' && peer.segments[peer.cursor]?.clear) input(peer,'lock');
    }
    const body = msg.body.replace(code,encode(peer));
    await read('club.receive(' + JSON.stringify(body) + ')');
    await read('club.receive(' + JSON.stringify(body) + ',{pending:true,sender:"@echo:chat.invalid"})');
    await read('club.receive(' + JSON.stringify(body + '?fake') + ',{sender:"@bogus:chat.invalid"})');
    await wait('$(".mastery[data-view=today] .sm-entry")?.offsetWidth');
    await wait('$(".sm-standings")?.textContent.toLowerCase().includes("astrid") && /1,?400/.test(document.body.innerText)');
    assert.doesNotMatch(await read('document.body.innerText'), /bogus|echo/i);
    await noKeys();
    await read('club.retract()');
    await wait('document.querySelectorAll(".sm-standings .sm-entry").length===1 && !/1,?400/.test($(".sm-standings").textContent)');
    await tap('all');
    await wait('$(".mastery[data-view=guild] .sm-entry")?.offsetWidth');
    await tap('today');
    await wait('document.querySelectorAll(".sm-standings .sm-entry").length===1');
    await read('club.receive(' + JSON.stringify(body) + ')');
    await wait('document.querySelectorAll(".sm-standings .sm-entry").length===2');
    assert.equal(await read('club.posts.length + club.sent.length'), 2);
    assert.equal(await read('scoutWorld.writes + __structs.txq.jobs.length + fixture.orders.length'), 0);
    assert.equal(await read('document.documentElement.scrollWidth'), view.w);
    await shot('daily');
    await tap('race');
    await wait('el("watch")?.offsetWidth && el("race")?.offsetWidth');
    assert.match(await read('$(".sm-main").textContent'), /1,?400/);
    await tap('race');
    await wait('mine?.mode === "daily" && $(".sm-play")?.textContent.includes("Ghost")');
    await tap('pause');
    await tap('leave');
    await wait('el("daily")?.offsetWidth');
    // An unavailable rig must never be replaced by the other extractor.
    await read('fixture.p.structs.get("5-54").destroyed=true, __structs.empire.emit()');
    await wait('!el("daily") && el("practice")?.offsetWidth');
    assert.doesNotMatch(await read('el("home").textContent'),/Lasersword/);
    await read('fixture.p.structs.get("5-54").destroyed=false, __structs.empire.emit()');
    await wait('el("daily")?.offsetWidth');
    await read('__structs.wallet.active.playerId="1-777", __structs.empire.emit()');
    await wait('!el("daily") && !location.pathname.includes("5-54")');
    assert.doesNotMatch(await read('$(".mastery").innerText'), /Nova|Helion · Water/i);
    await tap('home');
    await wait('location.pathname.endsWith("/live") && !$(".mastery")');
    assert.equal(await read('club.posts.length + club.sent.length'), 2);
    assert.deepEqual(b.problems, []);
    console.log(view.w, '· classic and daily, keyboard and pointer, stale reviews, one guild score and one replay passed offline.');
  } catch (e) {
    await shot('failed');
    throw e;
  } finally { await b.close(); }
}

const outDir = mkdtempSync(join(tmpdir(),'xyz-mastery-guild-'));
try {
  delete process.env.STUDIO_URL;
  process.env.STUDIO_DIST = outDir;
  await build({logLevel:'warn', build:{outDir,emptyOutDir:true}, plugins:[{
    name:'mastery-guild-fixture', transform(code,id) {
      if (!id.endsWith('/src/main.ts')) return;
      return code + '\nimport { newRoom } from "./chat/model";\nimport { input, advance } from "./game/mastery/engine";' +
        '\ncomms.autoSignIn = () => {}; window.installMastery = () => (' + install + ')(comms, session, newRoom, input, advance);';
    },
  }]});
  const site = await serveSite();
  try {
    assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(site.base).hostname));
    for (const view of [{w:1440,h:900},{w:390,h:844,mobile:true}]) await play(site.base,view);
  } finally { await site.close(); }
} finally { rmSync(outDir,{recursive:true, force:true}); }
