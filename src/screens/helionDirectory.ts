/** Secondary bridge views load only when the player asks for them. */
import { tag } from './helionTools';
import { AMBIT_NAME, typeOf } from '../data/catalogue';
import { vacantPad } from '../game/helionReturn';
import { chartName, displayName, machineName, pilotName, reportText, worldName } from '../game/helionNames';
import { store } from '../chain/store';
import { live } from '../chain/live';
import { releasedShift } from '../game/raidHome';
import { gridHealth, powerReserve } from '../game/economy';
import { replicants } from '../game/replicants';
import { h } from '../core/dom';
import { controls, currentReading, priorities, type Priority } from '../game/bridge';
import { encountersWith, notebook, pilotNote, remembered, replayPath, savePilotNote, scoutContact } from '../game/helionMemory';
import { resumeShift } from '../game/helionShift';
import { voyagePosition } from '../game/voyage';
import { firstVisitor, ownerMatches } from '../game/voyageNetwork';
import { togglePalette } from '../ui/reference';
import { icon } from '../ui/icons';
import { txq } from '../wallet/queue';
import { wallet } from '../wallet/wallet';
import type { VoyageScreen } from './voyage';
import { matches, pilotSearch, results } from './helionSearch';
import '../styles/helionDirectory.css';

const pilots=/^1-[1-9]\d*$/;
const glyph=(i:string,size=19)=>h('span',{class:'hl-glyph',html:icon(i,size)});
const row=(i:string,label:string,hint:string,run:()=>void,key=label)=>h('button',{class:'hl-row','data-k':key,onclick:run},
  glyph(i),h('span',null,label,hint && h('small',null,hint)),glyph('play',13));

type Host=ReturnType<VoyageScreen['directory']>;

// Only the visible pilots need live fleet updates. A new query or a
// replacement roster retires the previous scan, even when sizes match.
function watchPilots(aside:HTMLElement,host:Host) {
  const input=h('input',{class:'input',type:'search',placeholder:'Pilot or world name','aria-label':'Find a player'});
  const list=h('div');
  aside.append(tag('Public worlds'),input,list);
  const visible=new Set<(id:string)=>void>();
  return pilotSearch(input,function*(q){
    const exact=pilots.test(q)?q:store.homeOf.get(q);
    const ids:string[]=exact && pilots.test(exact)?[exact]:[];
    for (const x of store.players.values()) {
      yield;
      if (x.id===exact || !pilots.test(x.id)) continue;
      if (q?matches(q,x.id,x.name,x.planetId):x.planetId) ids.push(x.id);
      if (ids.length===30) break;
    }
    visible.clear();
    const items:HTMLElement[]=ids.map(id=>{
      const x=store.players.get(id), visit=()=>host.go('/live/'+id);
      if (!x) return row('eye','Watch this pilot','Request the public report',visit,'watch-'+id);
      const home=x.planetId?displayName(chartName(x.planetId),'Homeworld'):'No planet';
      const el=row('planet',pilotName(id),home,visit,'watch-'+id);
      const update=()=>{
        const f=store.fleets.get(x.fleetId);
        let hint=home;
        if (f && f.id===x.fleetId && f.owner===id && ownerMatches(f) && f.locationType==='planet' && /^2-[1-9]\d*$/.test(f.locationId)) {
          if (f.status==='onStation' && f.locationId===x.planetId) hint+=' · Fleet at home';
          if (f.status==='away' && f.locationId!==x.planetId) hint+=' · Fleet over '+worldName(f.locationId,host.p);
        }
        el.querySelector('small')!.textContent=hint;
      };
      visible.add(fleet=>{if (fleet===x.fleetId) update();});
      update();
      return el;
    });
    results(input,list,items,'No matching pilots.');
  },id=>{for (const changed of visible) changed(id);}).close;
}

