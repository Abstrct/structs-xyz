/**
 * Helion is a local, player-paced story. The clock, visitors, crew and receipts
 * are authored here. Fleet actions run in Chain. No wallet, live orders or timers.
 * A save is a list of choices. Replaying it rebuilds the states and exchanges.
 */
import { AMBIT_NAME, STRUCT_TYPES, canTargetAmbit, typeOf, type Ambit } from '../data/catalogue';
import { Chain, type AttackDetail, type Msg } from '../sim/chain';

export interface Hit { from:string; to:string; damage:number; destroyed:boolean }

export type Lens = 'home' | 'mine' | 'rig' | 'cannon' | 'fleet' | 'orbit' | 'chart' | 'yard' | 'battle' | 'departure';
type Layer = 'Space' | 'Air' | 'Land' | 'Water';
type Crew = 'Mira' | 'Ana' | 'Sol' | 'Astrid';
type Stage = 'wake' | 'contact' | 'proof' | 'call' | 'yard' | 'trial' | 'dispatch' | 'fight'
  | 'breach' | 'rebuild' | 'relief' | 'clear' | 'pending' | 'receipt' | 'horizon' | 'leave' | 'landfall' | 'end';
type Effect = 'none' | 'shot' | 'hit' | 'guard' | 'kill' | 'move' | 'arrival' | 'withdraw'
  | 'theft' | 'payout' | 'launch' | 'build' | 'scan';
export interface HelionState {
  stage: Stage;
  world: 'Helion' | 'Rill';
  day: number;
  elapsed: number;
  minutes: number;
  ore: number;
  buried: number;
  alpha: number;
  refine: number;
  mine: number;
  cannon: boolean;
  auto: boolean;
  paid: boolean;
  lastPaid: boolean;
  visitor: boolean;
  hp: number;
  enemyHp: number;
  escortHp: number;
  layer: Layer;
  enemyLayer: Layer;
  guard: boolean;
  charge: number;
  turn: number;
  fit: 'Tank' | 'SAM';
  trialLayer: 'Space' | 'Land';
  pilot: 'Ana' | 'Sol' | 'None';
  launched: boolean;
  crewReport: string;
  volley: Hit[];
  loot: number;
  stolen: number;
  effect: Effect;
  event: string;
  ending: string;
}
export interface HelionChoice { id: string; label: string; hint: string }
type Fact = [string, string];
export interface HelionBeat {
  lens: Lens;
  chapter: string;
  title: string;
  speaker: Crew;
  line: string;
  choices: HelionChoice[];
  facts: Fact[];
}

export function beginHelion(): HelionState {
  return {
    stage: 'wake', world: 'Helion', day: 1, elapsed: 0, minutes: 56,
    ore: 6, buried: 1, alpha: 1, refine: 5, mine: 2, cannon: true, auto: false,
    paid: false, lastPaid: false, visitor: true, hp: 2, enemyHp: 6, escortHp: 3,
    layer: 'Space', enemyLayer: 'Space', guard: false, charge: 3, turn: 0,
    fit: 'SAM', trialLayer: 'Space', pilot: 'None', launched: false, crewReport: '',
    loot: 0, stolen: 0, effect: 'none', event: 'A foreign fleet has crossed Helion’s night line.', ending: '', volley: [],
  };
}

type Change = (draft: HelionState) => void;
type Order = HelionChoice & { apply: Change };
type Scene = HelionBeat & { orders: Order[] };
function order(id: string, label: string, hint: string, apply: Change): Order {
  return { id, label, hint, apply };
}
function scene(chapter: string, lens: Lens, title: string, speaker: Crew, line: string, facts: Fact[], ...orders: Order[]): Scene {
  return { chapter, lens, title, speaker, line, facts, orders, choices: orders.map(({ id, label, hint }) => ({ id, label, hint })) };
}
function go(s: HelionState, stage: Stage, effect: Effect, event: string, minutes = 0) {
  s.stage = stage;
  s.effect = effect;
  s.event = event;
  if (s.day === 1) s.elapsed += Math.min(minutes, s.minutes);
  s.minutes = Math.max(0, s.minutes - minutes);
}

