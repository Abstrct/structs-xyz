// Run from the project root with node --import tsx docs/vision/roadmap-check.mjs [screenshot-directory].
import {strict as assert} from 'node:assert';
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {openBrowser} from '../../scripts/studio/cdp.mjs';
import {AMBITS, canTargetAmbit, typeOf} from '../../src/data/catalogue.ts';
import {connectionShare, parsePower, substationUsable} from '../../src/game/economy.ts';

const shots=process.argv[2];
if (shots) mkdirSync(shots,{recursive:true});
const site=new URL('roadmap.html',import.meta.url).href;
const b=await openBrowser({w:1440,h:980,dpr:1},{flags:['--mute-audio','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
const run=expr=>b.evaluate(expr);
const visit=async id=>{
  await run(`(async()=>{location.hash='#${id}';page();await Promise.all([...document.images].map(i=>i.decode()));await document.fonts.ready;await new Promise(requestAnimationFrame)})()`);
  assert.equal(await run('document.querySelector("section:not([hidden])").dataset.page'),id);
};
const capture=async (name,w)=>{
  if (shots && [1440,390].includes(w)) writeFileSync(join(shots,'roadmap-'+w+'-'+name+'.jpg'),await b.shot('jpeg',92));
};
try {
  await b.send('Network.setBlockedURLs',{urls:['http://*','https://*']});
  await b.send('Page.navigate',{url:site});
  await run('document.readyState==="complete" ? true : new Promise(done=>window.addEventListener("load",()=>done(true)))');
  for (const [w,h] of [[1440,980],[1024,768],[768,1024],[640,480],[390,844],[320,568]]) {
    await b.send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:w<=390});
    const check=async place=>assert.equal(await run('document.documentElement.scrollWidth<=innerWidth+1'),true,'Overflow at '+place+' '+w);
    await visit('year');
    assert.equal(await run("document.querySelectorAll('#quarters button').length"),12);
    for(let i=0;i<12;i++) {
      await run("document.querySelectorAll('#quarters button')["+i+"].click()");
      assert.equal(await run("find('#month h3').textContent===months["+i+"][1]"),true);
      if (w<=720) assert.equal(await run("find('#month').parentElement.contains(find('#quarters [aria-pressed=true]'))"),true);
      if (w>720 && w<=1100) assert.equal(await run("[...find('#quarters').children].indexOf(find('#month'))"),i<6?2:4);
      await check('month '+i);
      if (!i) await capture('year',w);
    }
    await visit('crew');
    for(let i=0;i<6;i++) {
      await run("document.querySelectorAll('#roles button')["+i+"].click()");
      await run('Promise.all([...document.images].map(i=>i.decode())).then(()=>true)');
      assert.equal(await run("find('#seat h2').textContent===seats["+i+"][1]"),true);
      await check('seat '+i);
      if (i===2) await capture('crew',w);
      if (!i) await capture('new',w);
    }
    await visit('layers');
    for (const sub of [false,true]) {
      if (await run("find('#sub').checked")!==sub) await run("find('#sub').click()");
      for(const [i,to] of AMBITS.entries()) {
        await run("document.querySelectorAll('#sky button')["+i+"].click()");
        const threats=[[10,'land'],...(sub?[[13,'water']]:[])];
        assert.deepEqual(await run("[...document.querySelectorAll('.threat strong')].map(x=>x.textContent==='In range')"),
          threats.map(([type,from])=>canTargetAmbit(typeOf(type),'primaryWeapon',from,to)));
        assert.equal(await run("find('#reach').textContent.includes('Can intercept')"),to==='space');
        await check(to);
        if (sub && i===3) await capture('layers',w);
      }
    }
    await visit('power');
    for(let state=0;state<3;state++) for(const depot of [false,true]) for(const cannon of [false,true]){
      await run("document.querySelectorAll('#feed button')["+state+"].click()");
      for (const [key,value] of Object.entries({depot,cannon})) {
        if (await run("find('#"+key+"').checked")!==value) await run("find('#"+key+"').click()");
      }
      const supply=state===2?substationUsable(parsePower('1 kW')):0n;
      const share=Number(connectionShare(supply,0n,depot?5n:4n))/1000;
      const balance=300+share+((cannon?typeOf(19).passiveDraw:0)-typeOf(15).passiveDraw)/1000;
      assert.equal(await run("find('#watts h2').textContent"),Math.abs(balance)+' W '+(balance<0?'short':'left after startup'));
      await check('power');
      if (state===2 && depot && !cannon) await capture('power',w);
    }
    console.log(w+' × '+h+' · 12 months, 6 roles, 8 layer matchups, 12 power cases passed');
  }
  assert.deepEqual(b.problems,[]);
} finally {await b.close();}
