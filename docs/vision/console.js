// A self-contained example shift. Everything, including the log, lives in
// memory. Choosing the next observation is the only way time passes.
const startShift = () => ({
  page:'home', focus:'rig', phase:'held', response:'open', hull:9, target:'Air',
  log:[['18:04','Production report','Greybox is online. Submission held by a raid.'],
    ['18:00','Home reading','Spearpoint online at home. One visitor. All six stored ore guarded.'],
    ['17:52','Crew copy','Astrid identified Vesper as the visitor’s home. Ana offered to fly.'],
    ['Earlier','Inventory history','Two carried into Helion. Four mined here. One still buried.']]
});
let shift = startShift();
const phases = {
  held:['18:04','56 min','Held by raid'], ready:['18:39','21 min','Ready to submit'],
  check:['18:39','21 min','Review proof'], sent:['18:40','20 min','Proof pending'],
  done:['18:42','18 min','One secured'], missed:['19:03','New day','Run reset']
};
const replies = { open:'Cover Air from Land?', draft:'Private draft', review:'Check audience', post:'Copy posted', reply:'Sol replied' };
const control = (action,label,cls='',chosen) => `<button type="button" data-act="${action}" class="${cls}"${chosen===undefined?'':' aria-pressed="'+chosen+'"'}>${label}</button>`;
function rigControls() {
  const options = {
    held:['Guard up. Rig held.', 'Your flagship keeps all six ore out of reach. The visitor can still cost you five days of work. Keep computing. The proof must land by 19:00 local (00:00 UTC).',
      ['clear','See the next reading'],['crew','Help Astrid from here']],
    ready:['The visitor left.', 'The proof is ready. Auto-submit is off. Step six will turn one ore into one Alpha if it clears by 19:00 local.',
      ['review','Review one proof'],['miss','What if I miss reset?']],
    check:['Submit just this step?', 'Mira · 1-80 · Greybox on Helion. The reviewed proof is for today’s last step. Expected hold 6 → 5 ore. Vault 1 → 2 g. Auto-submit stays off.',
      ['send','Simulate submission'],['cancel','Cancel']],
    sent:['Waiting for the receipt.', 'Your proof was sent. The last confirmed reading still shows six ore. Check the result before trying anything else.',
      ['settle','Read the result'],['crew','Check the crew']],
    done:['One Alpha secured.', 'The completion at #5,032 matches the balances at #5,033. Five ore still need cover. Greybox can start another run at 19:00.',
      ['log','Inspect the record'],['crew','Check the crew']],
    missed:['The run reset.', 'No step was submitted before 19:00. All six ore are still here. A new run needs two charge and 500 W to start, plus a proof each day.',
      ['log','See what changed'],['crew','Check the crew']]
  };
  return options[shift.phase];
}
function controlPanel() {
  const {focus, phase} = shift;
  const other = {
    contact:['One visitor in orbit.', 'Astrid traced them to Vesper. Our guns can challenge their Command Ship. Their presence blocks rig submissions and personal depot trades. We have no confirmed theft.',
      ['rig','Inspect Greybox'],['fleet','Check fleet cover']],
    fleet:['Keep the flagship here?', 'Spearpoint is online at home. If you sail, all stored ore is open to theft. Ana offered to fly to Vesper. You can check her design here.',
      ['crew','Open her request'],['rig','Return to the rig']],
    cannon:['The cannon covers the apron.', 'It answers counterable hits on buildings. It can’t protect your flagship. Pausing frees 600 W and costs 13 shield and return fire.',
      ['fleet','Check the fleet'],['rig','Return to the rig']],
    mine:[phase==='missed'?'Finish mining today?':'Another ore tomorrow?', 'One seam left. The third credit adds another ore to guard. Resting the drill past its deadline breaks the mining streak. Greybox has its own clock.',
      ['rig','Look at the hold'],['crew','Take the maker call']]
  };
  const [title, detail, primary, secondary] = other[focus] || rigControls();
  const progress = phase==='done'?6:phase==='missed'?0:5;
  const heading = {rig:'Greybox · Refinery',contact:'Orbit',fleet:'Spearpoint · Fleet',cannon:'Lookout · Cannon',mine:'Lasersword · Extractor'};
  return `<aside class="inspection">
    <span class="eyebrow">${heading[focus]}</span>
    <h2>${title}</h2>
    <p>${detail}</p>
    ${focus==='rig' ? `<div class="gauge" aria-label="${progress} of 6 daily steps">${'<i></i>'.repeat(progress)}${'<i class="open"></i>'.repeat(6-progress)}<b>${progress} / 6${phase==='done'?' paid':''}</b></div>` : ''}
    <div class="orders">${control(...primary,'primary')}${control(...secondary,'secondary')}</div></aside>`;
}
function homeDeck() {
  const {focus,phase} = shift;
  const piece = (pos,type,label,caption) => control(pos,
    `<img alt="" src="models/${type}.webp"><span>${label}<small>${caption}</small></span>`,
    'piece '+pos,pos===focus);
  return `<div class="deck">
    <div class="apron">
      <div class="world"><span>Home &nbsp; / &nbsp; 2-80</span><h2>Helion</h2></div>
      ${piece('fleet',1,'Fleet','Home · Online')}
      ${phase==='held'?piece('contact',1,'Visitor','1 in orbit'):''}
      ${piece('mine',14,'Extractor',phase==='missed'?'2 / 3 · Due':'2 / 3 · Done')}
      ${piece('rig',15,'Refinery',phases[phase][2])}
      ${piece('cannon',19,'Cannon','Online')}
    </div>
    ${controlPanel()}
  </div>`;
}
function crewDeck() {
  const {response,hull,target} = shift;
  const fit = hull===10?target!=='Land':target==='Land';
  const trial = `<div class="trial">
    <div class="eyebrow">Yard test &nbsp; / &nbsp; Practice only</div>
    <div class="designs">${[9,10].map(id=>control('hull'+id,`<img src="models/${id}.webp" alt="">
      <strong>${id===10?'SAM Launcher':'Tank'}</strong>
      <small>75 W &nbsp; / &nbsp; ${id===10?5:3} charge</small>`,'design',id===hull)).join('')}</div>
    <div class="bands"><span>Target</span>${['Land','Air','Space'].map(s=>control(s,s,'band',s===target)).join('')}</div>
    <div class="range-result ${fit?'yes':''}">${fit?'✓ In range':'× Out of range'} &nbsp; · &nbsp; ${hull===10?'SAM':'Tank'} from Land to ${target}</div>
  </div>`;
  const warning = hull===9;
  const report = warning ? 'A Tank needs three charge but can only fire on Land. If they stay in Air, hold. I’d bring it if we expect them to dive.' :
    'Longshot covers Air and Space at five charge. It draws 75 W. Watch for a dive to Land between shots.';
  const prompts = {
    open:['Astrid needs a maker.', '“Ana has one Land slot and 80 W free. Can she hit their flagship in Air if it comes home?”',
      target==='Air'?['save',warning?'Save a warning':'Save a private reply']:['Air','Test the requested layer'],['home','Back to Helion']],
    draft:['Only you can see this.', report, ['audience','Review full post'],['discard','Edit the test']],
    review:['Share the whole copy?', 'As Mira to North Star’s joined lobby. This room may be public. The copy includes the full campaign, Vesper’s coordinates and your design. Anyone can forward it.',
      ['post','Simulate posting'],['private','Keep private']],
    post:['Posted to the lobby.', 'The example post was accepted. We don’t know who read it. Look for an explicit reply before giving the crew credit for using it.',
      ['reply','Open a later reply'],['home','Back to Helion']],
    reply:['Sol tested your design.', warning?'“You called it. I tried the Tank in practice and had to wait for them to dive. I told Ana to hold until the next scan.”':'“I tried Longshot. When I took the flagship down to Land between shots, the lock broke. I sent Ana the replay.”',
      ['log','See the thread'],['home','Back to Helion']]
  };
  const [title, detail, primary, secondary] = prompts[response];
  const thread = `<div class="thread-copy">
    <span class="eyebrow">Vesper &nbsp; / &nbsp; 2-42</span>
    <div>${face('Astrid')}<p><b>Astrid &nbsp; / &nbsp; Request</b>Which Land escort covers Air at Vesper?</p></div>
    <div>${face('Mira')}<p><b>Mira &nbsp; / &nbsp; Manufacturer</b>${report} Sol, can you try their side?</p></div>
    <div>${face('Sol')}<p><b>Sol &nbsp; / &nbsp; Pilot</b>${response==='reply'?'Tested the design in practice.':'Requested · No reply seen.'}</p></div>
    </div>`;
  return `<div class="deck">${response==='open'?trial:thread}
    <aside class="inspection"><span class="eyebrow">North Star &nbsp; / &nbsp; 2-42</span>
    <h2>${title}</h2><p>${detail}</p>
    <p class="evidence">${response==='open'?'Crew report · 17:52 · Unverified':replies[response]}</p>
    <div class="orders">${control(...primary,'primary')}${control(...secondary,'secondary')}</div></aside></div>`;
}
function recordDeck() {
  return `<div class="deck"><div class="logbook"><h2>Shift record</h2>
    ${shift.log.map(([t,source,event])=>`<div><time>${t}</time><p><b>${source}</b>${event}</p></div>`).join('')}</div>
    <aside class="inspection"><span class="eyebrow">Mira &nbsp; / &nbsp; This shift</span>
    <h2>${shift.phase==='done'?'Five to guard.':'Six to guard.'}</h2>
    <p>${shift.phase==='done'?'One confirmed completion changed the hold.':'No confirmed payout on this shift.'} ${shift.response==='reply'?'Sol reported a test in a direct reply.':'Crew reports are separate from order results.'}</p>
    <div class="orders">${control('rig','Check the refinery','primary')}${control('crew','Read the thread','secondary')}</div></aside></div>`;
}
function showConsole() {
  const {phase,page,response} = shift;
  const [time,reset,station] = phases[phase];
  const paid = phase==='done';
  const note = page==='crew'?['rig','Helion · Greybox',station+' · '+reset]:
    ['crew','Astrid · 2-42',replies[response]];
  const fixture = `<div class="bridge">
    <div class="mock"><b>Interactive storyboard</b> Fictional shift · Nothing leaves this page ${control('reset','↺ Restart')}</div>
    <div class="instruments">
      <div class="identity">${face('Mira')}<strong>Mira</strong></div>
      <nav aria-label="Console views">${[['home','Colony'],['crew','Crew'],['log','Record']].map(([key,label])=>control(key,label,'tab',key===page)).join('')}</nav>
      <dl>${[['Stored',paid?'5 ore':'6 ore'],['Vault',paid?'2 g':'1 g'],['Local',time],['Reset',reset]].map(([label,val])=>'<div><dt>'+label+'</dt><dd>'+val+'</dd></div>').join('')}</dl>
    </div>
    ${page==='crew'?crewDeck():page==='log'?recordDeck():homeDeck()}
    <div class="continuity">${control(note[0],'<strong>'+note[1]+'</strong><span>'+note[2]+' &nbsp; →</span>','ribbon')}
      ${link('map/'+(page==='crew'?'fit':page==='home'?'rig':'receipt'),'Trace this decision '+arrow,'more')}</div>
    </div>`;
  return fixture+`<section class="notes"><div><h2>Try a split shift</h2><p>Inspect the refinery. While you wait, help Astrid cover Air from a Land slot. Return to Helion and check the next reading.</p></div>
    <div><h2>Watch the evidence</h2><p>A private draft, a posted copy and a pilot reply are three different moments. Only a confirmed step changes the hold. Each example advances when you choose.</p></div>
    <div><h2>Design proposal</h2><p>This example adds single-proof review and a shared record. Refreshing clears your choices.</p>${link('return','Open the storyboard '+arrow,'more')}</div></section>`;
}
function advanceDemo(key) {
  const s = shift;
  const add = (title,detail)=>s.log.unshift([phases[s.phase][0],title,detail]);
  const phase = (p,title,detail)=>{s.phase=p;add(title,detail);};
  const reply = (r,title,detail)=>{s.response=r;if(title)add(title,detail);};
  switch(key) {
    case 'reset': shift=startShift(); break;
    case 'home': case 'crew': case 'log': s.page=key; break;
    case 'contact': case 'fleet': case 'mine': case 'rig': case 'cannon': s.page='home'; s.focus=key; break;
    case 'clear': phase('ready','Home reading','Visitor departed. Final submission is eligible.'); break;
    case 'miss': phase('missed','New window','The run reset. No ore converted.'); break;
    case 'review': s.phase='check'; break;
    case 'cancel': s.phase='ready'; break;
    case 'send': phase('sent','Order pending','One proof submitted for Helion’s refinery.'); break;
    case 'settle': phase('done','Completion · #5,032','One ore became one Alpha. Read #5,033 confirms five exposed.'); break;
    case 'hull9': case 'hull10': if(s.response==='open')s.hull=Number(key.slice(4)); break;
    case 'Land': case 'Air': case 'Space': s.target=key; break;
    case 'save': reply('draft','Local save',s.hull===9?'Tank range warning saved on this page.':'Longshot recommendation saved on this page.'); break;
    case 'discard': reply('open','Local edit','Reopened the trial. The draft is no longer ready.'); break;
    case 'audience': reply('review'); break;
    case 'private': reply('draft'); break;
    case 'post': reply('post','Lobby copy','Example post accepted. No read confirmation.'); break;
    case 'reply': reply('reply','Direct crew reply','Sol reported testing the Land approach.'); break;
  }
  // A fresh preview is required after leaving a commitment surface.
  if (s.phase==='check' && (s.page!=='home'||s.focus!=='rig')) s.phase='ready';
  if (s.response==='review' && s.page!=='crew') s.response='draft';
}
document.addEventListener('click',e=>{
  const button = e.target.closest('.bridge button[data-act]');
  if (!button) return;
  const key = button.dataset.act;
  advanceDemo(key);
  reader.innerHTML = showConsole();
  const target = reader.querySelector('button[data-act="'+key+'"][aria-pressed="true"]') || reader.querySelector('.inspection h2');
  target.setAttribute('tabindex',target.tagName==='BUTTON'?'0':'-1');
  target.focus({preventScroll:true});
  if (innerWidth<=760 && ['home','crew','log','reset','discard'].includes(key)) reader.scrollIntoView();
  else if (innerWidth<=760 && target.tagName==='H2') reader.querySelector('.inspection').scrollIntoView({block:'nearest'});
});