const ambit = (layer: Layer) => layer.toLowerCase() as Ambit;
const fitType = (fit: HelionState['fit']) => typeOf(fit === 'SAM' ? 10 : 9);
export const fitName = (fit: HelionState['fit']) => fitType(fit).defaultCosmeticName;
function test(fit: HelionState['fit'], layer: Layer) {
  const hull = fitType(fit);
  return canTargetAmbit(hull, 'primaryWeapon', 'land', ambit(layer))
    ? hull.primaryWeaponCharge + ' charge · ' + hull.primaryWeaponDamage + ' damage'
    : 'Out of range';
}

const LEGACY = 'VIII · The last vein';
const CONSEQUENCE = 'VII · The reckoning';

function story(s: HelionState): Scene {
  const consequence = s.day === 1 ? CONSEQUENCE : LEGACY;
  const { pilot, fit, trialLayer } = s;
  const recap: Fact[] = [['Stored', s.ore + ' ore'], ['Vault', s.alpha + ' g Alpha'], ['Greybox', s.refine + '/6']];
  const clock: Fact = ['To dawn', s.minutes + ' min'];
  switch (s.stage) {
    case 'wake':
      return scene('I · Helion', 'home', 'The last hour', 'Astrid',
        'Mira, look up. That fleet just shut our refinery down. Five days of work, one stamp left. Clear the sky before dawn or we start over.',
        [['Spearpoint', '2/6 hull'], ['Stored', '6 ore'], clock],
        order('trace', 'Track the visitor', 'Find their flag · 3 min', d =>
          go(d, 'contact', 'scan', 'Vesper’s flagship. Six hull lights against our two.', 3)),
        order('count', 'Check the hold', 'Trace all six ore · 6 min', d =>
          go(d, 'contact', 'scan', 'Two carried here. Four mined on Helion. One still underground.', 6)));
    case 'contact':
      return scene('II · Contact', 'orbit', 'Two lights left', 'Sol',
        'Spearpoint keeps all six safe while she’s alive. One clean hit kills her. Gambit can take the shot for you if you stay together in Space.',
        [['Visitor', '6/6 hull'], ['Gambit', '3/3 hull'], ['Lookout', 'Buildings only']],
        order('link', 'Assign Gambit', 'Guard before contact · 7 min', d => {
          d.guard = true;
          go(d, 'proof', 'move', 'Gambit will intercept in Space. Both ships can fire back.', 7);
        }),
        order('free', 'Keep Gambit free', 'Decide on the first volley · 3 min', d =>
          go(d, 'proof', 'move', 'Gambit holds off the bow. Spearpoint has no escort assigned.', 3)));
    case 'proof':
      return scene('III · The last stamp', 'rig', 'Greybox is ready', 'Mira',
        'The furnace is still hot. Once the last visitor leaves, we can turn one ore into a gram of Alpha. Do I set Greybox to start on its own?',
        [['Stamps', '5/6'], ['Power', '500 W'], clock],
        order('auto', 'Set auto-start', '4 min · spend 1 ore when orbit clears', d => {
          d.auto = true;
          go(d, 'call', 'scan', 'Greybox will start as soon as the last visitor leaves.', 4);
        }),
        order('manual', 'Keep manual control', '4 min · decide later · 2 min to start', d =>
          go(d, 'call', 'scan', 'Greybox will wait for your signal.', 4)));
    case 'call':
      return scene('IV · North Star', 'chart', 'Their home is open', 'Astrid',
        'The visitor owns Vesper. Four ore there at last light. Ana’s ready to fly. Sol is closer, with one ore of his own to leave behind.',
        [['Ana', 'Empty hold'], ['Sol', '1 exposed away'], ['Vesper', '1 open berth']],
        order('ana', 'Answer Ana', 'Check her approach · 6 min', d => {
          d.pilot = 'Ana';
          go(d, 'yard', 'scan', 'Ana volunteers. Sol takes the watch at Vesper.', 6);
        }),
        order('sol', 'Call Sol', 'Faster launch · 2 min · 1 ore at risk', d => {
          d.pilot = 'Sol';
          go(d, 'yard', 'scan', 'Sol volunteers. Ana watches his home.', 2);
        }));
    case 'yard':
      return scene('V · The proving ground', 'yard', 'One open pad on Land', pilot === 'Sol' ? 'Sol' : 'Ana',
        'I can run one gun. Their flagship’s in Space now. Show me a firing line before I commit.',
        [['Free', '80 W'], ['Longshot', 'SAM · 75 W'], ['Breakaway', 'Tank · 75 W']],
        ...(['SAM', 'Tank'] as const).map(gun =>
          order('test-' + gun.toLowerCase(), 'Test ' + fitName(gun), 'Land → Space · 6 min', d => {
            d.fit = gun;
            go(d, 'trial', gun === 'SAM' ? 'shot' : 'scan', fitName(gun) + ' from Land into Space · ' + test(gun, 'Space') + '.', 6);
          })));
    case 'trial': {
      const dive = trialLayer === 'Land';
      const canFire = canTargetAmbit(fitType(fit), 'primaryWeapon', 'land', ambit(trialLayer));
      const alternate = fit === 'SAM' ? 'Tank' : 'SAM';
      const warning = dive
        ? 'Their ship dives before Longshot reloads. Breakaway gets a shot down here. A surviving flagship can fire straight back.'
        : 'I can dive to Land on three charge. Longshot needs five to reload. Want to see my next move?';
      return scene('V · The proving ground', 'yard', fitName(fit) + (canFire ? ' has a shot' : ' loses the lock'), 'Astrid',
        warning, [['Target', trialLayer], ['Longshot', test('SAM', trialLayer)], ['Breakaway', test('Tank', trialLayer)]],
        order('report', 'Send ' + fitName(fit) + ' report', 'Include the ' + trialLayer + ' trial · 3 min', d =>
          go(d, 'dispatch', 'scan', pilot + ' received the ' + fitName(fit) + ' trial. ' + trialLayer + ' · ' + test(fit, trialLayer) + '.', 3)),
        order('switch', 'Send ' + fitName(alternate) + ' instead', 'Attach both range checks · 3 min', d => {
          d.fit = alternate;
          go(d, 'dispatch', 'scan', pilot + ' received both readings. ' + fitName(alternate) + ' · ' + test(alternate, trialLayer) + '.', 3);
        }),
        ...(!dive ? [order('dive', 'Test their dive', 'Risk the last berth · 8 min', d => {
          d.trialLayer = 'Land';
          go(d, 'trial', 'move', 'Three charge. The flagship dives to Land before Longshot can fire again.', 8);
        })] : []));
    }
    case 'dispatch': {
      const late = s.elapsed >= 36;
      const armed = fit === 'SAM';
      const line = late ? 'Another fleet just took the last berth at Vesper. I waved our pilot off. You’re on your own over Helion.'
        : armed ? (trialLayer === 'Land' ? 'I’ll cover Space and break off if they dive. Can you hold for three passes?'
          : 'I’ll cover Space. If they dive, I’m blind. Can you hold for three passes?')
          : 'I’ll wait for the dive. If they stay over Helion, I can try for all four ore. That leaves you to break the blockade.';
      return scene('V · North Star', 'chart', late ? 'The lane closed' : 'A fresh look at Vesper', late ? 'Astrid' : pilot === 'Ana' ? 'Ana' : 'Sol',
        line, [['Berths', late ? 'Full' : '1 free'], ['Vesper', '4 stored'], ['Dive warning', trialLayer === 'Land' ? 'Sent' : 'None']],
        ...(!late ? [order('sail', 'Signal ' + pilot, armed ? 'Draw them home · 5 min' : 'Risk a raid for four · 5 min', d => {
          d.launched = true;
          go(d, 'fight', 'launch', pilot + ' sailed with ' + fitName(fit) + '. ' + (pilot === 'Sol' ? 'One ore exposed at home.' : 'No ore left behind.'), 5);
        })] : []),
        order('stand', late ? 'Take the helm' : 'Ask them to hold', 'Fight with both allies safe · 2 min', d => {
          d.crewReport = late ? 'Vesper filled. Launch cancelled.' : pilot + ' held at home.';
          go(d, 'fight', 'arrival', d.crewReport + ' Vesper’s guns just lit up.', 2);
        }));
    }
    case 'fight': return battle(s);
    case 'breach': return breach(s);
    case 'rebuild': {
      const empty = !s.ore;
      const anyLeft = s.minutes && !empty;
      return scene(consequence, 'fleet', empty ? (s.day === 1 ? 'They took all six' : 'The hold is empty') : 'A second Spearpoint', 'Ana',
        empty ? 'They emptied the hold before the new hull was ready. Your Alpha is still in the vault.'
          : 'The new ship has a new call sign. Gambit’s old orders died with the last one.' + (s.visitor ? ' The visitor still holds Greybox.' : ' Check the sky.'),
        [['New hull', '6/6'], ['Stored', s.ore + ' ore'], ['Vault', s.alpha + ' g']],
        order('resume', anyLeft ? 'Take command' : 'Close the watch', anyLeft ? 'Check the new guard' : 'Stand down at dawn', d => {
          if (!anyLeft) miss(d, empty ? 'The new Spearpoint came online. No ore left for Greybox.' : 'The replacement came too late for Greybox.');
          else if (!d.visitor) clearSky(d, 'Guard restored.', 'scan');
          else go(d, 'fight', 'arrival', 'Guard restored. Vesper is still in front.');
        }));
    }
    case 'relief':
      return scene(CONSEQUENCE, 'orbit', 'Another shadow', 'Sol',
        'A second fleet just moved up. It’s passing over the far pole. Greybox still sees a visitor. I can track them to the edge.',
        [['Visitors', '1 fleet'], ['Spearpoint', 'On station'], clock],
        order('follow', 'Watch them leave', 'Keep Greybox hot · 5 min', d => {
          go(d, 'relief', 'scan', '', 5);
          clearSky(d, 'The last fleet jumped away.', 'withdraw');
        }),
        order('wait', 'Let the hour go', 'Keep the ore · lose this run', d => miss(d, 'The second fleet left after dawn. Greybox went cold.')));
    case 'clear':
      return scene(consequence, 'rig', 'The sky is ours', 'Mira',
        'Clear skies. Greybox needs one ore for the last stamp. Do we finish the run or save the ore for the next watch?',
        [['Stamps', '5/6'], ['Stored', s.ore + ' ore'], clock],
        order('send', 'Start Greybox', s.minutes <= 2 ? '2 min to start · too late for dawn' : '1 ore → 1 g Alpha · 2 min', d => {
          if (d.minutes <= 2) miss(d, 'Dawn caught us before startup. No ore spent.');
          else go(d, 'pending', 'scan', 'Mira gave the signal. Greybox is humming again.', 2);
        }),
        order('skip', 'Keep the ore', 'Forfeit the five-day run', d => miss(d, 'Greybox stopped at five. Every ore stayed in the hold.')));
    case 'pending':
      return scene(consequence, 'rig', 'The sixth stamp', 'Sol',
        (s.auto ? 'Greybox started the instant the sky cleared.' : 'I can hear Greybox from orbit.') + ' See those five amber lights? When the sixth comes on, the Alpha is safe.',
        [['Stamps', '5/6'], ['Stored', s.ore + ' ore'], ['Vault', s.alpha + ' g']],
        order('confirm', 'Watch Greybox', 'Follow one ore into the vault', d => {
          d.ore--;
          d.alpha++;
          d.refine = 0;
          d.auto = false;
          if (d.day === 1) d.paid = true;
          else d.lastPaid = true;
          go(d, 'receipt', 'payout', 'Six lights. One ore spent. One gram vaulted. 500 W free.');
        }));
    case 'receipt': {
      const first = s.day === 1;
      const credited = first ? s.paid : s.lastPaid;
      const result = credited ? 'One gram safe' : 'The window closed';
      const line = credited ? 'Six stamps. Greybox went quiet, and that gram is beyond their reach.'
        : s.ore ? 'We lost the run. Every ore still counts.' : 'No ore for the last stamp. The vault held.';
      return scene(consequence, 'home', result, 'Astrid',
        line + (first ? ' ' + s.crewReport : ' Helion’s vein is empty. Do we keep her?'), recap,
        ...(first ? [order('later', 'Return a month later', 'Mine the last vein · keep refining', horizon)]
          : [order('stay', 'Stay on Helion', 'Keep the machines and the fleet', d => finish(d, 'Helion holds', 'The lights of Helion stayed on.')),
            order('preview', 'Plot a departure', 'Review what stays behind', d => go(d, 'leave', 'scan', 'A fresh world in range.'))]));
    }
    case 'horizon':
      return scene(LEGACY, 'mine', 'The last vein', 'Astrid',
        (s.stolen ? 'The last ore is all we have.' : 'Four more grams since that night.') + ' Vesper is back. Five days in Greybox again. This time we can take the fleet and leave.',
        [['Buried', '0 ore'], ['Carry', s.ore + ' ore'], ['Greybox', '5/6']],
        order('preview', 'Plot a departure', 'See the price of leaving', d => go(d, 'leave', 'scan', 'A quiet world in range. The crew waits for your call.')),
        order('rematch', 'Fight for the stamp', 'Keep the run alive · ' + s.minutes + ' min', d =>
          go(d, 'fight', 'arrival', 'A month later. Vesper approaches through Air.')),
        order('stay', 'Wait them out', s.launched && trialLayer === 'Land' ? pilot + ' remembers the dive' : 'Shelter the ore · risk the final stamp', d => {
          if (d.launched && d.trialLayer === 'Land') {
            go(d, 'horizon', 'scan', '', 12);
            clearSky(d, d.pilot + ' was watching. Vesper broke away with four minutes left.', 'withdraw');
          } else miss(d, 'Vesper stayed through dawn. The hull and ore survived.');
        }));
    case 'leave':
      return scene(LEGACY, 'departure', 'Last look at Helion', 'Mira',
        'Leaving destroys the extractor, Lookout and Greybox' + (s.refine ? ' with its five stamps' : '') + '. Visitors go home. We carry our ships, Alpha and every loose ore.',
        [['Carry', s.ore + ' ore'], ['Abandon', '3 machines'], ['Rill', '5 buried']],
        order('explore', 'Leave Helion', 'Permanent · take the fleet to Rill', d => {
          d.world = 'Rill';
          d.day++;
          d.minutes = 1440;
          d.visitor = false;
          d.buried = 5;
          d.mine = d.refine = 0;
          d.cannon = d.auto = false;
          go(d, 'landfall', 'launch', 'Helion went dark. The fleet carried ' + d.ore + ' ore to Rill.');
        }),
        order('cancel', 'Turn back', 'Keep Helion and the fleet', d =>
          go(d, !d.hp ? 'breach' : d.visitor ? 'horizon' : 'receipt', 'move', 'The fleet stayed in orbit.')));
    case 'landfall':
      if (!s.hp) return scene(LEGACY, 'fleet', 'An unguarded dawn', 'Ana',
        'The jump saved the hold. Now let’s get a ship over it before we light a single furnace.',
        [['Stored', s.ore + ' ore'], ['Free', '550 W'], ['Guard', 'Missing']],
        order('flagship', 'Rebuild Spearpoint', '50 W · protect the hold on Rill', d => {
          d.hp = 6;
          d.layer = 'Space';
          d.charge = 3;
          go(d, 'landfall', 'build', 'Six lights on the new flagship. All ore guarded.');
        }));
      return scene(LEGACY, 'home', 'First light on Rill', 'Mira',
        'The Council bars living crews from Alpha worlds. They sent us. At dawn the grid can run one rig. Which sound do we want to hear first?',
        [['Buried', '5 ore'], ['Brought', s.ore + ' ore'], ['Grid', '500 W free']],
        ...(s.ore > 0 ? [order('greybox', 'Build Greybox', 'Run the first step on carried ore', d => {
          d.refine = 1;
          finish(d, 'The first stamp', 'Greybox earned its first stamp on Rill. The drill can wait.');
        })] : []),
        order('extractor', 'Build an extractor', 'Earn the first of three mining steps', d => {
          d.mine = 1;
          finish(d, 'The drill sings again', 'First cut complete. All five ore still underground.');
        }));
    case 'end':
      return scene(LEGACY, 'home', s.ending, 'Mira',
        s.world === 'Helion' ? 'We know their silhouette now. By dawn I could pick it out with my lights off.'
          : s.mine ? 'Sol says he can hear the drill from orbit. I left the channel open.' : 'The drill is silent. My next job is getting this ore into the vault.',
        [['Stored', s.ore + ' ore'], ['Vault', s.alpha + ' g'], ['Crew haul', s.loot + ' ore']]);
  }
}

