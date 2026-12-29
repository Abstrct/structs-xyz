/** Run after studio:helion-moments. All marks below belong to a robot.
 * Intercept the download so they can never enter a player's results. */
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { openBrowser, sleep } from './cdp.mjs';

const shores=process.argv.includes('--shores');
const count=shores?14:6;
const page=pathToFileURL('studio/reports/'+(shores?'both-shores':'first-move')+'/index.html').href;
const shots=process.env.STUDIO_MOMENTS_SHOTS;
if (shots) mkdirSync(shots,{recursive:true});
for (const [w,h,mobile] of [[1360,900,false],[320,568,true],[844,390,true]]) {
  const b=await openBrowser({w,h,mobile},{flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const read=expr=>b.evaluate(expr);
    const wait=async expr=>{
      for (let i=0;i<100;i++) {
        if (await read(expr)) return;
        await sleep(80);
      }
      throw Error('Timeout at '+w+' · '+expr);
    };
    const snap=async name=>{
      if (shots) writeFileSync(shots+'/'+name+'-'+w+'.jpg',await b.shot('jpeg',91));
    };
    const click=selector=>read('document.querySelector('+JSON.stringify(selector)+').click()');
    const key=async (key,code)=>{
      for(const type of ['keyDown','keyUp'])
        await b.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code,
          text:key==='Enter' && type==='keyDown'?'\r':undefined});
    };
    const home="document.querySelectorAll('.roles button').length==="+count;
    const fit=async()=>assert.ok(await read('document.documentElement.scrollWidth<=innerWidth+1'),'Overflow at '+w);
    const aligned=async where=>{
      const [x,y]=await read(`(()=>{
        const box=document.querySelector('${where} .shot');
        const image=box.querySelector('img').getBoundingClientRect(),pin=box.querySelector('i').getBoundingClientRect();
        return [(pin.left+pin.width/2-image.left)/image.width,(pin.top+pin.height/2-image.top)/image.height];
      })()`);
      assert.ok(Math.abs(x-.37)<.02 && Math.abs(y-.65)<.02,'Marker moved at '+w+' in '+where);
    };
    await b.send('Page.navigate',{url:page});
    await wait(home);
    assert.equal(await read("document.querySelector('main>small').textContent"),
      count+(shores?' encounters':' viewpoints')+' / '+(2*count)+' moments');
    await read(`(()=>{
      window.testBlobs=[];
      URL.createObjectURL=blob=>(testBlobs.push(blob),'blob:test');
      HTMLAnchorElement.prototype.click=function(){};
    })()`);
    await fit();
    await snap('entry');
    for (let i=1;i<=count;i++) {
      await click('.roles button:nth-child('+i+')');
      await click('main button.main');
      for (let j=0;j<2;j++) {
        await wait("document.querySelector('.turn img')?.naturalWidth && document.querySelector('.turn button:enabled')");
        await fit();
        const bad=await read(`[...document.images].filter(img=>!(Math.abs(img.width*img.naturalHeight/img.naturalWidth-img.height)<3))
          .map(img=>[img.width,img.height,img.naturalWidth,img.naturalHeight,img.parentElement.className])`);
        assert.deepEqual(bad,[],'Distorted image at '+w+', pair '+i+', frame '+(j+1)+' '+JSON.stringify(bad));
        assert.ok(await read(`[...document.images].every(img=>img.closest('.shot').classList.contains('wide')===
          (img.naturalWidth>img.naturalHeight))`),'Choose layout before enabling controls');
        if (mobile && w>h)
          assert.ok(await read("document.querySelector('.turn img').getBoundingClientRect().bottom<=innerHeight"),'Cropped landscape frame');
        if (mobile && w<h)
          assert.ok(await read("document.querySelector('.turn .row').getBoundingClientRect().bottom<=innerHeight"),
            'Scroll needed to reach the choices for pair '+i+', frame '+(j+1));
        if (i===1 || i===count || shores && i===2) await snap('frame-'+i+'-'+j);
        if (j) {
          if(i===1) {
            await click('#back');
            await click('.roles button:first-child');
            await click('main button.main');
            await wait("document.querySelector('.turn button:enabled')");
          }
          await click('.turn .zoom');
          if(i===1) await key('Escape',27);
          else await click('dialog[open] button');
          await wait("!document.querySelector('dialog')");
          await click('.turn button:nth-child(2)');
          continue;
        }
        const large=i%2===1;
        if (large) {
          await click('.turn .zoom');
          await wait("document.querySelector('dialog[open] img')?.naturalWidth");
          await read(`(()=>{
            const d=document.querySelector('dialog[open]'),img=d.querySelector('img');
            d.scrollTop=img.height*.65-innerHeight/2;
            d.scrollLeft=img.width*.37-innerWidth/2;
          })()`);
          if (mobile && w>h) assert.ok(await read("document.querySelector('dialog[open]').scrollTop>0"));
          if (i===1) await snap('full');
        }
        const point=await read(`(()=>{
          const r=document.querySelector('${large?'dialog[open]':'.turn'} img').getBoundingClientRect();
          return {x:r.left+r.width*.37,y:r.top+r.height*.65};
        })()`);
        if (mobile) {
          await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
          await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        } else {
          for (const type of ['mousePressed','mouseReleased'])
            await b.send('Input.dispatchMouseEvent',{...point,button:'left',type,clickCount:1});
        }
        await wait("document.querySelector('main button.main')?.textContent.includes('next')");
        await wait("!document.querySelector('dialog')");
        if(i===1) {
          await click('#back');
          await wait(home);
          await click('main>button:last-child');
          const partial=JSON.parse(await read('testBlobs.at(-1).text()')).samples;
          assert.equal(partial.length,1);
          assert.equal(partial[0].answers.length,1);
          assert.equal(partial[0].answers[0].response,'Tapped');
          await click('.roles button:first-child');
          await wait("document.querySelector('main button.main')?.textContent.includes('next')");
        }
        await click('main button.main');
      }
      await wait("document.querySelectorAll('figure img').length===2 && [...document.images].every(x=>x.naturalWidth)");
      await fit();
      assert.equal(await read("document.querySelectorAll('figure i').length"),1);
      await aligned('figure');
      await click('figure .zoom');
      await wait("document.querySelector('dialog[open] img')?.naturalWidth>0");
      await aligned('dialog[open]');
      await click('dialog[open] button');
      await wait("!document.querySelector('dialog')");
      await read(`(()=>{const s=document.querySelector('figure select');s.selectedIndex=2;s.dispatchEvent(new Event('change'))})()`);
      if (i===count) await snap('review');
      await click('#back');
      await wait(home);
    }
    await click('main>button:last-child');
    const payload=await read('testBlobs.at(-1).text()');
    const {samples}=JSON.parse(payload);
    assert.equal(samples.length,count);
    assert.equal(samples[0].answers[1].views,2);
    for (const {answers} of samples) {
      assert.equal(answers.length,2);
      const [tap,waited]=answers;
      assert.ok(tap.seconds>=0);
      assert.equal(tap.views,1);
      assert.ok(Math.abs(tap.tapPercent.x-37)<2 && Math.abs(tap.tapPercent.y-65)<2);
      assert.equal(tap.rating,'Needed a clue');
      assert.equal(waited.response,'Wait');
    }
    assert.doesNotMatch(payload,/structs1|data:image/);
    await b.send('Page.reload',{ignoreCache:true});
    await sleep(250);
    await wait(home);
    assert.equal(await read("!!document.querySelector('main>button:last-child')"),false);
    await click('.roles button:first-child');
    await click('main button.main');
    for(const index of [1,3]) {
      await wait("document.querySelector('.turn button:enabled')");
      await read("document.querySelector('.turn button:nth-child("+index+")').focus()");
      await key('Enter',13);
      if(index===1) {
        await wait("document.querySelector('main button.main')?.textContent.includes('next')");
        await click('main button.main');
      }
    }
    await wait("document.querySelectorAll('figure').length===2");
    assert.equal(await read("document.querySelectorAll('figure i').length"),0);
    assert.match(await read("document.querySelector('figure:first-child small').textContent"),/^Spoken move/);
    assert.match(await read("document.querySelector('figure:last-child small').textContent"),/^Unsure/);
    assert.deepEqual(b.problems,[]);
    console.log(w,shores?'· Both shores':'· First move','· enlarged taps, partial export, resume, keyboard choices and clean reload');
  } finally {
    await b.close();
  }
}
