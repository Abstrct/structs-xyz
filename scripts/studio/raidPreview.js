// Browser side of the loopback practice build. Keep the live camera,
// gestures, target checks and controls. No keys or proof workers.
history.replaceState(null,'','/command');
if (navigator.serviceWorker) navigator.serviceWorker.register=async()=>{};
window.addEventListener('keydown',event=>{
  if (event.key==='Escape' && !document.querySelector('.confirm-back')) {
    window.__structs?.screens().live?.field?.back();
  } else if (['Escape','Enter'].includes(event.key) && document.querySelector('.confirm-back')) return;
  event.stopImmediatePropagation();
},true);

window.addEventListener('DOMContentLoaded',async()=>{
  const bar=document.createElement('header');
  bar.id='practice';
  bar.innerHTML='<strong>Offline practice</strong><span role="status">Preparing Helion…</span>'+
    '<button data-k="practice-restart">Restart</button>';
  document.body.append(bar);
  bar.querySelector('button').onclick=()=>location.replace('/');
  const report=text=>{bar.querySelector('span').textContent=text;};
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const wait=async test=>{
    for (let i=0;i<500;i++) {
      if (test()) return;
      await sleep(60);
    }
    throw Error('The practice scene did not load. Rebuild the game and restart.');
  };
  try {
    await wait(()=>window.__structs && !document.getElementById('boot'));
    const x=window.__structs;
    if (x.wallet.state!=='empty' || x.txq.jobs.length || !document.querySelector('.lf-guest'))
      throw Error('Open practice in a fresh guest window.');
    loadPractice();
    const {p,orders,touch}=window.fixture, trial=window.raidTrial;
    if (p.address!=='fixture' || !x.txq.paused || x.pow.settings.enabled) throw Error('Practice is unavailable.');
    await wait(()=>x.screens().live?.active && document.querySelector('.voyage[data-mode=command]'));
    const scene=x.screens().live;
    await scene.start('raid',{planet:'2-89'});
    await wait(()=>document.querySelector('[data-k="review-launch"]'));
    document.title='Helion · Offline raid practice';
    report('Helion → Rill · Launch when ready');
    const keepAlive=setInterval(touch,8000);
    let proof=false;
    async function returnHome(text) {
      await sleep(2700);
      trial.home();
      await wait(()=>!scene.field && !scene.station);
      scene.choose('home','','',true);
      document.body.classList.add('practice-end');
      report(text);
      clearInterval(keepAlive);
    }
    // setup() captures the normal game verbs locally. Process each approved
    // order just once, with travel and damage snapshots following the receipt.
    for (;;) {
      await sleep(170);
      if (document.hidden || !x.txq.paused || scene.pending) continue;
      const job=orders.find(j=>j.status==='waiting');
      if (job) {
        const {typeUrl,value}=job.msgs[0];
        await sleep(420);
        if (typeUrl.endsWith('.MsgFleetMove') && value.destinationLocationId==='2-89') {
          report('Nova departs Helion');
          trial.sail();
          await sleep(800);
          trial.arrive();
          await wait(()=>scene.field?.phase==='raid' && !scene.field.stage.travelling);
          report('Break through the guard and disable the flagship');
        } else if (typeUrl.endsWith('.MsgStructAttack')) {
          trial.fire(value);
          await sleep(950);
          trial.settle();
          await wait(()=>!scene.field?.stage.beat);
          if (!p.fleet.commandStruct) {
            await returnHome('Command ship lost · Fleet returned to Helion');
            return;
          }
        } else if (typeUrl.endsWith('.MsgFleetMove') && value.destinationLocationId===p.planetId) {
          trial.recall();
          await returnHome('Fleet recalled · Home at Helion');
          return;
        } else throw Error('That order is unavailable in raid practice.');
        if (job.status!=='success') throw Error('Practice order did not settle.');
      } else if (p.raid?.status==='waiting') {
        // Simulate the wait and the helper's proof, without starting a worker.
        const left=Math.max(0,Number(p.raid.firstLegalHeight)-p.readHeight);
        report('Hold orbit · Breaching the shield');
        if (left) touch();
        else {
          p.raid.status='eligible';
          proof=true;
          report('Shield breached · Securing the ore');
          touch();
          await sleep(1200);
        }
      } else if (proof) {
        trial.win();
        await returnHome('Rill breached · 8 ore delivered to Helion');
        return;
      }
    }
  } catch (error) {
    report(error.message);
    console.error(error);
  }
});