// A pass is one order for each side, in that order, with three block heights
// between salvos. The minutes include the story's approach and signal delays.
const PASS = 3;
const attack = (who: string, target: string): Msg => ({
  '@type': '/structs.structs.MsgStructAttack', operatingStructId: who, targetStructId: [target], weaponSystem: 'primaryWeapon',
});
const move = (who: string, layer: Layer): Msg => ({
  '@type': '/structs.structs.MsgStructMove', structId: who, locationType: 'fleet', slot: 0, ambit: ambit(layer),
});

function battle(s: HelionState): Scene {
  const { layer, enemyLayer, hp, enemyHp, escortHp, guard } = s;
  const linked = guard && layer === 'Space';
  const canShoot = layer === enemyLayer;
  const fighterShot = escortHp > 0 && enemyLayer === 'Space';
  // Aim is locked before orders. Breaking contact dodges a local shot.
  const pursuit = s.turn === 1 ? 'Land' : !canShoot ? layer : null;
  const escape = layer === 'Space' ? 'Air' : 'Space';
  const destination = pursuit && pursuit !== layer ? pursuit : escape;
  const caller = s.day === 1 && s.launched && !s.crewReport;
  const hunt = !pursuit && !s.launched && s.turn >= 3 && linked;
  const lead = hunt ? 'They switched targets. Gambit takes two this pass. Shoot first and I can get you a clean shot on the next one.'
    : pursuit ? 'They’re moving to ' + pursuit + '. Their gun only works in their own layer.'
    : linked ? 'They’re firing at Spearpoint. Gambit counters first, then takes the hit. Spearpoint fires back.'
      : 'They’re firing at Spearpoint. ' + (hp <= 2 ? 'One hit is enough to sink us.' : 'A hit costs two hull.');
  const tail = caller && s.turn === 2 ? ' ' + s.pilot + ' is over Vesper now.'
    : ' Orders resolve first. ' + PASS + ' min per pass.';
  const options: Order[] = [];
  const act = (id: string, label: string, hint: string, msg?: Msg) =>
    options.push(order(id, label, hint, d => resolvePass(d, msg, pursuit, hunt)));
  if (escortHp && !guard && layer === 'Space') {
    act('guard', 'Guard Spearpoint', '1 charge · intercept in Space', {
      '@type': '/structs.structs.MsgStructDefenseSet', defenderStructId: 'wing', protectedStructId: 'ship',
    });
  }
  if (canShoot) {
    act('fire', 'Fire Spearpoint', enemyHp <= 2 ? '3 charge · lethal shot' : '3 charge · hit 2 · take 2 in return', attack('ship', 'rival'));
  }
  if (fighterShot && (guard || !canShoot)) {
    act('wing', 'Fire Gambit', enemyHp <= 2 ? '3 charge · lethal shot' : '3 charge · hit 2 · Gambit takes 2', attack('wing', 'rival'));
  }
  if (destination !== layer) {
    act('move', 'Move to ' + destination, hunt ? '3 charge · leave Gambit exposed'
      : pursuit === destination ? '3 charge · meet them after the move' : '3 charge · break contact', move('ship', destination));
  }
  act('hold', linked && !pursuit ? 'Let them fire' : 'Hold position',
    hunt ? 'Gambit takes the hit alone' : pursuit ? 'Keep charge · watch the approach'
      : linked ? 'Intercept · return up to 3 damage' : 'Take the hit · survivors counter');
  return scene(s.day === 1 ? 'VI · Battle stations' : LEGACY, 'battle', 'Pass ' + (s.turn + 1) + ' · ' + enemyLayer, s.pilot === 'Sol' ? 'Ana' : 'Sol',
    lead + tail,
    [['Spearpoint', layer + ' · ' + hp + '/6'], ['Gambit', escortHp ? escortHp + '/3' + (linked ? ' · guarding' : ' · Space') : 'Lost'],
     ['Vesper', enemyLayer + ' · ' + enemyHp + '/6']], ...options);
}

