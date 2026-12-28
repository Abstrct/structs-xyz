// A rehearsal with two independent daily credits. The encounter at Vesper
// is authored. It does not sample live players, queues or combat outcomes.
function firstWeek(start, keepMining) {
  let buried = 5, stored = 0, alpha = 0, drill = 0, greybox = 0;
  const days = [];
  for (let day = 1; day <= 8; day++) {
    const mining = day <= 3 || keepMining;
    drill = mining ? drill + 1 : 0;
    const mined = drill === 3;
    if (mined) { buried--; stored++; drill = 0; }
    // A committed payout releases the draw. The other rig may activate
    // in the same window once it has input, headroom and charge.
    const refining = day >= start && stored > 0;
    greybox = refining ? greybox + 1 : 0;
    const paid = greybox === 6;
    if (paid) { stored--; alpha++; greybox = 0; }
    days.push({day, buried, stored, alpha, drill, greybox, mined, paid});
  }
  return days;
}

// The fixed cut at Rill occurs before any possible return cargo. A raid
// needs a legal opening AND a completion. Staying prevents that opening.
function rehearsal(choices) {
  const [start, mine, pilot, ending] = choices;
  const stage = choices.length;
  const days = firstWeek(start === 'today' ? 3 : 4, mine === 'dig');
  const day = stage < 2 ? 3 : 8;
  const before = days[day - 1];
  const away = pilot === 'fly', final = stage === 4;
  const lost = final && away ? before.stored : 0;
  const gained = final && ending === 'slow' && away ? 4 : 0;
  const stored = before.stored - lost + gained;
  return {days, day, before, away, final, stage, lost, gained, stored};
}
let practiceChoices = [];

