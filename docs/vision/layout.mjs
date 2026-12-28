// Optional headless layout sweep. Run from the repository root with Chrome installed.
// Pass a directory to also save selected screenshot previews.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openBrowser } from '../../scripts/studio/cdp.mjs';
import assert from 'node:assert/strict';

const snapshots = process.argv[2];
if (snapshots) mkdirSync(snapshots, { recursive: true });
const site = new URL('index.html', import.meta.url).href;
const b = await openBrowser({w:1440,h:960}, {flags:['--disable-background-networking']});
const show = async id => {
  await b.evaluate(`(async()=> {
    render('#'+${JSON.stringify(id)});
    const image=new Image();
    if (current) {image.src=art(current.art); await image.decode()}
    await Promise.all([...document.images].map(i=>i.decode()));
    await document.fonts.ready;
    await new Promise(requestAnimationFrame);
  })()`);
};
try {
  await b.send('Page.navigate',{url:site});
  await b.evaluate('document.readyState==="complete" ? true : new Promise(resolve=>window.addEventListener("load",()=>resolve(true)))');
  const [ids,nodes,names] = await b.evaluate('[frames.map(f=>f.id),places,messages.map(m=>m.name)]');
  const issues = [];
  for(const [w,h] of [[1440,960],[1024,768],[768,1024],[640,480],[390,844],[320,640]]) {
    await b.send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:w<=390});
    await show('console');
    const choose = async (key, capture='')=>{
      const state = await b.evaluate(`(async () => {
        document.querySelector('[data-act="${key}"]').click();
        await Promise.all([...document.images].map(i=>i.decode()));
        await document.fonts.ready;
        await new Promise(requestAnimationFrame);
        if (document.documentElement.scrollWidth>innerWidth+1) throw Error('Console overflow at ${w}, ${key}');
        return shift;
      })()`);
      if (snapshots && capture) {
        await b.evaluate('scrollTo(0,0)');
        writeFileSync(join(snapshots,w+'-'+capture+'.jpg'),await b.shot('jpeg',91));
      }
      return state;
    };
    await choose('reset','console');
    await choose('contact');
    await choose('fleet');
    await choose('crew','crew');
    await choose('hull9');
    await choose('Land');
    await choose('hull10');
    await choose('Space');
    await choose('Air');
    assert.equal((await choose('save')).response,'draft');
    await choose('audience');
    assert.equal((await choose('rig')).response,'draft');
    await choose('clear');
    await choose('review');
    assert.equal((await choose('crew')).phase,'ready');
    await choose('audience');
    await choose('post');
    await choose('reply','reply');
    await choose('home');
    await choose('review');
    assert.equal((await choose('send')).phase,'sent');
    assert.equal((await choose('settle')).phase,'done');
    const record = await choose('log','record');
    assert.equal(record.response,'reply');
    await choose('reset');
    await choose('clear');
    assert.equal((await choose('miss')).phase,'missed');
    await choose('reset');
    await choose('crew');
    assert.equal((await choose('save')).hull,9);
    await choose('audience');
    await choose('post');
    await choose('reply');
    assert(await b.evaluate('document.querySelector(".inspection p").innerText.includes("Tank")'));
    await show('week');
    const step = async (key,capture='')=>{
      const s=await b.evaluate(`(async()=>{
        document.querySelector('[data-choice="${key}"]').click();
        await document.fonts.ready;
        await new Promise(requestAnimationFrame);
        if (document.documentElement.scrollWidth>innerWidth+1) throw Error('Rehearsal overflow at ${w}, ${key}');
        return rehearsal(practiceChoices);
      })()`);
      if (snapshots && capture) {
        await b.evaluate('scrollTo(0,0)');
        writeFileSync(join(snapshots,w+'-'+capture+'.jpg'),await b.shot('jpeg',91));
      }
      return s;
    };
    await step('restart','week');
    await step('today');
    await step('dig','choice');
    await step('fly');
    assert.equal((await step('fast','result')).lost,1);
    assert.equal((await step('alternate')).stored,4);
    await step('rewind');
    await step('stay');
    assert.equal((await step('slow')).stored,1);
    await step('restart');
    await step('tomorrow');
    await step('pause');
    await step('fly');
    assert.equal((await step('fast')).before.greybox,5);
    await step('restart');
    for(const id of [...ids,...nodes.map(s=>'map/'+s),'messages','messages/MsgPlanetExplore']) {
      await show(id);
      const errors = await b.evaluate(`(()=>{
        const errors=[],rect=q=>document.querySelector(q)?.getBoundingClientRect();
        const overlap=(a,b)=>a&&b&&a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom;
        if(document.documentElement.scrollWidth>innerWidth+1) errors.push('page overflow');
        if(overlap(rect('.mode'),rect('.pilot'))) errors.push('mode overlaps pilot');
        if(overlap(rect('.script h1'),rect('.location'))) errors.push('location overlaps title');
        for(const q of ['.reading','.instrument','.range','.cargo','.unit b','.contact']) {
          if(overlap(rect('.script p'),rect(q))) errors.push('text overlaps '+q);
        }
        if(rect('.graph') && innerWidth>760 && document.querySelectorAll('#edges path').length<6) errors.push('edges missing');
        return errors;
      })()`);
      if(errors.length) issues.push({w,id,errors});
      if(snapshots && [1440,390].includes(w) && ['return','pilot','climb','dive','rally','fifth','wreck','site','fit','leave','orbit','safe','guard','first','full','rent','aim','horizon','map/shift','map/sail','messages'].includes(id)) {
        writeFileSync(join(snapshots,w+'-'+id.replace('/','-')+'.jpg'),await b.shot('jpeg',91));
      }
    }
    console.log(w+' × '+h+' checked');
  }
  await show('messages');
  assert.equal(await b.evaluate('document.querySelectorAll(".row").length'),names.length);
  assert.equal(await b.evaluate(`(()=>{
    const input=document.querySelector('#term');
    input.value="MsgFleetMove";input.dispatchEvent(new Event("input"));
    return document.querySelector(".row")?.hash;
  })()`),'#messages/MsgFleetMove');
  await show('return');
  await b.evaluate('document.querySelector(".choices a").click()');
  assert.equal(await b.evaluate('location.hash'),'#orbit');
  await b.send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight'});
  assert.equal(await b.evaluate('location.hash'),'#contact');
  assert.deepEqual(b.problems, []);
  assert.deepEqual(issues, []);
  console.log('Passed frame, graph, asset, search, branch and keyboard checks.');
} finally { await b.close(); }