// Recreate just the surviving fleet structs for one exchange. Chain handles
// weapon reach, defender order, counters, damage, destruction and discharge.
// Home defence, raid eligibility and completing the proof are separate below.
function resolvePass(s: HelionState, msg: Msg | undefined, pursuit: Layer | null, hunt: boolean) {
  const { hp, escortHp, enemyHp, guard } = s;
  const chain = new Chain({
    types: STRUCT_TYPES, seed: 'Helion', height: 100 + 3 * s.turn,
    players: [{ id: 'mira', fleetId: 'home', charge: s.charge - 1 }, { id: 'visitor', fleetId: 'away', charge: 2 }],
    structs: [
      { id: 'ship', typeId: 1, owner: 'mira', ambit: ambit(s.layer), slot: 0, health: hp },
      { id: 'rival', typeId: 1, owner: 'visitor', ambit: ambit(s.enemyLayer), slot: 0, health: enemyHp },
      ...(escortHp ? [{ id: 'wing', typeId: 3, owner: 'mira', ambit: 'space' as const, slot: 1,
        health: escortHp, protects: guard ? 'ship' : null }] : []),
    ],
  });
  if (msg) chain.submit('mira', msg);
  if (pursuit) chain.submit('visitor', move('rival', pursuit));
  else if (hunt) chain.submit('visitor', attack('rival', 'wing'));
  else if (msg?.['@type'] !== '/structs.structs.MsgStructMove') chain.submit('visitor', attack('rival', 'ship'));
  // A queued visitor order can fail because Mira destroyed their ship first.
  const block = chain.produceBlock();
  // The animation replays the actual order of counters, interceptions and
  // shots. A lethal counter can prevent the queued attack altogether.
  for (const event of block.events) {
    if (event.category !== 'struct_attack') continue;
    const attack = event.detail as AttackDetail;
    const attacker = attack.attackerStructId;
    for (const row of attack.eventAttackShotDetail) {
      for (const c of row.eventAttackDefenderCounterDetail ?? []) {
        if (c.counterDamage) s.volley.push({from:c.counterByStructId,to:attacker,damage:c.counterDamage,destroyed:c.counterDestroyedAttacker});
      }
      if (row.damage) s.volley.push({from:attacker,to:row.blockedByStructId || row.targetStructId,damage:row.damage,
        destroyed:!!(row.blockerDestroyed || row.targetDestroyed)});
      if (row.targetCounteredDamage) s.volley.push({from:row.targetStructId,to:attacker,
        damage:row.targetCounteredDamage,destroyed:!!row.targetCounterDestroyedAttacker});
    }
  }
  const { ship, rival, wing } = chain.structs;
  s.hp = ship.health;
  s.enemyHp = rival.health;
  s.escortHp = wing?.health ?? 0;
  s.charge = chain.chargeOf('mira', block.height + 3);
  s.guard = !!(s.hp && s.escortHp && wing.protectedStructId === 'ship');
  s.layer = AMBIT_NAME[ship.ambit] as Layer;
  s.enemyLayer = AMBIT_NAME[rival.ambit] as Layer;
  s.turn++;

  const action = msg?.['@type'];
  const effects: string[] = [];
  if (action === '/structs.structs.MsgStructMove') effects.push('Spearpoint to ' + s.layer);
  if (s.guard && !guard) effects.push('Guard linked');
  if (hp > s.hp) effects.push('Spearpoint −' + (hp - s.hp));
  if (escortHp > s.escortHp) effects.push('Gambit −' + (escortHp - s.escortHp));
  if (enemyHp > s.enemyHp) effects.push('Vesper −' + (enemyHp - s.enemyHp));
  if (pursuit && s.enemyHp) effects.push('Vesper to ' + pursuit);
  else if (action === '/structs.structs.MsgStructMove' && !hunt) effects.push('lock broken');
  const event = effects.join(' · ') + '.';
  const effect: Effect = !s.enemyHp ? 'kill' : !s.hp ? 'hit' : action === '/structs.structs.MsgStructAttack' ? 'shot'
    : s.escortHp < escortHp ? 'guard' : hp > s.hp ? 'hit' : 'move';
  go(s, 'fight', effect, event, PASS);

  if (!s.hp) {
    go(s, 'breach', 'hit', event + ' Command lost.');
  } else if (!s.enemyHp) {
    settleCrew(s, true);
    clearSky(s, event + ' Flagship down.', 'kill');
  } else if (s.day === 1 && s.launched && !s.crewReport && s.turn >= 3 && s.fit === 'SAM') {
    settleCrew(s, false);
    clearSky(s, event + ' Vesper turned home.', 'withdraw');
  } else if (s.minutes === 0) {
    miss(s, 'The blockade lasted past dawn. The hold stayed guarded.');
  } else if (s.turn >= 4) settleCrew(s, true);
}

