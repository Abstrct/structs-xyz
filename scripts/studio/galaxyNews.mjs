/** The real Galaxy feed with a delayed planet survey and no network or account. */
import {strict as assert} from 'node:assert';
import {openBrowser,serveSite,sleep} from './cdp.mjs';
import {offline} from './landfall.mjs';

function exercise() {
  const {store,screens}=window.__structs, scene=screens().galaxy;
  const trips=[],routes=[];
  // Capture the destinations at the navigation boundary. Never load a
  // planet or replay, or issue any reads outside the local fixture.
  scene.focusPlanet=(id,select)=>trips.push([id,select]);
  scene.navigate=path=>routes.push(path);
  store.players.set('1-55',{id:'1-55',name:'Lyra'});
  store.players.set('1-77',{id:'1-77',name:'1-77'});
  store.homeOf.set('2-84','1-55');
  store.planets.set('2-84',{id:'2-84',name:'Rill'});
  const rows=[];
  function add(kind,text,planetId,hash) {
    const item=Object.freeze({kind,text,planetId,hash,height:200+rows.length,at:Date.now(),tone:'player'});
    scene.addFeedRow(item,false);
    const row=scene.feedEl.firstElementChild;
    rows.push(row);
    return row;
  }
  const jump=add('fleet',"1-55's fleet jumped to 2-84",'2-84');
  const raid=add('raid','9-984 began a raid on planet 2-85','2-85');
  add('explore','1-55 discovered planet 2-84','2-84');
  add('other','Planet 2-84 is spent: ore exhausted, the world is lost','2-84');
  add('build','1-77 completed struct 5-32 · Slot 2','2-84');
  add('guild','Guild 0-997 minted tokens against Alpha collateral');
  const battle=add('attack',"1-55's Spearpoint fired on Skylight of 1-77: 3 dmg, blocked",'2-84','A'.repeat(64));
  const read=row=>[row.querySelector('.what').textContent,row.title,row.querySelector('.what').getAttribute('aria-label')];
  const unknown=read(raid);
  store.homeOf.set('2-85','1-55');
  scene.feedLabels.get(raid.querySelector('.when'))();
  const home=read(raid);
  store.planets.set('2-85',{id:'2-85',name:'Dawn'});
  scene.feedLabels.get(raid.querySelector('.when'))();
  jump.querySelector('button.what').click();
  battle.querySelector('.feed-watch').click();
  raid.click();
  scene.warm('2-84',1);
  scene.renderHot();
  const hot=scene.hotEl.querySelector('button');
  hot.click();
  return {unknown,home,rows:rows.map(read),hot:hot.title,trips,routes};
}

const site=await serveSite();
try {
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(site.base).hostname));
  const browser=await openBrowser({w:1280,h:800,dpr:1},{siteBase:site.base,
    init:'('+offline+')();localStorage.setItem("structs.muted","1");',
    flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  try {
    await browser.send('Network.setBlockedURLs',{urls:['https://*','wss://*']});
    await browser.send('Page.navigate',{url:site.base+'/galaxy'});
    for (let i=0;i<200;i++) {
      if (await browser.evaluate("!!window.__structs?.screens().galaxy?.feedEl && !document.querySelector('#boot')")) break;
      await sleep(70);
    }
    const result=await browser.evaluate('('+exercise+')()');
    assert.deepEqual(browser.problems,[]);
    const {unknown,home,rows,hot,trips,routes}=result;
    for (const [line,hover,label] of [unknown,home,...rows]) {
      assert.equal(label,hover);
      assert.doesNotMatch(line+hover,/\d+-\d+|slot\s*#?\d+|block #|tm\.event/i);
    }
    assert.match(unknown[1],/Fly to an uncharted world/);
    assert.match(home[1],/Fly to Lyra’s world/);
    assert.match(rows[0][0],/Lyra.*Rill/);
    assert.match(rows[0][1],/Lyra's fleet jumped to Rill\nFly to Rill/);
    assert.match(rows[1][1],/began a raid on Dawn\nFly to Dawn/);
    assert.match(rows[3][0],/Rill.*SPENT/);
    assert.doesNotMatch(rows[5][1],/Fly to/);
    assert.match(rows[6][1],/3 dmg, blocked/);
    assert.equal(hot,'Fly to Rill');
    assert.deepEqual(trips,[['2-84',true],['2-85',true],['2-84',true]]);
    assert.deepEqual(routes,['/combat/'+'A'.repeat(64)]);
    console.log('Galaxy news names, delayed survey, flight links and separate replay passed');
  } finally {await browser.close();}
} finally {await site.close();}