function weekPage() {
  const {days, day, before, away, final, stage, lost, gained, stored} = rehearsal(practiceChoices);
  const [start, mine, , ending] = practiceChoices;
  const early = start === 'today', fast = ending === 'fast';
  const controls = (code, label, cls='') => '<button type="button" data-choice="'+code+'" class="'+cls+'">'+label+'</button>';
  const earlyResult = early ? 'First gram banked.' : 'One day short.';
  const exposure = ['No ore here to steal. Your buildings can still be hit.', 'Leaving puts your one remaining ore at risk.', 'Leaving puts both stored ore at risk.'][before.stored];
  const stages = [
    ['Day 3   /   First ore', 'Five days to launch.',
      'Astrid needs a pilot on day eight. Your third mining credit just landed. Greybox needs six daily credits to secure one ore. The drill just freed up the 500 W it needs.',
      ['today','Refine today'],['tomorrow','Wait a day']],
    ['Day 3   /   After the first ore', 'Keep the drill running?',
      (early?'Greybox earned its first credit.':'Greybox will start tomorrow.')+' From tomorrow you can mine, then refine in the same day. Mining adds another ore every three credits. Buried ore is beyond a raider’s reach.',
      ['dig','Keep mining'],['pause','Rest the drill']],
    ['Day 8   /   Call from Astrid', earlyResult,
      '“The fleet over Mira is from Vesper. Four ore there, one opening. Someone’s been raiding our guild all day. Can you fly?” '+exposure,
      ['fly','Fly to Vesper'],['stay','Guard Rill']],
    ['Day 8   /   '+(away?'Fleet away':'Home on watch'), away?'Two worlds lie open.':'Your guard holds.',
      (away?'You arrive first at Vesper. A raider reaches Rill. Their proof can land before yours.':'A raider reaches Rill. Your online Command Ship keeps them out of the hold. Ana takes the opening at Vesper.')+' The visitor over Mira can turn back at any moment. Try either response.',
      ['fast','They turn back'],['slow','They stay over Mira']]
  ];
  const heading = away
    ? (fast ? (lost ? 'An empty return.' : 'They came home.') : 'Four ore to defend.')
    : (fast ? 'Both skies clear.' : 'Ana brings four home.');
  const atHome = away
    ? (lost ? 'The raid at Rill settled first. You lost '+lost+' ore.' : 'The raider at Rill completed a raid for zero ore.')
    : 'The raider left Rill empty-handed.';
  const atVesper = fast
    ? 'Vesper’s flagship returned before the proof could clear. '+(away?'You':'Ana')+' withdrew. Mira reports her orbit clear.'
    : (away?'Your':'Ana’s')+' raid settled for four ore and the fleet returned home. Mira’s proof is still held.';
  const [label,title,copy,first,second] = stages[stage] ||
    ['Practice result   /   '+(fast?'Early recall':'Late response'),heading,atHome+' '+atVesper];
  const end = final ? '<div class="w-ledger"><span>Before <b>'+before.stored+'</b></span><span>Lost <b>'+(lost?'−'+lost:0)+'</b></span><span>Won <b>'+(gained?'+'+gained:0)+'</b></span><span>Stored <b>'+stored+'</b></span></div>' : '';
  const track = key => days.map(d=>{
    const future = d.day>day, payout = key==='drill' ? d.mined : d.paid;
    const cell = future ? '·' : payout ? (key==='drill'?'Ore':'1 g') : d[key]||'–';
    return '<span class="'+(future?'later':payout?'yield':d[key]?'work':'off')+'">'+cell+'</span>';
  }).join('');
  const central = stage < 2 ? 'landfall' : (away && !final ? 'sortie' : 'homeworld');
  const alt = final ? controls('alternate',fast?'If they stay':'If they turn back','primary')+
    controls('rewind','Change my flight','secondary')+link(fast?'clear':'orbit',fast?'See Mira’s opening →':'See the blockade →','secondary') :
    controls(...first,'primary')+controls(...second,'secondary');
  return `<article class="week" aria-labelledby="headline" style="--plate:url('${art(central)}')">
    <div class="w-top"><div>${face('Sol')}<strong>Sol</strong> &nbsp; / &nbsp; Rill</div>
      <span>Practice · Eight days</span>${controls('restart','↺ Restart')}</div>
    <div class="w-body">
      <section><div class="eyebrow">${label}</div><h1 id="headline" tabindex="-1">${title}</h1>
        <p>${copy}</p>${end}
        <div class="w-actions">${alt}</div>
      </section>
      <aside>
        <div class="w-caption">Rill &nbsp; / &nbsp; ${final?'After the call':day===8?'Day eight':'Day three'}</div>
        <div class="w-hold">${[['Buried',before.buried,'safe in ground'],['Stored',stored,'raid loot'],['Vault',before.alpha+' g','Alpha']].map(([k,v,h])=>
          '<div><span>'+k+'</span><b>'+v+'</b><small>'+h+'</small></div>').join('')}</div>
        <div class="w-grid"><strong>Day</strong>${days.map(d=>'<span>'+d.day+'</span>').join('')}
          <strong>Mine</strong>${track('drill')}
          <strong>Refine</strong>${track('greybox')}</div>
        <p>${stage===0?'Choose whether to start refining before the third day ends.':stage===1?'Day three ends here. The next five days play out with the rhythm you choose.':(early?'Day 8 paid one gram.':'Greybox needs day 9 and one ore.')+' '+(mine==='dig'?'The second ore surfaced on day 6.':'Your second ore is still underground.')}</p>
      </aside>
    </div>
    <div class="w-bottom">${stage?controls('back','← Undo last choice'):link('site','← First landing')}
      <span>575 W &nbsp; / &nbsp; One rig at a time</span>${link('return','Rewind to Mira’s shift →')}</div>
  </article>`;
}

document.addEventListener('click', e=>{
  const button = e.target.closest('.week [data-choice]');
  if (!button || current?.id !== 'week') return;
  const key = button.dataset.choice;
  if (key==='restart') practiceChoices=[];
  else if (key==='back') practiceChoices.pop();
  else if (key==='rewind') practiceChoices.length=2;
  else if (key==='alternate') practiceChoices[3]=practiceChoices[3]==='fast'?'slow':'fast';
  else practiceChoices.push(key);
  reader.querySelector('.week').outerHTML=weekPage();
  reader.querySelector('#headline').focus({preventScroll:true});
  if (innerWidth<=760) reader.querySelector('.week').scrollIntoView({block:'start'});
});
