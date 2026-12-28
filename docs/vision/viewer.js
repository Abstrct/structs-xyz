// Local review surface. Hashes only select predefined scenes, nodes and rows.
const reader = document.querySelector('#reader');
const frames = boards.flat();
const places = Object.keys(decisions);
const byId = id => frames.find(frame => frame.id === id);
const serial = n => String(n).padStart(2, '0');
const art = name => '../../public/img/' + name + '.webp';
const selected = on => on ? ' aria-current="page"' : '';
const link = (path, label, cls = '') => `<a class="${cls}" href="#${path}">${label}</a>`;
const arrow = '<span aria-hidden="true">↗</span>';
const formats = {live:'Dedicated', partial:'Forge only', codec:'Governance'};
const roles = {
  Sol: [2, 12, 10, 1, 16], Mira: [4, 8, 2, 5, 38],
  Ana: [1, 3, 19, 1, 61], Astrid: [3, 18, 24, 3, 77]
};
function face(name) {
  const layers = ['background','body','arms','neck','head'].map((part,i) =>
    `<img alt="" src="${art('pfp/'+part+'/pfp_'+part+'_'+roles[name][i])}">`).join('');
  return `<span class="face" aria-hidden="true">${layers}</span>`;
}
const models = {'cmd-ship':1, 'sam-launcher':10, tank:9, starfighter:3};
function hull(name) {
  return `<span class="sprite" aria-hidden="true"><img alt="" src="models/${models[name]}.webp"></span>`;
}
const grid = (title, rows, cls = '') => `<div class="instrument ${cls}"><div class="instrument-label">${title}</div>${rows.map(r =>
  `<div class="reading">${r.split('|').map(v=>'<span>'+v+'</span>').join('')}</div>`).join('')}</div>`;
const dots = (n, cls) => '<span class="dots '+cls+'">'+ '<i></i>'.repeat(n) + '</span>';
function instrument(key) {
  switch (key) {
    case 'lock': case 'lost': case 'guard': {
      const guarded = key === 'guard', lost = key === 'lost';
      return `<div class="sight">
        <svg class="vector" viewBox="0 0 400 220" aria-hidden="true">
          <path d="M330 56 L${guarded ? '201 109' : '70 164'}" stroke="#ff996f" stroke-dasharray="7 5"/>
          <path d="M${guarded ? '70 164 L201 109' : '70 164 L190 187'}" stroke="#74ffdf" opacity="${guarded ? 1 : 0}"/>
        </svg>
        <div class="unit flag ${lost?'down':''}">${hull('cmd-ship')}<b>Flagship · ${lost?0:2} HP</b></div>
        <div class="unit escort ${guarded?'between':''}">${hull('starfighter')}<b>Escort · ${key==='lock'?3:1} HP</b></div>
        <div class="unit foe ${guarded?'down':''}">${hull('starfighter')}<b>${guarded?'Destroyed':lost?'Fired':'Lock'}</b></div>
      </div>`;
    }
    case 'orbit': return '<div class="orbit"><div class="contact">'+hull('cmd-ship')+'</div><b>Visitor · 1</b></div>';
    case 'proof': case 'one': case 'last': case 'safe': case 'cargo': {
      const count = {proof:6,one:1,last:2,safe:5,cargo:4}[key];
      const running = ['proof','last'].includes(key);
      const extra = running ? '<div class="steps">' + '<i></i>'.repeat(5) + '<i></i></div>Greybox · 5 of 6' : '';
      return `<div class="cargo"><div>${extra}</div><div>${dots(count, 'ore')} ${count} exposed</div></div>`;
    }
    case 'power': return grid('Power budget · preview',['Headroom|300 W','Greybox|−500 W','Shortfall|200 W'], 'warning');
    case 'share': return grid('Substation · one rental',['New capacity|1,000 W','After cut|900 W','4 × 225 W|25 W spare','5 × 180 W|20 W short'], 'warning');
    case 'rally': return grid('North Star · Two homes', ['Helion|Mira · 6 stored','Visitor|From Vesper','Vesper|4 reported','Ana|Offered to fly'], 'thread');
    case 'crew': return grid('Review full copy', ['Astrid|Question','Mira|Design + test','Open call|Pilot'], 'thread');
    case 'fit': return grid('Fleet slot · Land',[
      hull('tank') + 'Tank|Land|3 charge', hull('sam-launcher')+'SAM|Air + Space|5 charge',
      'Each|75 W|Build / run'], 'fit');
    case 'sam': case 'tank': case 'land': case 'space': {
      const land = key==='land', valid = key !== 'tank', sky = key==='space'?'Space':'Air';
      return `<div class="range ${valid?'hit':''} ${land?'rematch':''}">
        <svg class="vector" viewBox="0 0 400 220" aria-hidden="true"><path d="M72 176 L${land?'322 176':valid?'322 50':'178 123'}" stroke="${valid?'#7bffde':'#ff976a'}" stroke-dasharray="7 4"/></svg>
        <div class="lane sky">${sky}</div><div class="lane ground">Land</div>
        <div class="unit foe">${hull('cmd-ship')}</div>
        <div class="unit gun">${hull(key==='sam'?'sam-launcher':'tank')}</div>
        <b>${land?'Tank · In range':valid?'In range':'No reach'}</b></div>`;
    }
    case 'old': case 'full': return grid('Vesper · 2-42',[
      'Observation|3 h ago|'+(key==='old'?'Now':'#5,740'),
      'Exposed|4 ore|'+(key==='old'?'Unknown':'4 ore'),
      'Flagship|Away|'+(key==='old'?'Unknown':'Home · Air'),
      'Visitors|0 / 1|'+(key==='old'?'Unknown':'1 / 1')], key==='full'?'warning':'');
    case 'leave': return grid('Helion · Last manifest',[
      'Fleet|Travels','2 stored ore|Exposed','3 structures|Destroyed','5 daily steps|Lost'], 'warning');
    default: return '';
  }
}

