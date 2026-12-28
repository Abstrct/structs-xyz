// Browser side of the studio viewer. Retain the game's own camera gestures,
// combat models, sky, production and particle simulation for every frame.
const replaying=location.search==='?replay';
history.replaceState(null,'','/command');
// Keep this temporary viewer out of the installed game's offline cache.
if (navigator.serviceWorker) navigator.serviceWorker.register=async()=>{};
let keys;
window.addEventListener('keydown',event=>{
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  event.stopImmediatePropagation();
  if (!event.repeat) keys?.(event);
},true);

window.addEventListener('DOMContentLoaded',async()=>{
  document.title='Helion · Offline harbor replay';
  const viewer=document.createElement('main');
  viewer.id='watch';
  viewer.innerHTML=`
    <header><div><strong>HELION</strong><small>Offline replay</small></div>
      <button id="center" title="Reset camera (R)">Center view</button>
      <button id="clean" title="Hide controls (H)">Hide controls</button></header>
    <footer>
      <section aria-live="polite"><small id="phase">Home orbit</small>
        <h1>Approaching Helion</h1><p>Preparing the harbor…</p></section>
      <button id="play" disabled>Loading</button>
    </footer>`;
  document.body.append(viewer);
  const $=s=>viewer.querySelector(s);
  const play=$('#play');
  const tell=(phase,title,line)=>{
    $('#phase').textContent=phase;
    $('h1').textContent=title;
    $('p').textContent=line;
  };
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const wait=async test=>{
    for (let n=0;n<400;n++) {
      if (test()) return;
      await sleep(50);
    }
    throw Error('Offline replay timed out');
  };
  const fail=error=>{
    console.error(error);
    tell('Offline replay','Harbor unavailable','Reload this page to try again.');
    viewer.classList.remove('quiet');
    play.disabled=false;
    play.textContent='Reload';
    play.onclick=()=>location.reload();
  };
  try {
    await wait(()=>window.__structs && !document.getElementById('boot'));
    const x=window.__structs;
    if (x.wallet.state!=='empty' || !document.querySelector('.lf-guest')) throw Error('A fresh guest session is required');
    loadColony();
    const {p,touch,foes}=window.fixture, trial=window.battleTrial;
    if (p.account!==-1 || !x.txq.paused) throw Error('Expected a spectator');
    foes.get('5-90').health=4;
    p.structs.get('5-14').health=4;
    touch();
    await wait(()=>x.screens().live?.world.patrol && !x.engine.materializeT);
    const scene=x.screens().live, world=scene.world;
    scene.choose('home','','',true);
    scene.hide();
    // Move just the native gesture surface out of the hidden bridge.
    viewer.prepend(scene.root.querySelector('.hl-world'));
    history.replaceState(null,'','/');
    document.title='Helion · Offline harbor replay';
    scene.hide=()=>viewer.classList.toggle('quiet');
    $('#clean').onclick=scene.hide;
    $('#center').onclick=()=>world.center();
    keys=event=>{
      if (event.code==='KeyH') scene.hide();
      if (event.code==='KeyR') world.center();
      if (event.code==='Escape') viewer.classList.remove('quiet');
      if (event.code==='Space' && event.target.tagName!=='BUTTON') {event.preventDefault();play.click();}
    };
    setInterval(touch,8000);
    const sequence=['block','return','miss','planet','armor','channel','bomb','burst','finish'];
    let hold=false;
    const run=async()=>{
      play.textContent='Hold after shot';
      play.onclick=()=>{
        hold=!hold;
        play.textContent=hold?'Continue':'Hold after shot';
      };
      trial.arrive();
      tell('Incoming fleet','Lyra arrives','The harbor gates close. Spearpoint and Skylight move to defend the pier.');
      await sleep(2100);
      for (const [index,shot] of sequence.entries()) {
        while (hold || document.hidden) await sleep(100);
        trial.fire(shot);
        const height=p.readHeight;
        await wait(()=>world.battle?.latest===height);
        const battle=world.battle;
        let prior;
        while (battle.active) {
          const key=battle.active.id+battle.landed;
          if (key!==prior) {
            prior=key;
            tell((index+1)+' / '+sequence.length+'  ·  '+(battle.active.mount || 'Home orbit'),battle.title,battle.caption);
          }
          await new Promise(requestAnimationFrame);
        }
        trial.settle();
        await sleep(shot==='burst'?1350:790);
      }
      trial.clear();
      tell('Orbit clear','The harbor holds','Skylight was lost. Work resumes at the damaged extractor.');
      play.textContent='Replay raid';
      play.onclick=()=>location.replace('/?replay');
    };
    tell('Home orbit','Harbor watch','Drag to orbit. Pinch or scroll to zoom. Tap the world to hide controls.');
    play.disabled=false;
    play.textContent='Watch raid';
    play.onclick=()=>run().catch(fail);
    if (replaying) play.click();
  } catch (error) {fail(error);}
});