function breach(s: HelionState): Scene {
  const rescue = s.day === 1 && s.launched && !s.crewReport;
  const shot = s.escortHp && s.enemyLayer === 'Space' && s.enemyHp <= 2;
  return scene(s.day === 1 ? CONSEQUENCE : LEGACY, 'fleet', 'Spearpoint is down', 'Astrid',
    'They can empty the hold before we get a new hull in the air. Lookout only covers buildings. We need to buy the shipyard time.',
    [['Exposed', s.ore + ' ore'], ['Rebuild', '8 min'], ['Power', '50 W']],
    ...(shot ? [order('last-shot', 'Fire Gambit', 'Finish them before they take the ore', d => {
      d.enemyHp = 0;
      d.visitor = false;
      settleCrew(d, true);
      rebuild(d, 'Gambit finished the visitor. New Spearpoint online.', 'kill');
    })] : []),
    ...(rescue ? [order('press', 'Call ' + s.pilot, 'Risk their gun to buy a rebuild', d => {
      d.crewReport = d.pilot + ' lost ' + fitName(d.fit) + ' at Vesper. Zero ore.' + (d.pilot === 'Sol' ? ' Sol lost one.' : '');
      rebuild(d, 'The diversion worked. Spearpoint is back over the hold.', 'build');
    })] : []),
    ...(s.buried === 0 ? [order('escape', 'Prepare to leave', 'Expel the visitor by abandoning Helion', d => go(d, 'leave', 'scan', 'One course out.'))] : []),
    order('replace', 'Rebuild alone', '50 W · risk the entire hold', d => {
      settleCrew(d, false);
      d.stolen += d.ore;
      const loss = d.ore;
      d.ore = 0;
      d.visitor = false;
      rebuild(d, 'Vesper took ' + loss + ' ore. The new Spearpoint came too late.', 'theft');
    }));
}