// Keep the current ship, machine or empty berth selected while looking
// around. Only an explicit request for a plan changes the camera.
function offerScout(aside:HTMLElement,host:Host,id:string) {
  const ctl=new AbortController();
  const report=h('div',{role:'status','data-k':'contact-report'});
  const scan=row('find','Scout current home','Your fleet stays here.',async()=>{
    if (ctl.signal.aborted) return;
    const p=host.colony();
    if (!p) { report.textContent='Waiting for your fleet to report back.';return; }
    scan.disabled=true;
    report.textContent='Scanning orbit…';
    try {
      const [target,{operationBlock}]=await Promise.all([scoutContact(p,id,ctl.signal),import('../game/bridgeReadiness')]);
      if (ctl.signal.aborted) return;
      const now=host.colony();
      if (!now || !target) { report.textContent='Home unconfirmed. Scout again.';return; }
      const order={kind:'launch',target} as const;
      const block=operationBlock(now,order) || (!target.ore?'The hold is empty.':!target.firstBlock?'The shield prevents looting.':'');
      const world=displayName(target.worldName,'Homeworld');
      report.replaceChildren(h('div',{class:'vy-contact'},tag('Last scan · '+displayName(target.name,'Current home')),h('h2',null,world),
        h('p',null,target.ore+' ore stored · Shield '+target.shield+' · Flagship '+target.defence),block && h('p',null,block)));
      if (!block) report.append(row('ship','Plan raid','Check the route and defenses',()=>{
        if (ctl.signal.aborted) return;
        const current=host.colony();
        if (!current || operationBlock(current,order)) { report.textContent='Conditions changed. Scout again.';return; }
        host.start('raid',{planet:target.planetId,contact:id});
      },'plan-response'));
    } catch {
      if (!ctl.signal.aborted) report.textContent='Home unconfirmed. Scout again.';
    } finally { scan.disabled=false; }
  },'scout-contact');
  aside.append(scan,report);
  return ()=>ctl.abort();
}