function storyboard(frame) {
  const ch = boards.findIndex(group => group.includes(frame));
  const group = boards[ch], idx = group.indexOf(frame);
  const pointer = frames.indexOf(frame);
  const prev = frames[pointer-1] || frames.at(-1), next = frames[pointer+1] || frames[0];
  const node = decisions[frame.map];
  const messagesHere = frame.refs?.map(s => link('messages/Msg'+s,'Msg'+s,'code')).join('') || '';
  const hero = instrument(frame.visual);
  const titleClass = frame.title.length > 22 ? 'smaller' : '';
  return `<nav class="chapters" aria-label="Chapters">${chapters.map(([title],i)=>
    `<a href="#${boards[i][0].id}"${selected(i===ch)}><em>${serial(i+1)}</em>${title}</a>`).join('')}</nav>
    ${frame.id==='week' ? weekPage() : `<article class="scene ${hero?'has-art':''} art-${frame.art}" style="--plate:url('${art(frame.art)}')" aria-labelledby="headline">
      <div class="plate"></div>
      <div class="pilot">${face(frame.person)} <b>${frame.person}</b></div>
      <div class="mode">${frame.mode}</div>
      <div class="overlay">${hero}</div>
      <div class="script">
        <div class="location">${frame.place}</div>
        <div class="eyebrow"><i></i> ${frame.label}</div>
        <h1 class="${titleClass}" id="headline">${frame.title}</h1>
        <p>${frame.line}</p>
        <dl>${frame.metrics.map(s=>{const [k,v] = s.split('|');return '<div><dt>'+k+'</dt><dd>'+v+'</dd></div>';}).join('')}</dl>
        <nav class="choices" aria-label="Follow a choice">${Object.entries(frame.choices).map(([target, label],i)=>link(target,label+(i?'':' <span>→</span>'),i?'secondary':'primary')).join('')}</nav>
      </div>
      <span class="study">Storyboard &nbsp;/&nbsp; Fictional data</span>
    </article>`}
    <div class="strip">
      <div class="counter"><b>${serial(idx+1)} <small>/ ${serial(group.length)}</small></b><span>Frames</span></div>
      <nav class="takes" aria-label="Frames in this chapter">${group.map((x,i)=>`<a href="#${x.id}"${selected(x===frame)} title="${x.label}"><span style="background-image:url('${art(x.art)}')"><b>${serial(i+1)}</b></span><small>${x.label}</small></a>`).join('')}</nav>
      <nav class="stepper" aria-label="Step through all frames">${link(prev.id,'←<span class="sr">Previous frame</span>')}${link(next.id,'→<span class="sr">Next frame</span>')}</nav>
    </div>
    <section class="notes"><div><h2>Why this frame</h2><p>${frame.why}</p></div>
      <div><h2>Picture &amp; sound</h2><p>${frame.cue}</p></div>
      <div><h2>Console today</h2><p>${node.at}</p>
        ${link('map/'+frame.map,'Follow the decision '+arrow,'more')}
        ${messagesHere ? '<div class="refs"><span>Related protocol</span>'+messagesHere+'</div>':''}
      </div></section>
    <p class="quiet">Choose a response to branch. The arrows step through every frame, including alternate outcomes. All data and time cuts are illustrative. Protocol links describe related live actions only.</p>`;
}

