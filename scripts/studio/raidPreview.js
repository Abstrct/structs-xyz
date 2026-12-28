// Browser side of the loopback practice build. Keep the live camera,
// gestures, target checks and controls. No keys or proof workers.
const frontier=!!document.documentElement.dataset.frontier;
history.replaceState(null,'','/command');
if (navigator.serviceWorker) navigator.serviceWorker.register=async()=>{};
window.addEventListener('keydown',event=>{
  if (event.key==='Escape' && !document.querySelector('.confirm-back')) {
    window.__structs?.screens().live?.field?.back();
  } else if (['Escape','Enter'].includes(event.key) && document.querySelector('.confirm-back')) return;
  if (frontier && ['Tab','Enter',' ','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)) return;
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
    throw Error('Practice couldn’t start. Restart to try again.');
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
    document.title=frontier?'Helion · Two fronts · Offline practice':'Helion · Offline raid practice';
    report('Helion → Rill · Launch when ready');
    const keepAlive=setInterval(()=>{if (!document.hidden) touch();},8000);
    document.addEventListener('visibilitychange',()=>{if (!document.hidden) touch();});
    let proof=false,alerted=false;
    const rejoin=document.createElement('button');
    rejoin.textContent='Rejoin raid';
    rejoin.className='practice-action';
    rejoin.dataset.k='practice-rejoin';
    rejoin.hidden=true;
    if (frontier) {
      rejoin.onclick=()=>{
        if (p.fleet.status==='away' && !scene.pending && !scene.field?.stage && !document.querySelector('.confirm-back')) {
          rejoin.hidden=true;
          scene.choose('fleet');
        }
      };
      bar.append(rejoin);
    }
    function contact() {
      if (!frontier || alerted || p.fleet.status!=='away') return;
      alerted=true;
      for (const step of p.steps.values()) Object.assign(step,{underRaid:true,submissionBlocker:'under_raid'});
      window.fixture.away(true);
      report('Lyra has reached Helion');
    }
    // The same player, cargo and hulls continue across the two fights.
    // Let a pilot stop at the pier, then commit each shot in the real field.
    async function standWatch() {
      const lyra=window.fixture.foes.get('5-90');
      const defenders=()=>[p.fleet.commandStruct,'5-4','5-2'].map(id=>p.structs.get(id))
        .filter(s=>s?.online && s.health>0 && !s.destroyed);
      const choice=(key,label)=>new Promise(resolve=>{
        const pin=scene.pin;
        const select=id=>{
          if (scene.pending || !x.txq.paused || document.hidden) return;
          if (id && !(key==='rig'?id==='5-14':defenders().some(s=>s.id===id))) return;
          delete document.body.dataset.practicePick;
          scene.pin=pin;
          rejoin.hidden=true;
          rejoin.onclick=null;
          touch();
          resolve(id);
        };
        // Let both an actual mesh and its matching accessible pin open
        // this rehearsal's next decision. Restore normal picking in battle.
        scene.pin=select;
        document.body.dataset.practicePick=key;
        rejoin.dataset.k='practice-'+key;
        rejoin.textContent=label;
        rejoin.hidden=false;
        rejoin.onclick=()=>select('');
      });
      const home=()=>p.fleet.locationId===p.planetId && p.fleet.status==='onStation';
      const busy=on=>document.body.classList.toggle('practice-busy',on);
      while (home() && lyra.health>0 && p.planet.Planet.locationListStart===lyra.locationId) {
        if (!defenders().length) {report('No ships in reach · Lyra holds orbit');return;}
        const id=await choice('defend','Defend');
        const hull=defenders().find(s=>!id || s.id===id);
        if (!hull) continue;
        document.body.classList.add('practice-defense');
        await scene.enterField('fleet',hull.id,true);
        report('Defend Helion · Target Lyra’s flagship');
        while (home() && lyra.health>0 && hull.health>0) {
          await sleep(120);
          if (document.hidden || !x.txq.paused || scene.pending) continue;
          const job=orders.find(j=>j.status==='waiting');
          if (!job) {
            if (scene.field?.phase!=='attack') break;
            continue;
          }
          const msg=job.msgs[0];
          if (!msg.typeUrl.endsWith('.MsgStructAttack') || msg.value.operatingStructId!==hull.id)
            throw Error('Only a defensive shot is available here.');
          busy(true);
          trial.defend(msg.value);
          if (job.status!=='success') throw Error('Practice shot did not settle.');
          await sleep(900);
          trial.settleDefense();
          await wait(()=>!scene.world.battle?.active && !scene.pending);
          if (lyra.health) {
            report('Lyra’s flagship · '+lyra.health+' HP left');
            scene.field?.recheck();
          }
          busy(false);
        }
        document.body.classList.remove('practice-defense');
        scene.choose('home','','',true);
      }
      if (!home() || p.planet.Planet.locationListStart || lyra.health>0) return;
      report('Orbit clear · '+p.ore+' ore safe');
      await choice('rig','Visit rig');
      await scene.enterField('planet','5-14');
      report('Lasersword working · Last step under way');
    }
    async function returnHome(text) {
      await sleep(2700);
      trial.home();
      await wait(()=>!scene.field && !scene.station);
      if (alerted) window.sceneLife.arrive();
      scene.choose('home','','',true);
      rejoin.hidden=true;
      document.body.classList.add('practice-end');
      report(alerted?p.ore+' ore home · Lyra is still in orbit':text);
      if (alerted) await standWatch();
      else clearInterval(keepAlive);
    }
    // setup() captures the normal game verbs locally. Process each approved
    // order just once, with travel and damage snapshots following the receipt.
    for (;;) {
      await sleep(170);
      if (document.hidden || !x.txq.paused || scene.pending) continue;
      if (frontier) {
        if (scene.field?.targets?.length) contact();
        rejoin.hidden=p.fleet.status!=='away' || !!scene.field?.stage;
      }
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
          report(frontier?'Select a ship and lock a target':'Break through the guard and disable the flagship');
        } else if (typeUrl.endsWith('.MsgStructAttack')) {
          contact();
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