function rebuild(s: HelionState, event: string, effect: Effect) {
  s.hp = 6;
  s.guard = false;
  s.layer = 'Space';
  s.charge = 3;
  go(s, 'rebuild', effect, event, 8);
}

function settleCrew(s: HelionState, won: boolean) {
  if (s.day !== 1 || !s.launched || s.crewReport) return;
  if (won) {
    s.loot = 4;
    s.crewReport = s.pilot + ' took four at Vesper. They’re exposed back home.';
  } else if (s.fit === 'SAM' && s.trialLayer === 'Land') {
    s.crewReport = s.pilot + ' saw the dive and got away. Zero ore.';
  } else {
    s.crewReport = s.pilot + ' came home without ' + fitName(s.fit) + '. Zero ore.';
  }
  if (s.pilot === 'Sol') s.crewReport += ' Sol lost one.';
}

function clearSky(s: HelionState, event: string, effect: Effect) {
  if (!s.minutes) return miss(s, event + ' Dawn came first.');
  if (s.day === 1 && s.elapsed >= 42 && s.stage !== 'relief') {
    // A separate fleet joined the queue late in the watch.
    s.visitor = true;
    go(s, 'relief', effect, event + ' A second fleet moved up.');
    return;
  }
  s.visitor = false;
  go(s, s.auto ? 'pending' : 'clear', effect, event + (s.auto ? ' Greybox started on its own.' : ' Orbit clear.'));
}