const anchors = name => places.filter(id => relatedMessages(id).some(m=>m.name===name));
const sources = id => places.filter(key => id in decisions[key].next);
function mapPage(id) {
  const entry = decisions[id], nearby = relatedMessages(id);
  const relatedFrames = frames.filter(f=>f.map===id);
  const areas = [...new Set(places.map(key => decisions[key].area))];
  return `<div class="workbench">
    <div class="section-intro"><div><span class="eyebrow">Decision map &nbsp; / &nbsp; ${places.length} decisions</span>
      <h1>From evidence to action</h1></div>
      <label>Explore a decision<select id="node">${areas.map(area => '<optgroup label="'+area+'">'+places.filter(key=>decisions[key].area===area).map(key=>
        '<option value="'+key+'" '+(key===id?'selected':'')+'>'+decisions[key].title+'</option>').join('')+'</optgroup>').join('')}</select></label></div>
    <div class="graph">
      <section class="ins"><h2>01 &nbsp; Evidence to check</h2>
        ${entry.inputs.map(info=>{const [title,body] = info.split('|');return '<div class="port"><b>'+title+'</b>'+body+'</div>';}).join('')}</section>
      <div class="hub"><span class="eyebrow">${entry.area} &nbsp; / &nbsp; 02</span><h2>${entry.title}</h2><p>${entry.move}</p></div>
      <section class="outs"><h2>03 &nbsp; Follow the outcome</h2>
        ${Object.entries(entry.next).map(([key,why])=>link('map/'+key,'<b>'+why+' '+arrow+'</b>'+decisions[key].title,'port')).join('')}</section>
      <svg id="edges" aria-hidden="true"></svg>
    </div>
    <section class="notes">
      <div><h2>Current console</h2><p>${entry.at}</p>
      ${relatedFrames.map(f=>link(f.id,'View “'+f.label+'” '+arrow,'more')).join('')}</div>
      <div><h2>What to add</h2><p>${entry.gap}</p></div>
      <div><h2>Where players came from</h2>
        ${sources(id).map(key=>link('map/'+key,decisions[key].title,'incoming')).join('')}</div>
    </section>
    <div class="section-intro compact"><h2>Related message types</h2>${link('messages','Full inventory '+arrow,'more')}</div>
    <div class="rows">${nearby.length ? nearby.map(messageRow).join('') :
      '<p class="quiet">This decision is a read, practice or coordination step. It issues no Structs order. Follow an outcome to inspect related live actions.</p>'}</div>
    <p class="quiet">Arrows link decisions a player may want to visit next. They do not chain orders. Some facts needed for a decision are missing from today’s screen.</p></div>`;
}

// Route one edge for each visible input and outcome. The same graph reads
// top-to-bottom on phones with CSS flow arrows and explicit section names.
function connectGraph() {
  const svg = document.querySelector('#edges');
  if (!svg || !svg.clientWidth) return;
  const base = svg.getBoundingClientRect();
  const point = (el, edge) => {
    const r = el.getBoundingClientRect();
    return [r[edge]-base.left, r.top + r.height/2-base.top];
  };
  const hub = document.querySelector('.hub');
  function wire([x,y], [u,v]) {
    const mid = (x+u)/2;
    return `<path d="M${x},${y} C${mid} ${y} ${mid} ${v} ${u-7} ${v}" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M${u-8} ${v-4}l8 4 -8 4z" fill="currentColor"/>`;
  }
  svg.innerHTML = [...document.querySelectorAll('.ins .port')].map(el=>wire(point(el,'right'),point(hub,'left'))).join('')
    + [...document.querySelectorAll('.outs .port')].map(el=>wire(point(hub,'right'),point(el,'left'))).join('');
}

