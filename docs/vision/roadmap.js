// Offline companion to ROADMAP.md. All examples use fictional circumstances.
const find = s => document.querySelector(s);
const quarters = [
  ['First command', 'first-light', 'Can a new player tell practice from live command, save a ship and read a threat in five seconds?'],
  ['Keep the lights on', 'homeworld', 'Can two players restore the same refinery and tell which action actually made it work?'],
  ['The guild at work', 'shipyard', 'Can a leader, builder and trader change one another’s options while keeping control of their own orders?'],
  ['The next world', 'sunrise', 'Can a returning player explain what they sacrificed and why they chose a different opening?'],
];
const months = [
  ['Jan', 'Return to the rig', 'Gameplay engineering', 'A visitor blocks the sixth credit. Check a crew report and return to the exact machine.', 'Swap commanders or replace the rig during the detour. Old targeting and authority must clear.'],
  ['Feb', 'First live order', 'Game design', 'Save a ship in rehearsal. Choose to watch, join or retry. Place the first live build and come back for its result.', 'Ask new players when the order became live. Interrupt signup, then resume with the same commander.'],
  ['Mar', 'Four battlegrounds', 'Combat and tech art', 'Dive out of missile range. A guard that could intercept a moment ago can only watch from above.', 'Identify the layer and legal threat in a five-second grayscale still. Replay a loss after rebuilding.', 'layers'],
  ['Apr', 'Power shortfall', 'Economy engineering', 'Touch the dark refinery. Keep the cannon powered, shed a load or check another source.', 'Put the gained watts and lost shield in one preview. An unknown share must stay unknown.', 'power'],
  ['May', 'Deliver the watts', 'Economy and UX', 'Choose an offer, connect the feed and see the actual share at the refinery. Suppliers see spare capacity and expiry.', 'Reload after payment. Recover the unconnected allocation and explain why the refinery is still dark.', 'power'],
  ['Jun', 'Answer a call', 'Social gameplay', 'Send an explicit request about this rig. A second person answers from home without taking command.', 'Try a draft, a forwarded copy and a late answer. Both players can find the original question.', 'crew'],
  ['Jul', 'Guild command', 'Guild systems', 'See unanswered requests, coverage and expiring commitments. Decide who to ask for help.', 'Remove a grant and withdraw a volunteer. Refresh effective rights and keep every pilot in control.', 'crew'],
  ['Aug', 'Replicant workshop', 'Automation engineering', 'Inspect each helper’s next action. Try a change on one helper, then pause the affected group.', 'One signer locks. Show partial results and distinguish future actions from orders already sent.', 'crew'],
  ['Sep', 'Build for a buyer', 'Shipyard and trade', 'A funded bid competes with the last escort at home. Test its fit, prepare a sale or keep it on patrol.', 'Change the bid during the build. A buyer is never guaranteed. Track the ship or actual payment.', 'crew'],
  ['Oct', 'Familiar skies', 'World art and narrative', 'Recognize a coastline from orbit and a returning pilot from the last encounter. Refight one turn.', 'Separate history, practice and player accounts. Do not assume an old contact is still hostile.'],
  ['Nov', 'Last departure', 'Gameplay and progression', 'Stay to finish one last run or leave the spent planet. Carry two ore into a different first choice.', 'Name what travels and what is lost before committing. Recover after a break in the landing sequence.'],
  ['Dec', 'Guild playtest', 'Release and QA', 'Play a first week, a quiet return, a crew crisis and a second landing on the supported devices.', 'Stage a limited rollout. Stop on wrong actors, unintended orders, false payouts or unclear losses.'],
];
const seats = [
  ['New commander', 'Why is the last light dark?', 'Start at Greybox. Its five lit marks show what is at stake. One tap separates the power shortage from the visitor blocking completion.', 'Try guarding a ship in rehearsal or ask the crew for help. Show the next opening and a safe place to stop.', 'The player can point to the last credit and knows when it is real.', 'First live order · February', 'power'],
  ['Returning pilot', 'Do I leave the hold exposed?', 'Open on the front visitor, home protection and time left. Check the latest sighting before considering a raid on the visitor’s home.', 'Cover the flagship, hold position or inspect the enemy world. Show where the escort can intercept before the move.', 'A clean return can matter even with empty cargo. Read the crew’s actual reply.', 'Four battlegrounds · March', 'layers'],
  ['Guild leader', 'Who can still help?', 'Pull back to a chart of affected worlds. Show the original request, deadline, named volunteers and remaining gaps.', 'Ask a pilot to scout, or postpone a depot connection that would reduce Mira’s share. Check the people affected before acting.', 'Compare the answer with the observed outcome. A volunteer keeps command of their own fleet.', 'Guild command · July', 'power'],
  ['Replicant builder', 'Which helper acts next?', 'Group colonies by exception. See the next action, its actor and any standing authority to transfer, build, rally or move on.', 'Preview a change on one helper. Pause future work in the affected group and inspect the orders already in flight.', 'The operator knows which colonies can still act. Pausing cannot recall a sent order.', 'Replicant workshop · August', 'power'],
  ['Energy trader', 'How many watts reach Mira?', 'Open on the shortfall and a table of offers. Show term, collateral, currency, early exit cost and usable watts. Suppliers see commitments and expiry.', 'Compare a new rental with using an existing allocation. Deliver it to a station, then verify the actual share.', 'A purchased but disconnected feed leaves the machine dark. Watch what changes when the depot joins.', 'Deliver the watts · May', 'power'],
  ['Shipbuilder', 'Is this escort worth selling?', 'Compare the bid with the firing line the colony would lose. The depot needs power even before it takes a hull.', 'Test a counter, build in a free fleet slot or keep the ship. Check the buyer again before a sale.', 'If the bid disappears, the pilot can keep the escort. A sale needs confirmed payment and stock changes.', 'Build for a buyer · September', 'layers'],
];
const num = n => String(n + 1).padStart(2, '0');
const studyLink = id => id ? '<a class="link" href="#' + id + '">Explore ' +
  ({power:'power delivery',crew:'the six roles',layers:'the layer study'})[id] + ' ↗</a>' : '';
