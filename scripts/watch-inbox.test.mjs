/* node scripts/watch-inbox.test.mjs
 * Isolated phone and keyboard test. Bundle in memory, serve on loopback only,
 * and mount the screen without starting the game, wallet or chat clients. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { build } from 'vite';
import { openBrowser, sleep } from './studio/cdp.mjs';

function fixture() {
  const at = Date.now() - 60_000;
  const sight = { at, height: 45, target: { playerId: '1-2', guildId: '0-4', planetId: '2-42', name: 'Scout',
    ore: 3, shield: 0, idle: 1, queued: false, defence: 'away', command: '', layer: '', health: 0, cannons: 0,
    guards: 0, hidden: false, visitor: '', visitors: 0, capacity: 1, firstBlock: 0 } };
  const hold = { role: 'captain', at, sight, call: 'hold', reason: 'slot' };
  const review = { role: 'captain', at: at + 2000, sight, call: 'review' };
  const incoming = pack(hold);
  const reassigned = { ...review, sight: { ...sight, target: { ...sight.target, playerId: '1-3' } } };
  const original = [hold, { role: 'scout', at, sight }, { ...hold, at: at + 1000, sight: {
    ...sight, target: { ...sight.target, planetId: '2-57' },
  } }];
  const actor = { playerId: '1-1', guildId: '0-5', address: 'fixture' };
  const room = newRoom('!guild:chat.invalid', 'join');
  const me = '@1-1:chat.invalid';
  // The real Bridge subscribes to GRASS on mount. Don't start a transport.
  window.pulseListeners = 0;
  grass.on = () => {
    window.pulseListeners++;
    return () => { window.pulseListeners--; };
  };
  Object.defineProperties(wallet, { active: { get: () => actor }, unlocked: { value: true } });
  Object.defineProperty(empire, 'commander', { get: () => actor });
  Object.assign(comms, { state: 'live', session: { account: actor.address, user_id: me, guildId: actor.guildId, access_token: 'mock', expires_at: null },
    guildLobby: () => '#guild:chat.invalid', myGuildId: () => actor.guildId, roomByAlias: () => room,
    send: () => { window.tried++; throw Error('Unexpected send'); },
  });
  const key = watchKey(), screen = new WatchScreen(() => {});
  const marker = 'xyz.watch.seen:' + me + ':' + room.id;
  const writeItem = Storage.prototype.setItem;
  window.seenWrites = 0;
  Storage.prototype.setItem = function (name, value) {
    if (name === marker) window.seenWrites++;
    writeItem.call(this, name, value);
  };
  const hidden = value => {
    Object.defineProperty(document, 'hidden', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const other = document.createElement('iframe');
  other.hidden = true;
  document.body.append(other);
  const write = (rows, same = false) => (same ? localStorage : other.contentWindow.localStorage)
    .setItem(key, JSON.stringify({ sightings: [], reports: rows }));
  const push = (hash, overrides = {}) => {
    const message = { id: '$' + room.rev++, sender: '@1-8:chat.invalid', kind: 'text', ts: at + room.timeline.length,
      body: 'Guild Watch · Crew\n' + location.origin + '/watch/report' + hash, ...overrides };
    room.timeline.push(message);
    comms.emitChange(null);
    return message;
  };
  write(original, true);
  push(incoming);
  screen.enter({ tab: 'inbox' });
  const rows = () => [...document.querySelectorAll('details.gw-entry')];
  Object.assign(window, { rows, write, original, hold, review, reassigned, actor, push, pack, moveFocus, wallet, comms,
    room, hidden, marker, markElsewhere: at => other.contentWindow.localStorage.setItem(marker, String(at)),
    $: q => document.querySelector(q),
    navigate: (tab, view) => { screen.exit(); screen.enter({ tab, view, brief: tab === 'report' ? incoming : undefined }); },
    dispatch: (count, ...roles) => {
      const badge = document.querySelector('.gw-nav .gw-unseen');
      const links = [...document.querySelectorAll('.gw-dispatch a')].filter(a => a.getClientRects().length);
      return badge && (count ? !badge.hidden && badge.textContent === String(count) : badge.hidden) &&
        links.length === roles.length && roles.every(role => links.some(a =>
          a.classList.contains(role) && a.getAttribute('href') === '/watch/inbox/' + role));
    },
  });
}

const { output } = await build({
  configFile: false, logLevel: 'error', define: { __BUILD_ID__: '"fixture"' },
  build: { write: false, target: 'es2022', rollupOptions: { input: 'inbox-fixture' } },
  plugins: [{ name: 'inbox-fixture', resolveId: id => id === 'inbox-fixture' ? id : null,
    load: id => id === 'inbox-fixture' ? `
      import { WatchScreen } from '/src/screens/watch.ts';
      import { wallet } from '/src/wallet/wallet.ts';
      import { empire } from '/src/game/empire.ts';
      import { comms } from '/src/chat/matrix.ts';
      import { newRoom } from '/src/chat/model.ts';
      import { grass } from '/src/grass/grass.ts';
      import { watchKey } from '/src/game/watch/store.ts';
      import { pack } from '/src/game/watch/brief.ts';
      import { moveFocus } from '/src/core/pad.ts';
      (${fixture})();
    ` : null }],
});
const files = new Map(output.map(f => ['/' + f.fileName, f.code || f.source]));
const entry = output.find(f => f.isEntry);
const css = output.filter(f => f.fileName.endsWith('.css')).map(f => '<link rel="stylesheet" href="/' + f.fileName + '">').join('');
const html = '<!doctype html><meta name="viewport" content="width=device-width"><link rel="icon" href="data:,">' + css +
  '<style>*{box-sizing:border-box}</style><div id="ui"></div><script type="module" src="/' + entry.fileName + '"></script>';
const server = createServer((req, res) => {
  const path = req.url;
  res.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:");
  if (path.startsWith('/img/')) {
    res.setHeader('Content-Type', 'image/svg+xml');
    res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
    return;
  }
  res.setHeader('Content-Type', path === '/' ? 'text/html' : path.endsWith('.css') ? 'text/css' : 'text/javascript');
  res.end(path === '/' ? html : files.get(path));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const siteBase = 'http://127.0.0.1:' + server.address().port;
try {
  for (const view of [{ w: 320, h: 568, mobile: true }, { w: 1100, h: 800 }]) {
    const browser = await openBrowser(view, { siteBase, flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
      init: "window.AudioContext=window.webkitAudioContext=undefined; window.tried=0; window.fetch=window.WebSocket=function(url){window.attempt=String(url);window.tried++;throw Error('Unexpected network')}" });
    const read = expr => browser.evaluate('(() => {' + expr + '})()');
    const check = async condition => {
      for (let i = 0; i < 60; i++) {
        if (await browser.evaluate(condition)) return;
        await sleep(40);
      }
      assert.fail(condition + '\n' + await browser.evaluate('document.body.innerText.slice(0,500)') + '\n' + browser.problems.slice(0, 3));
    };
    try {
      await browser.send('Page.navigate', { url: siteBase });
      await check('window.rows && rows().length===3');
      await read(`window.card=rows()[0]; card.querySelector('summary').click();card.querySelector('summary').focus()`);
      await check("card.open && card.innerText.includes('Wait for a visitor slot') && !card.innerText.includes('Earlier call')");
      await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await check('document.activeElement === card.querySelector("a") && document.activeElement.innerText==="Open report"');
      await read("card.querySelector('summary').focus();moveFocus('ArrowDown')");
      await check("document.activeElement===card.querySelector('a')");
      await read('write([reassigned,...original])');
      await check("rows().length===4 && rows()[1]===card && card.open && !card.innerText.includes('Earlier call')");
      await read("write([review,reassigned,...original])");
      await check("rows()[2]===card && card.open && card.innerText.includes('Earlier call') && document.activeElement===card.querySelector('a')");
      await check("$('.gw').scrollWidth <= $('.gw').clientWidth+1");
      await read("card.querySelector('[data-k=gw-post]').click()");
      await check("$('.confirm-back').innerText.includes('Wait for a visitor slot') && $('.confirm-back').innerText.includes('Earlier call')");
      await read(`$('.confirm-back .ghost').click(); $('[data-k=gw-lobby]').click();
        window.focused=document.activeElement; window.shared=focused.href;
        for(let i=0;i<100;i++) {
          room.typing=i%2?[comms.me]:[];
          room.receipts.set(comms.me,{eventId:'$0',ts:Date.now()});
          room.rev++; comms.emitChange(null);
        }`);
      await sleep(300);
      await check("focused===$('a.gw-entry') && document.activeElement===focused && seenWrites===1");
      await read(`window.byJob = role => {
        const choice = $('[data-k=gw-respond]');
        choice.focus();
        choice.value = role;
        choice.dispatchEvent(new Event('change'));
      };
      byJob('scout')`);
      await check("document.activeElement.matches('[data-k=gw-respond]') && $('a.gw-entry').pathname==='/watch/report/scout'");
      await check("$('a.gw-entry').textContent.includes('Posted') && $('a.gw-entry').textContent.includes('Scan · ') && $('a.gw-entry').hash===pack(hold)");
      await read('focused=$("a.gw-entry");focused.focus();hidden(true);push(pack(review))');
      await check("document.querySelectorAll('a.gw-entry').length===1 && seenWrites===1 && focused.isConnected");
      await read('hidden(false)');
      await check("document.activeElement.pathname==='/watch/report/scout' && document.querySelectorAll('a.gw-entry').length===1 && seenWrites===1");
      await read("byJob('maker')");
      await check("!$('a.gw-entry') && $('.gw-split').innerText.includes('No matches for this station') && seenWrites===1");
      await read("byJob('captain')");
      await check("$('a.gw-entry').pathname==='/watch/report/captain' && $('a.gw-entry').hash===pack(review) && seenWrites===1");
      await check("$('.gw').scrollWidth <= $('.gw').clientWidth+1");
      await read("byJob('');document.querySelectorAll('a.gw-entry')[1].focus()");
      await check("document.activeElement.href===shared && document.querySelectorAll('a.gw-entry').length===2 && seenWrites===2");
      await read("comms.nameOf=()=> 'New call sign'; room.rev++;comms.emitChange(null)");
      await check("document.activeElement.href===shared && $('a.gw-entry').innerText.includes('New call sign') && seenWrites===2");
      await read("room.timeline[1].kind='redacted'; room.rev++;comms.emitChange(null)");
      await check("document.activeElement.href===shared && document.querySelectorAll('a.gw-entry').length===1 && seenWrites===2");
      await read("actor.guildId='0-8';comms.emitChange(null)");
      await check("!$('a.gw-entry') && document.activeElement.innerText==='Open Chat'");
      await read("actor.guildId='0-5';comms.emitChange(null)");
      await check("!!$('a.gw-entry') && seenWrites===2");
      // Plain practice links have their own drawer. They cannot crowd out
      // real reports or advance either kind of field marker.
      await read(`hidden(true);
        window.caseDay = Math.floor(Date.now()/86400000)-1;
        window.invite = role => {
          const message = { id:'$practice-'+role, sender:'@1-8:chat.invalid', kind:'text', ts:Date.now(),
            body: location.origin + '/watch/' + role + '/relay1-' + caseDay };
          room.timeline.push(message); room.rev++; comms.emitChange(null);
          return message;
        };
        window.pilot = invite('captain');
        window.yard = invite('maker')`);
      await check("!$('.gw-relays') && seenWrites===2");
      await read('hidden(false)');
      await check("!$('.gw-relays')?.open && document.querySelectorAll('.gw-relays a').length===2");
      await read(`$('.gw-relays summary').click(); window.letter=$('.gw-relays a');letter.focus();`);
      await check("letter.classList.contains('maker') && letter.pathname==='/watch/maker/relay1-'+caseDay && letter.textContent.includes('New call sign')");
      await check("letter.offsetHeight>=44 && $('.gw').scrollWidth<=$('.gw').clientWidth+1");
      await read("room.rev++;comms.emitChange(null)");
      await check("letter.isConnected && document.activeElement===letter && seenWrites===2");
      await read("window.lookout=invite('scout')");
      await check("document.activeElement.href===letter.href && document.querySelectorAll('.gw-relays a').length===3");
      await read("yard.kind='redacted';room.rev++;comms.emitChange(null)");
      await check("document.activeElement===$('.gw-relays summary') && !$('.gw-relays a.maker')");
      await read("actor.guildId='0-8';comms.emitChange(null)");
      await check("!$('.gw-relays') && document.activeElement.innerText==='Open Chat'");
      await read("actor.guildId='0-5';comms.emitChange(null)");
      await check("$('.gw-relays') && !$('.gw-relays').open && !$('.gw-relays a.maker')");
      await read("lookout.kind=pilot.kind='redacted';room.rev++;comms.emitChange(null)");
      await check("!$('.gw-relays') && document.querySelectorAll('a.gw-entry').length===1 && seenWrites===2 && !localStorage.getItem('xyz.watch.patrol.v1')");
      console.log('Patrol links', view.w, '· hidden tab, three stations, focus, retraction and guild switch without XP or new receipts');
      await read("write(original)");
      await check("rows().length===3 && rows()[0]===card && card.open");
      await read("write([{...review,at:hold.at},...original],true);card.querySelector('[data-k=gw-remove]').click()");
      await check("rows().length===3 && rows()[0].innerText.includes('Review requested') && document.activeElement===rows()[0].querySelector('summary')");
      await read("moveFocus('ArrowDown')");
      await check("document.activeElement===rows()[1].querySelector('summary')");
      await read("navigate('report');write([review,...original])");
      await read("markElsewhere(0)");
      await check("!$('.gw-unseen').hidden && $('.gw-unseen').textContent==='1'");
      await read("markElsewhere(Date.now())");
      await check("$('.gw-unseen').hidden && seenWrites===2");
      await check("$('.gw-panel h2').innerText.includes('Earlier call') && $('.gw-panel h2').innerText.includes('Wait for a visitor slot')");
      await check("$('.gw-panel a').hash===pack(review)");
      await read("$('.gw-panel a').focus();write([reassigned,...original])");
      await check("!$('.gw-panel h2').innerText.includes('Earlier call') && document.activeElement===$('.gw-panel h2')");

      // The bridge suggests responses to unread reports. Start with only
      // our own report, a retraction, an invalid report and a practice case.
      await read(`room.timeline.length=0;
        push(pack({...hold,at:hold.at+3000}),{sender:comms.me});
        push(pack(reassigned),{kind:'redacted'});
        push('#brief=broken');
        invite('maker');
        markElsewhere(0);
        navigate('')`);
      await check("pulseListeners===1 && dispatch(0) && seenWrites===2");
      await read(`hidden(true);
        window.escort = {...hold, reason:'escort', at:hold.at+4000};
        window.forYard = push(pack(escort));
        window.forScout = push(pack(hold));
        push(pack(review));
        window.latest = push(pack(original[1]))`);
      await check("pulseListeners===0 && dispatch(0)");
      await read('hidden(false)');
      const allRoles = `dispatch(4,'scout','maker','captain') &&
        $('.gw-dispatch .scout b').textContent==='1' && $('.gw-dispatch .maker b').textContent==='1' &&
        $('.gw-dispatch .captain b').textContent==='2'`;
      await check(allRoles + " && pulseListeners===1 && seenWrites===2");
      await check(`$('.gw').scrollWidth <= $('.gw').clientWidth+1 && $('.gw-dispatch').scrollWidth <= $('.gw-dispatch').clientWidth+1 &&
        [...document.querySelectorAll('.gw-dispatch a')].every(a => a.offsetHeight >= 44 && a.scrollWidth <= a.clientWidth+1)`);
      // The same suggestions are unavailable to an unjoined room, an
      // unrelated wallet account, or a pilot after a guild change.
      for (const [leave, restore] of [
        ["room.membership='leave'", "room.membership='join'"],
        ["actor.address='different'", "actor.address='fixture'"],
        ["actor.guildId='0-8'", "actor.guildId='0-5'"],
      ]) {
        await read(leave + ';room.rev++;comms.emitChange(null)');
        await check("dispatch(0) && seenWrites===2");
        await read(restore + ';room.rev++;comms.emitChange(null)');
        await check(allRoles);
      }
      await read("$('.gw-dispatch a.scout').focus();markElsewhere(forYard.ts)");
      await check("dispatch(3,'scout','captain') && document.activeElement===$('.gw-dispatch a.scout')");
      await read("markElsewhere(forScout.ts)");
      await check("dispatch(2,'captain') && document.activeElement===$('.gw-nav a[href=\"/watch/inbox\"]') && seenWrites===2");
      await read("markElsewhere(0)");
      await check(allRoles);
      await read("navigate('report')");
      await check("dispatch(4) && !$('.gw-dispatch') && pulseListeners===0");
      for (const [role, expected] of [['scout','hold'], ['maker','escort'], ['captain','review']]) {
        await read("navigate('')");
        await check(allRoles);
        // Follow the actual href with the screen router stub, staying in this document.
        await read(`const a=$('.gw-dispatch a.${role}');
          a.addEventListener('click', e=>{ e.preventDefault(); navigate('inbox',a.pathname.split('/').pop()); },{once:true});
          a.click()`);
        await check(`!$('.gw-dispatch') && pulseListeners===0 && $('[data-k=gw-respond]').value==='${role}' &&
          [...document.querySelectorAll('a.gw-entry')].every(a=>a.pathname==='/watch/report/${role}') &&
          [...document.querySelectorAll('a.gw-entry')].some(a=>a.hash===pack(${expected}))`);
        await check("seenWrites===2 && localStorage.getItem(marker)==='0'");
        await check(`document.querySelectorAll('.gw-new').length===${role==='captain' ? 2 : 1}`);
      }
      await read("$('.gw-new').closest('a').focus();window.was=document.activeElement.href;markElsewhere(latest.ts)");
      await check("!$('.gw-new') && document.activeElement.href===was && seenWrites===2");
      await read("markElsewhere(0)");
      await check("document.querySelectorAll('.gw-new').length===2 && document.activeElement.href===was");
      await read("byJob('')");
      await check("seenWrites===3 && localStorage.getItem(marker)===String(latest.ts)");
      await read("navigate('')");
      await check("dispatch(0) && pulseListeners===1 && seenWrites===3");
      console.log('Bridge handoffs', view.w, '· three response routes, focus, scope, cross-tab markers and one explicit acknowledgement');

      // A Matrix server can be slightly ahead of this device. Stay on the
      // bridge with no further notice from Chat, the wallet or another tab.
      await read(`window.due=Date.now()+800;
        comms.session.expires_at=due+1200;
        window.timed=push(pack({...hold,at:hold.at+5000}),{ts:due});
        navigate('')`);
      await check("dispatch(0) && Date.now()<due");
      await check("dispatch(1,'scout')");
      assert.ok(await browser.evaluate("Date.now()>=due && seenWrites===3"), 'Counted a future report too early');
      await check("dispatch(0) && !$('.gw-dispatch')");
      assert.ok(await browser.evaluate("Date.now()>=comms.session.expires_at && seenWrites===3"), 'Lost the handoff before expiry');

      // Change the signing account in the same task as activation. A final
      // document listener prevents any navigation if the app misses the guard.
      const blocked = selector => read(`const a=$('${selector}').closest('a');
        const click=new MouseEvent('click',{bubbles:true,cancelable:true});
        let escaped=false;
        const intercept=e=>{ escaped=!e.defaultPrevented; e.preventDefault(); };
        document.addEventListener('click', intercept);
        actor.address='unannounced';
        try { a.dispatchEvent(click); return click.defaultPrevented && !escaped; }
        finally { actor.address='fixture'; document.removeEventListener('click',intercept); }`);
      await read("comms.session.expires_at=null; navigate('')");
      await check("dispatch(1,'scout')");
      assert.equal(await blocked('.gw-dispatch a.scout'), true, 'Opened a stale station before the account change notice');
      await check("dispatch(0)");
      await read("navigate('inbox','scout')");
      await check("$('.gw-new')?.closest('a').hash===timed.body.slice(timed.body.indexOf('#brief='))");
      assert.equal(await blocked('.gw-new'), true, 'Opened a stale lobby report before the account change notice');
      await check("!$('a.gw-entry')");
      await read("room.timeline.pop(); room.rev++; navigate('')");
      await check("dispatch(0) && pulseListeners===1 && seenWrites===3 && localStorage.getItem(marker)===String(latest.ts)");
      console.log('Handoff clock', view.w, '· future arrival, silent session expiry and stale account activation passed');

      await read("navigate('inbox');actor.playerId='1-3';wallet.emit();write(original)");
      await check("!rows().length && $('.gw-split').innerText.includes('Start a handoff') && pulseListeners===0");
      assert.equal(await browser.evaluate('window.tried'), 0, await browser.evaluate('window.attempt'));
      assert.deepEqual(browser.problems, []);
      console.log('Handoffs', view.w, '· open cards, keyboard, pad, quiet and hidden inbox, cross-tab markers, preview and scope passed offline');
    } finally { await browser.close(); }
  }
} finally { server.close(); }