function messageRow(m) {
  return link('messages/'+m.name,`<span class="support ${m.support}">${formats[m.support]}</span>
    <code>${m.name}</code><span>${m.action}</span><small>${m.screen}</small>${arrow}`,'row');
}
const filter = {text:'',domain:'',support:''};
function listPage() {
  const domains = [...new Set(messages.map(m=>m.domain))].sort();
  return `<div class="workbench">
    <div class="section-intro"><div><span class="eyebrow">structsd &nbsp; / &nbsp; v0.24.0</span>
    <h1>Messages in the console</h1></div><a class="more" href="MESSAGES.md">Read the coverage review ↗</a></div>
    <p class="quiet">76 dedicated paths include automatic proofs and a guild-submitted signup. Another 33 requests have only a Forge form. One requires governance authority. Availability also depends on the signer and game state.</p>
    <div class="filters"><label>Search<input id="term" type="search" placeholder="Message, action, input or screen"></label>
    <label>Area<select id="domain"><option value="">All areas</option>${domains.map(s=>'<option>'+s+'</option>').join('')}</select></label>
    <label>Support<select id="support"><option value="">All paths</option>${Object.entries(formats).map(([key,val])=>'<option value="'+key+'">'+val+'</option>').join('')}</select></label>
    <output id="count" aria-live="polite"></output></div>
    <div class="rows" id="results"></div></div>`;
}
function updateList() {
  const shown = messages.filter(m => (!filter.domain || filter.domain===m.domain) && (!filter.support || filter.support===m.support) &&
    Object.values(m).join(' ').toLowerCase().includes(filter.text.trim().toLowerCase()));
  document.querySelector('#count').textContent = shown.length+' of '+messages.length;
  document.querySelector('#results').innerHTML = shown.map(messageRow).join('') || '<p class="quiet">No match. Try another term or choose all areas and paths.</p>';
}
function detail(m) {
  return `<div class="workbench detail">${link('messages','← Message inventory','more')}
    <div class="section-intro"><div><span class="eyebrow">${m.domain} &nbsp; / &nbsp; ${formats[m.support]}</span><h1>${m.action}</h1></div></div>
    <code>/structs.structs.${m.name}</code>
    <section class="notes"><div><h2>Screen today</h2><p>${m.screen}</p></div><div><h2>Check first</h2><p>${m.needs}</p></div><div><h2>Verify after</h2><p>${m.outcome}</p></div></section>
    ${m.note ? '<p class="quiet">'+m.note+'</p>':''}
    <h2>Explore related decisions</h2>
    ${anchors(m.name).map(id=>link('map/'+id,decisions[id].title+' '+arrow,'more')).join('')}
    <a class="more file" href="../../${m.source}">${m.source} ↗</a></div>`;
}
let current;
const graphResize = new ResizeObserver(connectGraph);
function render(hash = location.hash) {
  graphResize.disconnect();
  const [tab,slug] = hash.slice(1).split('/');
  const view = tab==='map' ? 'map' : tab==='messages' ? 'index' : tab==='console' ? 'demo' : 'book';
  const msg = messages.find(m=>m.name===slug);
  if (view!=='demo') {
    if (shift.phase==='check') shift.phase='ready';
    if (shift.response==='review') shift.response='draft';
  }
  current = view==='book' ? byId(tab)||byId('return') : undefined;
  if (current) {
    document.querySelector('#bookTab').href = '#'+current.id;
    document.querySelector('#mapTab').href = '#map/'+current.map;
  }
  for (const t of ['book','demo','map','index']) {
    const el = document.querySelector('#'+t+'Tab');
    if (t===view) el.setAttribute('aria-current','page');
    else el.removeAttribute('aria-current');
  }
  const id = places.includes(slug) ? slug : 'shift';
  if (view==='map') document.querySelector('#mapTab').href = '#map/'+id;
  reader.innerHTML = current ? storyboard(current) : view==='demo' ? showConsole() : view==='map' ? mapPage(id) : msg ? detail(msg) : listPage();
  if (current) {
    for (const name of ['chapters','takes']) {
      const active = document.querySelector('.'+name+' [aria-current]');
      const rail = active.parentElement;
      rail.scrollLeft = active.offsetLeft - rail.offsetLeft + (active.offsetWidth-rail.clientWidth)/2;
    }
  } else if (view==='map') {
    document.querySelector('#node').onchange = e => { location.hash = 'map/'+e.target.value; };
    graphResize.observe(document.querySelector('.graph'));
    connectGraph();
  } else if (view==='index' && !msg) {
    for (const key of Object.keys(filter)) {
      const el = document.querySelector('#'+(key==='text'?'term':key));
      el.value = filter[key];
      el.oninput = () => { filter[key]=el.value; updateList(); };
    }
    updateList();
  }
  document.title = (current?.title || (view==='demo'?'Mira’s shift':view==='map'?decisions[id].title:msg?.name || 'Messages')) + ' · Structs XYZ';
  window.scrollTo(0,0);
  reader.focus({preventScroll:true});
}
window.addEventListener('keydown', e=>{
  if (!current || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !['ArrowLeft','ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  location.hash = frames[(frames.indexOf(current)+(e.key==='ArrowRight'?1:-1)+frames.length)%frames.length].id;
});
window.addEventListener('hashchange',()=>render());
render();