const pair = (label, text) => '<div><small>' + label + '</small><p>' + text + '</p></div>';
function select(group, index) {
  find(group).querySelectorAll('button').forEach((btn, i) => btn.setAttribute('aria-pressed', String(i === index)));
}
function chooseMonth(i) {
  const [date,title,lead,story,test,study] = months[i];
  const q = Math.floor(i/3);
  select('#quarters',i);
  find('#month').innerHTML = '<div><small>' + date + ' 2027 · ' + lead + '</small><h3>' + title + '</h3>' +
    studyLink(study) + '</div>' + pair('Playable build',story) + pair('Playtest',test);
  // On a narrow layout the selected quarter and the response should stay together.
  const sections = find('#quarters').querySelectorAll('.quarter');
  if (matchMedia('(max-width: 720px)').matches) sections[q].append(find('#month'));
  else if (matchMedia('(max-width: 1100px)').matches)
    sections[q < 2 ? 1 : 3].after(find('#month'));
  else find('#quarters').after(find('#month'));
}
find('#quarters').innerHTML = quarters.map(([title,image,gate],q) =>
  '<div class="quarter"><div class="cover" style="background-image:url(../../public/img/' + image + '.webp)"><small>Q' + (q+1) +
  '</small><h3>' + title + '</h3></div>' +
  months.slice(q*3,q*3+3).map(([date,label]) => '<button><span>' + date + '</span>' + label + '</button>').join('') +
  '<details><summary>Quarter test</summary><p>' + gate + '</p></details></div>').join('');
let selected = 0;
find('#quarters').querySelectorAll('button').forEach((b,i) => b.onclick = () => chooseMonth(selected = i));
for(const cutoff of [720,1100]) matchMedia('(max-width: '+cutoff+'px)').addEventListener('change', () => chooseMonth(selected));
chooseMonth(selected);