function miss(s: HelionState, message: string) {
  settleCrew(s, true);
  s.refine = 0;
  s.auto = s.visitor = false;
  go(s, 'receipt', 'withdraw', message, s.minutes);
}

function horizon(s: HelionState) {
  // Day two's third mining credit empties the vein. Twenty-four more windows
  // cover four full refinery runs, then another five credits by day thirty.
  s.day = 31;
  s.minutes = 16;
  s.buried = s.mine = 0;
  s.ore++;
  const grams = Math.min(4, s.ore - 1);
  s.alpha += grams;
  s.ore -= grams;
  s.refine = 5;
  s.turn = 0;
  s.charge = 3;
  s.visitor = true;
  s.enemyLayer = 'Air';
  // Damage persists. Only destroyed hulls can have fresh replacements.
  if (!s.enemyHp) s.enemyHp = 6;
  if (!s.escortHp) s.escortHp = 3;
  go(s, 'horizon', 'arrival', 'Last ore mined. ' + grams + ' g refined this month. ' +
    (s.enemyHp === 6 ? 'Six lights over Helion.' : 'Their old scars are still there.'));
}

function finish(s: HelionState, title: string, event: string) {
  s.ending = title;
  go(s, 'end', s.world === 'Rill' ? 'build' : 'guard', event);
}

export function helionBeat(state: HelionState): HelionBeat {
  const { orders: _, ...beat } = story(state);
  return beat;
}

/** Ignore unavailable/stale controls. Resolving never mutates a saved turn. */
export function advanceHelion(state: HelionState, id: string): HelionState {
  const choice = story(state).orders.find(o => o.id === id);
  if (!choice) return state;
  const draft:HelionState = { ...state, volley:[] };
  choice.apply(draft);
  return draft;
}
