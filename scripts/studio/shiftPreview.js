// Only served by the loopback practice host, never from a production build.
history.replaceState(null,'','/command');
if (navigator.serviceWorker) navigator.serviceWorker.register=async()=>{};
window.addEventListener('DOMContentLoaded',async()=>{
  const dock=document.createElement('aside');
  dock.id='shift-preview';
  dock.innerHTML='<strong>Offline practice</strong><select aria-label="Practice scene">'+
    ['01 · Blockade','02 · Clear orbit','03 · Last vein','04 · New world'].map((name,i)=>
      '<option value="'+i+'">'+name+'</option>').join('')+'<option value="4">04 · Empty hold</option></select><button>Next</button>';
  const title=dock.querySelector('strong'), list=dock.querySelector('select'), next=dock.querySelector('button');
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  for(let i=0;i<200 && (!window.__structs || document.getElementById('boot') || !document.querySelector('.lf-guest'));i++) await wait(100);
  document.body.append(dock);
  const x=window.__structs;
  if (!x || x.wallet.state!=='empty' || x.txq.jobs.length || !document.querySelector('.lf-guest')) {
    dock.textContent='Practice needs a fresh guest window.';
    return;
  }
  loadPractice();
  const {p,touch,orders,stageOrder}=window.fixture;
  if (p.address!=='fixture' || !x.txq.paused || x.pow.settings.enabled) throw Error('Fixture unavailable');
  let count=0;
  const play=()=>{
    if (document.querySelector('.confirm-back') || !x.txq.paused) return;
    count=orders.length;
    const i=Number(list.value);
    const v=x.screens().live;
    if (v?.active && !v.pending) v.choose('now');
    else if (!v?.active) x.navigate('/live/'+p.playerId);
    window.shiftChapter(Math.min(i,3),i===4?0:2);
    next.textContent=i>=3?'Restart':'Next';
    title.textContent='Offline practice';
  };
  list.onchange=play;
  next.onclick=()=>{
    if (document.querySelector('.confirm-back')) return;
    list.value=Number(list.value)>=3?'0':String(Number(list.value)+1);
    play();
  };
  setInterval(()=>{
    if (document.hidden) return;
    while (orders.length>count) {
      title.textContent='Practice order';
      const job=orders[count++];
      if (job.msgs[0].typeUrl.endsWith('.MsgPlanetExplore')) {list.value='3';play();}
      else stageOrder(job);
    }
  },300);
  setInterval(()=>{if(!document.hidden)touch();},8000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)touch();});
});