// Six ways of framing the same fictional incident. All names and reports are examples.
const snapshot = [
  [15, 'Greybox · 5 of 6', 'Power short by 200 W', 'Visitor blocks completion'],
  [1, 'Spearpoint · 2 of 6 HP', '6 ore protected at home', '1 visitor · Scout Vesper'],
  [['Helion','Mira needs power','56 min left'],['Vesper','Ana offered to scout','Awaiting report'],['Fleet Depot','Fifth connection','Decision pending']],
  [['Kestrel','Productive · Send surplus','Review transfer'],['Basalt','Bait · Build extractor','Power short'],['Wren','Raider · Hold at home','No rally']],
  [['1 kW offer','4 connections','225 W each'],['Same offer','With the depot','180 W each'],['Greybox','Needs 200 W more','20 W short with depot']],
  [10, 'Longshot · Land', '75 W in the fleet · 300 W in storage', 'Can hit Air and Space'],
];
function example(i) {
  const data=snapshot[i];
  if (Array.isArray(data[0])) return '<table aria-label="Example view"><tbody>' +
    data.map(([who,what,state])=>'<tr><th scope="row">'+who+'</th><td>'+what+'</td><td>'+state+'</td></tr>').join('') +
    '</tbody></table>';
  const [id,name,detail,status]=data;
  const lit=i===0?5:2;
  const lights=i===5?'':'<span class="lights" aria-hidden="true">'+ '<i></i>'.repeat(lit) + '<i class="dark"></i>'.repeat(6-lit) + '</span>';
  return '<figure><img src="models/'+id+'.webp" alt=""><figcaption><strong>'+name+'</strong>'+lights+
    '<span>'+detail+'</span><span>'+status+'</span></figcaption></figure>';
}
find('#roles').innerHTML = seats.map(([name],i) => '<button><span>' + num(i) + '</span>' + name + '</button>').join('');
function chooseSeat(i) {
  select('#roles',i);
  const [,title,open,choice,result,date,study] = seats[i];
  find('#seat').innerHTML = '<small>' + date + '</small><h2>' + title + '</h2>' + example(i) + '<p>' + open + '</p>' +
    pair('Decision',choice) + pair('What success looks like',result) + studyLink(study);
}
find('#roles').querySelectorAll('button').forEach((b,i) => b.onclick = () => chooseSeat(i));
chooseSeat(0);

// Layer reach only. The offline check compares each case with the game catalogue.
const layers = [
  ['Space','M12 2 14.2 9.8 22 12 14.2 14.2 12 22 9.8 14.2 2 12 9.8 9.8Z','Orbital arc'],
  ['Air','M7 18H17A4 4 0 0 0 17 10A5.5 5.5 0 0 0 6.5 9A4.5 4.5 0 0 0 7 18Z','Cloud deck'],
  ['Land','M2 20 9 8 13 14 16 10 22 20Z','Solid footing'],
  ['Water','M2 9C5 6 7 6 9.5 9C12 12 14 12 16.5 9C19 6 21 7 22 8M2 16C5 13 7 13 9.5 16C12 19 14 19 16.5 16C19 13 21 14 22 15','Waterline'],
];
find('#sky').innerHTML = layers.map(([name,path,cue]) =>
  '<button class="' + name + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>' +
  '<span>' + name + '<b>' + cue + '</b></span><img alt="" src="models/1.webp"><strong>Spearpoint</strong></button>').join('');