export function showDirectory(aside:HTMLElement,panel:string,host:Host) {
  const {p,journal,net,age}=host;
  const route=(i:string,name:string,hint:string,path:string)=>row(i,name,hint,()=>host.go(path));
  const reserve=()=>p && !p.gridPending && currentReading(p)?powerReserve(gridHealth(p).headroom):'Check supply';
  if (panel==='menu') {
    const owner=p && controls(p);
    if (p) aside.append(tag((owner?'Captain · ':'Watching · ')+displayName(p.name,pilotName(p.playerId))+
      (p.planetId?' / '+worldName(p.planetId,p):'')));
    if (p && owner) {
      const saved=resumeShift(p,host.bookmark);
      const helpers=replicants.roster.length;
      aside.append(h('div',{class:'vy-stations'},
        row('power','Power',reserve(),()=>host.open('supply'),'power'),
        row('team','Crew',net.guild || 'Find a guild',()=>host.open(p.guildId?'crew':'guilds'),'crew'),
        p.account===0 && route('robot','Replicants',helpers?helpers+' in the crew':'Build a helper','/ops/replicants'),
        route('build','Fleet Depot','Build or trade','/economy/depot')));
      if (wallet.deviceSealed && !wallet.backedUp) aside.append(row('key','Save recovery phrase',
        'You’ll need it to recover this commander on another device.',host.vault,'save-recovery'));
      if (p.planet?.Planet.owner===p.playerId && ['active','0'].includes(p.planet.Planet.status))
        aside.append(row('planet',displayName(p.planet.Planet.name,'Name your world'),'Edit the name on star charts',()=>host.open('world'),'edit-world'));
      if (saved) aside.append(row('back','Return to '+machineName(saved.unit.id,p,'production'),'Inspect the current shift',host.backToRig,'return-rig'));
    } else if (wallet.active?.playerId) aside.append(route('base','Return to my bridge',pilotName(wallet.active.playerId),'/live'));
    else aside.append(row('key','Sign in or enlist','Command your own world',host.vault));
    if (p && journal) aside.append(row('target','Standing priority',priorities[journal.priority],()=>host.open('goal')),
      row('grid','All reports','Ships, machines and calls',()=>host.open('scenes')),
      row('book','Ship log','Encounters and changes',()=>host.open('log')));
    if (p?.planet && ['active','0'].includes(p.planet.Planet.status))
      aside.append(row('planet','Watch harbor','Hide controls · Tap to return',()=>{
        host.choose('home','','',true);
        host.hide();
      },'watch-harbor'));
    if (owner && p.planetId) aside.append(tag('Tactics'),h('div',{class:'vy-tactics'},
      ...(['build','defend','battle'] as const).map(mode=>row(mode==='defend'?'shield':mode,
        mode==='build'?'Build':mode==='defend'?'Guard':'Fire','',()=>host.start(mode),'list-'+mode))));
    aside.append(h('details',{class:'vy-more'},h('summary',null,'Destinations'),
      row('eye','Watch a player','Follow a public world',()=>host.open('pilots')),
      owner && route('flag','Guild invitations','Compare power and rank','/guild/all'),
      route('explore','Galaxy','Inspect the wider map','/galaxy'),route('team','Guild Watch','Scout and coordinate','/watch'),
      route('chat','Comms','Open channels','/comms'),owner && route('queue','Orders','Track work and orders','/ops/queue'),
      row('find','All screens','Find a place to go',()=>{host.close(); togglePalette(host.navigate);}),
      route('play','Helion · The Last Hour','Local story campaign','/helion')),
      h('details',{class:'vy-more'},h('summary',null,'View & settings'),
      row('key','Accounts','Choose the active commander',host.vault),
      row('refresh','Refresh',p?'Last report '+age(p.readAt):'Request a new report',()=>host.refresh()),
      row('target','Center view','Drag to orbit · Pinch or scroll to zoom · R',()=>{host.close();host.center();}),
      row('eye','Hide controls','Tap the scene to return · H',()=>host.hide()),
      row('gear','Settings','Sound, picture and opening screen',()=>{host.close();window.dispatchEvent(new Event('structs:settings'));}),
      route('terminal','Connection status','','/ops/health')));
  } else if (panel==='goal' && journal) {
    aside.append(h('p',null,'What should we watch for? Emergencies always come first.'));
    const hints={auto:'Follow the highest priority report.',colony:'Keep mining and refining steps moving.',fleet:'Check the flagship, escorts and raid queue.',guild:'Follow the latest calls and member activity.',
      power:'Check machine draw and expiring power.',replicants:'Manage the next action for each helper.'};
    for (const k of Object.keys(priorities) as Priority[]) if (k==='replicants'?p?.account===0:k!=='power'||p && p.account>=0) aside.append(row(journal.priority===k?'check':'target',priorities[k],hints[k],
      ()=>{journal.save(k); host.choose('now');},'goal-'+k));
  } else if (panel==='pilots') {
    if (wallet.active?.playerId) aside.append(route('base','My bridge',pilotName(wallet.active.playerId,'Return to command'),'/live'));
    else aside.append(row('key','Sign in or enlist','Command your own world',()=>host.vault()));
    return watchPilots(aside,host);
  } else if (panel==='scenes' && p) {
    for (const t of ['home','fleet','guild','sector'] as const) {
      const records=host.reports(t);
      aside.append(tag(t==='guild' && net.guild?net.guild:host.tabs[t][0]));
      for (const b of records) aside.append(row(host.tabs[t][1],b.title,'source' in b?b.name+' · '+b.source:b.chapter+' · '+b.line,
        ()=>host.choose(t,b.id),t+'-'+b.id));
      if (t==='home' || t==='fleet') {
        const location=t==='fleet'?p.fleetId:p.planetId;
        for (const s of p.structs.values()) if (s.locationId===location && !s.destroyed && !host.battle?.fallen.has(s.id))
          aside.append(row(t==='fleet'?'ship':'build',machineName(s.id,p,'Machine'),
            [s.ambit,!s.built?'Building':s.online?'Online':'Offline',s.health+' HP'].join(' · '),()=>host.choose(t,'',s.id),s.id));
      }
      if (!records.length) aside.append(row('explore','Open '+host.tabs[t][0],'No current reports',()=>host.choose(t)));
    }
  } else if (panel==='history' && p && host.samePilot() && host.target && pilots.test(host.target)) {
    const id=host.target;
    const history=encountersWith(p.playerId,id,[...(host.receipts || []),...(host.returning?.receipts || [])]);
    const cargo=history.find(c=>c.id.startsWith('theft:'));
    const subject=pilotName(id,displayName(history[0]?.name,'Visiting pilot'));
    const present=net.nearby.find(s=>s.playerId===id && s.id.startsWith('orbit:'));
    const draft=h('input',{type:'text',class:'input',maxLength:180,'aria-label':'Your note about '+subject,
      value:pilotNote(p.playerId,id),placeholder:'What will you try next time?',autocomplete:'off'});
    const status=h('small',{role:'status'},'Saved on this device only');
    const save=(value:string)=>{
      if (!aside.isConnected || !host.samePilot()) return;
      if (savePilotNote(p.playerId,id,value)) {
        draft.value=value.trim();
        status.textContent=draft.value?'Saved on this device':'Note removed';
      } else status.textContent='Couldn’t save. Check storage or remove an old note.';
    };
    aside.append(h('div',{class:'vy-contact'},
      tag(present?.title || 'Pilot'),h('h2',null,subject),present && h('p',null,present.line),
      cargo && h('p',null,reportText(cargo.line,p)+' · '+age(cargo.at))));
    const stop=cargo && offerScout(aside,host,id);
    aside.append(tag('Your note'),draft,h('div',{class:'hl-tools vy-notes'},
        h('button',{class:'hl-tool','data-k':'note-save',onclick:()=>save(draft.value)},'Save'),
        h('button',{class:'hl-tool','data-k':'note-clear',onclick:()=>save('')},'Clear'),status));
    if (!cargo || history.length>1) aside.append(tag('Recorded encounters'));
    if (!history.length) aside.append(h('p',null,'No earlier exchanges with this pilot on this device.'));
    for (const c of history) {
      if (c===cargo) continue;
      const path=replayPath(c);
      const title=reportText(c.title,p)+' · '+new Date(c.at).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
      const line=reportText(c.line,p);
      aside.append(path ? row('play',title,line+' Replay exchange',()=>{if(host.samePilot()) host.go(path);},c.id):
        h('div',{class:'hl-row'},glyph('ore'),h('span',null,title,h('small',null,line))));
    }
    return stop;
  } else if (panel==='log') {
    if (!journal || !p) {
      aside.append(h('p',{role:'status'},'Waiting for the first fleet report…'),
        row('eye','Watch a player','Follow a public world',()=>host.open('pilots')));
      return;
    }
    const recorded=host.returning?.receipts || [];
    for (const pastWatch of [host.sighting,host.returning]) if (pastWatch && controls(p)) {
      const present=pastWatch===host.sighting;
      const {inspect,rebuild,lines,since}=pastWatch;
      aside.append(tag((present?'Home orbit':'While away')+' · '+age(since)),
        h('div',{class:'hl-row'},h('span',null,lines[0],lines.length>1 && h('small',null,lines.slice(1,4).join(' · ')))));
      if (lines.length>4) {
        const more=h('details',{class:'vy-more','data-k':'return-more',open:pastWatch.expanded},
          h('summary',null,'More changes'),lines.slice(4).map(line=>h('p',null,line)));
        more.ontoggle=()=>{pastWatch.expanded=more.open;};
        aside.append(more);
      }
      // A fresh visitor can require attention even without a recording.
      // Never infer the current opponent from the last shot.
      const colony=(present || !host.sighting) && host.colony(), front=colony && firstVisitor(colony);
      if (front) {
        const {id,owner}=front;
        aside.append(row('shield','Check orbit',pilotName(owner,'A visitor')+' over '+worldName(p.planetId,p),()=>{
          if (!host.samePilot()) return;
          const now=host.colony();
          const current=now && firstVisitor(now);
          const position=now && voyagePosition(now);
          if (!position || current?.id!==id || current.owner!==owner) return host.choose('now');
          if (position.away || position.cover!=='Guarded') void host.start('battle',{planet:position.planet.id});
          else host.go('/planet/'+position.planet.id);
        },'return-orbit'));
      }
      if (rebuild && p.fleet?.commandStruct==='') aside.append(row('build','Rebuild flagship','Choose a berth',
        ()=>{if (host.samePilot()) host.recover();},'return-rebuild'));
      for (const kind of ['replay','intervention'] as const) {
        const clip=pastWatch[kind],stand=kind==='replay';
        const ready=()=>stand?host.canReplay():!!host.colony()?.planet && !host.battle?.active;
        if (!clip || !ready()) continue;
        aside.append(row('play',stand?'Replay the last stand':'Replay the final hit','Recorded over '+worldName(p.planetId,p),async()=>{
          const {HarborBattle}=await import('../gfx/harborBattle');
          if (!aside.isConnected || !host.samePilot() || !ready() || pastWatch[kind]!==clip) return;
          const stage=host.stage(HarborBattle);
          if (stage.active) return;
          host.choose(stand?'home':'now','','',true);
          stage.replay(clip);
          host.paint();
        },stand?'return-stand':present?'live-intervention':'return-intervention'));
      }
      if (inspect && p.structs.has(inspect) && !p.structs.get(inspect)?.destroyed)
        aside.append(row('shield','Inspect '+machineName(inspect,p,'ship'),'Check health and guards',
          ()=>{if (host.samePilot()) host.recover(inspect);},'return-inspect'));
      const shift=()=>{
        const now=host.colony(), mark=pastWatch.shift;
        if (mark && now && !host.battle?.fallen.has(mark.id)) return releasedShift(now,mark,live.now());
      };
      const work=shift();
      if (work && work.rig.id!==inspect) aside.append(row('back','Return to '+machineName(work.rig.id,p),
        work.step.solvedToday?'Review the credit':'Check the interrupted shift',()=>{
          if (shift()) host.recover(work.rig.id);
          else if (host.samePilot()) host.choose('now');
        },'return-shift'));
      for (const mark of pastWatch.vacancies || []) {
        const opening=()=>{
          const now=host.colony();
          if (now && !host.battle?.fallen.has(now.fleet?.commandStruct || '')) return vacantPad(now,mark,txq.jobs);
        };
        if (!opening()) continue;
        const place=mark.yard==='fleet'?'berth':'pad';
        aside.append(row('build','View '+AMBIT_NAME[mark.ambit]+' '+place,
          typeOf(mark.type).defaultCosmeticName+' was here · See what fits',()=>{
            if (!aside.isConnected || !host.samePilot()) return;
            const pad=opening();
            if (pad) host.recover(pad.id,pad.yard);
            else host.choose('now');
          },'return-'+place));
      }
      if (pastWatch.station && pastWatch.station===p.substationId)
        aside.append(row('power','Check colony power',reserve(),()=>{
          if (host.samePilot()) host.open('supply');
        },'return-power'));
      const status=pastWatch.history;
      if (status && (status!=='found' || recorded.length)) {
        const line={
          checking:'Looking for encounters…',missing:'Battle reports unavailable',
          partial:'Some battle reports are missing',searched:'No matching encounter found',found:'Recorded encounters',
        }[status];
        if (status==='checking' || status==='found') aside.append(
          h('div',{class:'hl-tag',role:'status',tabIndex:-1,'data-k':'return-status'},line));
        else aside.append(row('refresh',line,'Check again',()=>{
          if (aside.isConnected && host.samePilot()) host.checkHistory(pastWatch);
        },'return-status'));
      }
      const records=pastWatch.receipts.map(s=>row(s.cargo?'ore':'book',reportText(s.line,p),age(s.at)+' · View pilot history',
        ()=>{if (host.samePilot()) host.open('history',s.playerId);},'record-'+s.id));
      aside.append(...records.slice(0,3));
      if (records.length>3) aside.append(h('details',{class:'vy-more','data-k':'return-records'},
        h('summary',null,'More encounters ('+(records.length-3)+')'),records.slice(3)));
    }
    aside.append(tag(displayName(p.name,pilotName(p.playerId))+' · Observations'));
    const battle=host.battle, exchange=battle?.recent;
    if (battle) battle.loss='';
    const replay=(item=exchange)=>{
      host.choose('home','','',true);
      battle?.replay(item);
      host.paint();
    };
    if (exchange) aside.append(row('play','Replay over harbor','Last home exchange',
      ()=>replay(),'replay-harbor'));
    if (p.account>=0) aside.append(route('queue','Track orders','Check progress and failures','/ops/queue'));
    const losses:HTMLElement[]=[],contacts:HTMLElement[]=[];
    for (const s of host.receipts || []) {
      if (s.id.startsWith('theft:') && recorded.some(c=>c.id===s.id)) continue;
      const clip=battle?.recording(s.id);
      const button=clip ? row('play',clip.headline,'Replay · '+(s.urgent?'':s.name+' · ')+s.line,()=>replay(clip),s.id) :
        s.id.startsWith('theft:') && controls(p) ? row('ore',s.line,age(s.at)+' · Encounters',()=>host.open('history',s.playerId),s.id) :
        route('battle',s.title+' · '+s.name,s.source+' · '+s.line,s.path);
      if (clip?.loss) {
        button.classList.add('vy-loss');
        losses.push(button);
      } else contacts.push(button);
    }
    if (losses.length) aside.append(tag('Confirmed losses'),...losses);
    if (contacts.length) aside.append(tag('Direct encounters'),...contacts);
    if (controls(p)) {
      const past=h('div',{class:'vy-past'});
      aside.append(past);
      {
        const notes=notebook(p.playerId);
        if (notes.length) {
          past.append(tag('Your notes · this device'));
          for (const n of notes) past.append(row('book',pilotName(n.other),n.text,()=>host.open('history',n.other),'note-'+n.other));
        }
        const front=net.nearby.find(c=>c.id==='orbit:'+p.planetId+':'+p.planet?.Planet.locationListStart)?.playerId;
        const items=remembered(p.playerId).filter(c=>!host.receipts?.some(s=>s.id===c.id) &&
          !recorded.some(s=>s.id===c.id))
          .sort((a,b)=>Number(b.playerId===front)-Number(a.playerId===front));
        if (items.length) past.append(tag('Earlier encounters · saved here'));
        for (const c of items.slice(0,8)) {
          const path=replayPath(c);
          const when=new Date(c.at).toLocaleDateString();
          const label=(front===c.playerId?'In orbit now · ':'')+displayName(c.name,pilotName(c.playerId || ''))+' · '+when;
          past.append(path?route('play',label,reportText(c.line,p)+' Replay exchange',path):
            row('ore',label,reportText(c.line,p),()=>host.open('history',c.playerId),c.id));
        }
      }
    }
    if (losses.length || contacts.length) aside.append(tag('History'));
    const entries=journal.entries(p,store.feed,txq.jobs);
    if (!entries.length) aside.append(h('p',null,p.account<0?'Watching for changes around this planet.':'Watching for changes around your planet.'));
    for (const e of entries) {
      const caption=[e.source,age(e.at)].filter(Boolean).join(' · ');
      if (e.path) aside.append(route('news',reportText(e.text,p),caption,e.path));
      else aside.append(h('div',{class:'hl-row'},h('span',null,reportText(e.text,p),h('small',null,caption))));
    }
    host.clearNews();

  }
}
