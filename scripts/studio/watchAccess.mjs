/* Exercise Chromium's computed accessibility tree on real Watch screens.
 * Synthetic activity, a clean guest profile, no external services. */
import assert from 'node:assert/strict';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline, crewFixture } from './watchBrief.mjs';
import { scoutFixture } from './watchScout.mjs';

const pilots = {
  scout: ['Scout', 'Juno 1-9'],
  maker: ['Yard', 'Juno 1-19'],
  captain: ['Fleet', 'Aster 1-27'],
};
const roles = Object.keys(pilots);
const yesterday = Math.floor(Date.now() / 86_400_000) - 1;
const routes = ['log', 'inbox', 'report', 'maker/air-10',
  ...roles.flatMap(role => [role, role + '/drill', role + '/patrol', role + '/relay1-' + yesterday])];
const controls = new Set(['link', 'button', 'textbox', 'searchbox', 'combobox', 'slider',
  'spinbutton', 'switch', 'checkbox', 'radio', 'DisclosureTriangle', 'tab', 'listbox']);

async function check(base, view) {
  const b = await openBrowser(view, { siteBase:base, reducedMotion:true,
    init:'(' + offline + ')();(' + scoutFixture + ')();',
    flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  });
  const wait = async condition => {
    for (let i = 0; i < 300; i++) {
      if (await b.evaluate(condition)) return;
      await sleep(70);
    }
    throw Error('Waiting for ' + condition + ' on ' + await b.evaluate('location.pathname'));
  };
  let total = 0, pages = 0;
  async function audit(title, pilot) {
    await b.evaluate('document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))))');
    const { nodes } = (await b.send('Accessibility.getFullAXTree')).result;
    const byId = new Map(nodes.map(n => [n.nodeId, n]));
    const mains = nodes.filter(n => n.role.value === 'main' && n.name?.value === 'Guild Watch');
    assert.equal(mains.length, 1, title + ' · Watch landmark');
    const found = [], statuses = [];
    const attribute = (node, name) => node.properties?.find(p => p.name === name)?.value.value;
    function visit(node) {
      if (!node.ignored && controls.has(node.role.value)) found.push(node);
      if (!node.ignored && node.role.value === 'status') statuses.push(node);
      for (const id of node.childIds || []) visit(byId.get(id));
    }
    visit(mains[0]);
    assert.ok(found.length > 3, title + ' · only the bridge menu was exposed');
    for (const n of found) {
      if (n.name?.value?.trim()) continue;
      const { result } = await b.send('DOM.getOuterHTML', { backendNodeId:n.backendDOMNodeId });
      assert.fail(title + ' · unnamed ' + n.role.value + ' · ' + result?.outerHTML?.slice(0, 240));
    }
    if (pilot) {
      const [station, name] = pilot;
      const active = found.filter(n => attribute(n, 'pressed') === 'true');
      assert.deepEqual(active.map(n => n.name.value), [station]);
      assert.equal(attribute(active[0], 'focused'), true);
      assert.ok(statuses.some(n => attribute(n, 'live') === 'polite'), title + ' · missing status');
      assert.ok(found.some(n => n.name.value === 'Crew log · ' + name), title + ' · wrong pilot');
    }
    if (title === 'maker/air-10') {
      assert.ok(found.some(n => n.role.value === 'slider' && /watts/i.test(n.name.value)));
      assert.ok(found.some(n => n.role.value === 'textbox' && n.name.value === 'Depot ID'));
    }
    assert.ok(await b.evaluate(`document.querySelector('.gw').scrollWidth <= document.querySelector('.gw').clientWidth + 1`),
      title + ' · horizontal overflow');
    pages++;
    total += found.length;
    console.log(view.w, title, found.length, 'named controls');
  }
  try {
    await b.send('Network.setBlockedURLs', { urls:['https://*','wss://*'] });
    await b.send('Accessibility.enable');
    await b.send('Emulation.setTimezoneOverride', { timezoneId:view.mobile ? 'Asia/Manila' : 'America/Recife' });
    await b.send('Page.navigate', { url:base + '/watch' });
    await wait("!document.querySelector('#boot') && !!document.querySelector('.gw-post')");
    await audit('Quiet bridge');
    await b.evaluate('(' + crewFixture + ')("AB14".repeat(16)); crew.deliver(); crew.add("1-27", "raid", 5020, 4, "2-71");');
    await wait("!!document.querySelector('.gw-recap:not([hidden])')");
    await b.evaluate("document.querySelector('.gw-recap summary').click()");
    for (const role of roles) {
      const sel = '[data-k=gw-brief-' + role + ']';
      await wait(`!!document.querySelector('${sel}')`);
      await b.evaluate(`document.querySelector('${sel}').click()`);
      await wait(`document.querySelector('${sel}')?.getAttribute('aria-pressed') === 'true'`);
      await audit('Briefing ' + role, pilots[role]);
    }
    for (const route of routes) {
      await b.evaluate(`window.previousWatch = document.querySelector('.gw'); __structs.navigate('/watch/${route}')`);
      await wait(`!previousWatch.isConnected && !!document.querySelector('.gw-body') && location.pathname.endsWith('/watch/${route}')`);
      if (route === 'maker/air-10') {
        await wait("!!document.querySelector('.gw-supply')");
        await b.evaluate("document.querySelector('.gw-supply').open = true; document.querySelector('.gw-power').open = true");
      }
      if (route.endsWith('/relay1-' + yesterday)) {
        const date = new Date(yesterday * 86_400_000).toISOString().slice(0, 10);
        assert.ok(await b.evaluate(`document.querySelector('.gw-drill').textContent.includes('${date} UTC')`),
          route + ' · the relay date must stay in UTC');
      }
      await audit(route);
    }
    assert.equal(await b.evaluate('scoutWorld.writes + scoutWorld.reads + __structs.txq.jobs.length'), 0);
    assert.deepEqual(b.problems, []);
    console.log(view.w, 'PASS', pages, 'states,', total, 'control appearances. No scans or orders.');
  } finally { await b.close(); }
}

const site = await serveSite();
try {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(site.base).hostname), 'Local preview only');
  await check(site.base, { w:320, h:568, mobile:true });
  await check(site.base, { w:1440, h:900 });
} finally { await site.close(); }