let layer = 1;
function chooseLayer(i) {
  select('#sky',i);
  const where = layers[i][0];
  const sub = find('#sub').checked;
  const samHit = where === 'Air' || where === 'Space';
  const subHit = where === 'Water' || where === 'Space';
  const locks = Number(samHit) + Number(sub && subHit);
  const threat = (name,reach,hit) => '<div class="threat"><small>' + name + '</small><strong class="' +
    (hit?'danger':'') + '">' + (hit?'In range':'Out of range') + '</strong><p>' + reach + '</p></div>';
  const hint = sub ? [
    'A climb puts you within reach of both missiles.',
    'Leviathan loses the shot. Longshot can still reach you.',
    'This ground position breaks both locks. A Tank would change that.',
    'The SAM loses you. The submarine can still fire.'
  ][i] : [
    'Climbing keeps the SAM in range. Your escort can now intercept a blockable attack.',
    'Climb or dive? Try Water to break the SAM lock.',
    'The SAM can’t target its own layer. What else can reach you?',
    'Diving breaks the SAM lock. Add Leviathan and check again.'
  ][i];
  find('#reach').innerHTML = '<small>Spearpoint · ' + where + '</small><h2>' +
    ['Clear of these weapons','One weapon in range','Two weapons in range'][locks] + '</h2><p>' + hint + '</p>' +
    threat('Longshot · Land','RPTR Missile → Air, Space',samHit) +
    (sub ? threat('Leviathan · Water','Voidreach Missile → Water, Space',subHit) : '') +
    pair('Gambit · Space guard',where === 'Space' ?
      'Same layer. Can intercept a blockable shot. Its weapons cannot reach these attackers.' :
      'Different layer. Cannot intercept. Its weapons cannot counter the attackers shown.');
}
find('#sky').querySelectorAll('button').forEach((b,i) => b.onclick = () => chooseLayer(layer = i));
find('#sub').onchange = () => chooseLayer(layer);
chooseLayer(layer);

const feeds = ['No rental','Rented','Connected'];
find('#feed').innerHTML = feeds.map(label => '<button>' + label + '</button>').join('');
let feed = 1;
function calculate() {
  select('#feed',feed);
  const count = find('#depot').checked ? 5 : 4;
  const off = find('#cannon').checked;
  const supply = feed === 2 ? 900 : 0;
  const share = supply/count;
  const free = 300 + share + (off ? 600 : 0);
  const balance = free - 500;
  const delivery = [
    'The trader has a 1 kW offer. No capacity has been purchased.',
    'The agreement is running. The new allocation has no destination yet.',
    'The 1 kW feed delivers 900 W to share. Each connection gets ' + share + ' W.'
  ][feed];
  const result = Math.abs(balance) + ' W ' + (balance < 0 ? 'short' : 'left after startup');
  find('#distribution').innerHTML = '<strong class="compact-result">Greybox · ' + result + '</strong>' +
    '<div class="split"><strong>' + supply + ' W</strong> ÷ ' + count +
    ' <span>connections</span> = <strong>' + share + ' W</strong></div><p>' + delivery + '</p>' +
    (count === 5 ? '<p>The empty depot takes a share. It needs 300 W to store even one Longshot.</p>' : '');
  find('#watts').innerHTML = '<small>Greybox · 5 of 6 credits</small><img src="models/15.webp" alt="Greybox refinery">' +
    '<h2 class="' + (balance < 0 ? 'danger' : '') + '">' + result + '</h2>' +
    '<meter min="0" max="500" value="' + Math.min(500,free) + '" aria-label="Power available toward 500 W"></meter>' +
    '<p>' + free + ' W free · 500 W needed</p>' +
    pair(off ? 'Lookout offline' : 'Lookout online',off ?
      'Lose 13 shield and the cannon response to eligible attacks on installations.' :
      'Keep 13 shield and the cannon response. It cannot protect your flagship.') +
    '<p class="outcome">' + (balance < 0 ? 'Insufficient power to start.' : 'Enough power to start.') +
    ' The visitor still blocks completion.</p>';
}
find('#feed').querySelectorAll('button').forEach((b,i) => b.onclick = () => {feed = i; calculate();});
find('#depot').onchange = find('#cannon').onchange = calculate;
calculate();

function page() {
  const id = ['crew','layers','power'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'year';
  for (const p of document.querySelectorAll('[data-page]')) p.hidden = p.dataset.page !== id;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#' + id) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  document.title = find('[data-page="' + id + '"] h1').textContent + ' · Helion studio plan';
  scrollTo(0,0);
}
window.addEventListener('hashchange',page);
page();
