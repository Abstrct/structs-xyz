// Only served by the loopback practice host, never from a production build.
const practiceDrill=new URLSearchParams(location.search).has('drill');
history.replaceState(null,'','/command');
if (navigator.serviceWorker) navigator.serviceWorker.register=async()=>{};
window.addEventListener('DOMContentLoaded',async()=>{
  const dock=document.createElement('aside');
  dock.id='shift-preview';
  dock.innerHTML='<strong>Offline practice</strong><select aria-label="Practice scene">'+
    ['01 · Blockade','02 · Clear orbit','03 · Last vein','04 · New world','04 · Empty hold','Last watts','Guard drill'].map((name,i)=>
      '<option value="'+i+'">'+name+'</option>').join('')+'</select><button>Next</button><button id="flyby" hidden>Flyby</button>';
  const title=dock.querySelector('strong'), list=dock.querySelector('select'), next=dock.querySelector('button');
  const fly=dock.querySelector('#flyby');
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
  // Reserve the actual wrapped height in the practice bar, not over the
  // fleet. The camera uses the same inset when placing selectable pins.
  const result=document.createElement('output');
  result.id='flyby-result';
  result.hidden=true;
  result.setAttribute('aria-atomic','true');
  result.style.cssText='position:absolute;inset:auto 0 0;text-align:center;line-height:1.4;padding:2px 4px 5px';
  dock.append(result);
  const base=getComputedStyle(document.documentElement).getPropertyValue('--trial');
  const reserve=()=>{
    const h=result.offsetHeight;
    dock.style.paddingBottom=h?h+'px':'';
    document.documentElement.style.setProperty('--trial',h?'calc('+base+' + '+h+'px)':'');
    x.screens().live?.frame();
  };
  new ResizeObserver(reserve).observe(result);
  const report=outcome=>{
    result.replaceChildren();
    if (outcome) {
      const {hit,damage,reply,bomber}=outcome;
      const part=(text,color)=>{
        const span=document.createElement('span');
        span.style.cssText='display:inline-block;margin-inline:5px;color:'+color;
        span.textContent=text;
        return span;
      };
      result.append(part(hit.name+' lost '+damage+' HP · '+hit.health+'/'+hit.max,'#ffce6c'),' ',
        part(bomber.name+' · '+bomber.health+'/'+bomber.max+' HP','#fff'),' ',
        part(reply.length?reply.join(' + ')+' fired back':'No return fire','#8df9da'));
    }
    result.hidden=!outcome;
    reserve();
  };
  let count=0,scene=0,visit=0;
  fly.onclick=async()=>{
    const v=x.screens().live;
    if (v?.pending || !v?.active || scene!==6 || x.txq.jobs.length || document.querySelector('.confirm-back,.modal-back')) return;
    if (fly.textContent==='Inspect') return v.enterField('planet','5-15');
    const here=visit;
    fly.textContent='Incoming';
    fly.disabled=true;
    const done=await window.fixture.guardTrial.flyby();
    if (visit===here) {
      // The visitor has left. Update the harbor with the flight result
      // immediately, before the next periodic refresh of the bridge.
      if (done) v.paint();
      report(done);
      fly.textContent=done?'Inspect':'Flyby';
      fly.disabled=false;
    }
  };
  const play=()=>{
    const v=x.screens().live;
    if (document.querySelector('.confirm-back,.modal-back') || !x.txq.paused || v?.pending) {
      list.value=String(scene);
      return;
    }
    const here=++visit;
    if (!result.hidden) report();
    count=orders.length;
    scene=Number(list.value);
    fly.hidden=scene!==6;
    fly.textContent='Flyby';
    fly.disabled=false;
    if (v?.active) v.choose('now');
    else x.navigate('/live/'+p.playerId);
    window.shiftChapter(scene);
    if (scene===6) void (async()=>{
      // Same read-only design preview a commander can accept from a
      // crewmate. The exercise has no sender and sends no chat message.
      const fresh=()=>here===visit && scene===6 && x.txq.paused && p.address==='fixture';
      for (let i=0;i<180 && fresh();i++) {
        const bridge=x.screens().live;
        if (bridge?.active && bridge.p?.structs.has('5-15') && !bridge.pending) {
          await bridge.enterField('planet','5-15',false,0,{typeId:8,layer:'land',fresh});
          return;
        }
        await wait(100);
      }
    })();
    next.textContent=scene>=5?'Reset':scene>=3?'Restart':'Next';
    title.textContent='Offline practice';
  };
  dock.onkeydown=e=>e.stopPropagation();
  list.onchange=play;
  next.onclick=()=>{
    if (scene<5) list.value=scene>=3?'0':String(scene+1);
    play();
  };
  if (practiceDrill) {list.value='6';play();}
  setInterval(()=>{
    if (document.hidden) return;
    while (orders.length>count) {
      if (scene!==6) title.textContent='Practice order';
      const job=orders[count++];
      if (scene!==6 && job.msgs[0].typeUrl.endsWith('.MsgPlanetExplore')) {list.value='3';play();}
      else if (stageOrder(job)===false) {
        title.textContent='Guard orders only';
        const here=visit;
        setTimeout(()=>{if (visit===here) title.textContent='Offline practice';},2800);
      }
    }
  },300);
  setInterval(()=>{if(!document.hidden)touch();},8000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)touch();});
});
