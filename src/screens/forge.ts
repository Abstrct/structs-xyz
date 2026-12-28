/* The Forge: every message the chain's structs module accepts — all of them — as a form
 * built from the deployed proto schema. Smart defaults from your empire, the proto's own
 * documentation, a dry run against the chain, and one button to queue it.
 *   #/forge            the catalogue
 *   #/forge/<MsgName>  one message, ready to fill */
import '../styles/forge.css';
import '../styles/dc-lab.css';
import type { Engine } from '../core/engine';
import { h, toast, copyText, confirmBox } from '../core/dom';
import { audio } from '../core/audio';
import { PanelScreen } from './panelScreen';
import { MSGS, ENUMS, NESTED, PROTO_REF, type FieldSpec, type MsgSpec } from '../wallet/schema.gen';
import { encodeMsg, typeUrlOf, validateMsg, type Msg } from '../wallet/encode';
import { wallet } from '../wallet/wallet';
import { txq } from '../wallet/queue';
import { typeOf } from '../data/catalogue';
import { empire } from '../game/empire';
import { chainId, simulate, signTx, account, DEFAULT_GAS, FEE_DENOM, stripCosmosTail } from '../wallet/tx';
import { openVault } from '../ui/vault';
import { kids } from '../ui/orderFormat';
import { replaceRoute } from '../core/nav';
import { icon } from '../ui/icons';
import { keepFocus } from '../ui/keepFocus';
import { store } from '../chain/store';
import { humanize } from '../core/util';

/** Groups, in the order a commander reaches for them: a picture and a word each (the full name on
 * hover). Inside a group a message drops the group's own word ("Struct Attack" is "Attack" under Structs). */
interface Group { label: string; full: string; re: RegExp; ico: string; strip: string }
/* Each group named in plain words; the chain's own name for it (the message type prefix) is its
 * hover, and shows beside the word in Expert mode. */
const GROUPS: Group[] = [
  { label: 'Units', full: 'Your ships and buildings', re: /^MsgStruct/, ico: 'build', strip: 'Struct ' }, { label: 'Ship market', full: 'Fleet Depots: guild shops for ships', re: /^MsgFleetDepot/, ico: 'ship', strip: 'Fleet Depot ' }, { label: 'Fleet', full: 'Your fleet', re: /^MsgFleet/, ico: 'ship', strip: 'Fleet ' },
  { label: 'Planet', full: 'Your planet', re: /^MsgPlanet/, ico: 'planet', strip: 'Planet ' }, { label: 'Commander', full: 'You, the commander', re: /^MsgPlayer/, ico: 'base', strip: 'Player ' },
  { label: 'Vaults', full: 'Alpha between player and guild vaults', re: /^MsgVault/, ico: 'alpha', strip: 'Vault ' },
  { label: 'Guild bank', full: 'Guild bank: tokens and their alpha', re: /^MsgGuildBank/, ico: 'bank', strip: 'Guild Bank ' }, { label: 'Team members', full: 'Joining and leaving a guild', re: /^MsgGuildMembership/, ico: 'team', strip: 'Guild Membership ' },
  { label: 'Guild', full: 'Running a guild', re: /^MsgGuild/, ico: 'flag', strip: 'Guild ' },
  { label: 'Power plants', full: 'Energy: reactors', re: /^MsgReactor/, ico: 'power', strip: 'Reactor ' }, { label: 'Power hubs', full: 'Energy: substations', re: /^MsgSubstation/, ico: 'grid', strip: 'Substation ' },
  { label: 'Power links', full: 'Energy: allocations', re: /^MsgAllocation/, ico: 'send', strip: 'Allocation ' },
  { label: 'Power sellers', full: 'Energy market: providers', re: /^MsgProvider/, ico: 'market', strip: 'Provider ' }, { label: 'Power deals', full: 'Energy market: agreements', re: /^MsgAgreement/, ico: 'rules', strip: 'Agreement ' },
  { label: 'Permissions', full: 'Who may act for you', re: /^MsgPermission/, ico: 'lock', strip: 'Permission ' }, { label: 'Keys', full: 'Keys that act as you', re: /^MsgAddress/, ico: 'key', strip: 'Address ' },
  { label: 'Game rules', full: 'The game’s own settings', re: /^MsgUpdateParams/, ico: 'gear', strip: '' },
];
/** The chain's name for a group: its message type prefix (MsgStruct…, MsgGuildBank…). */
const chainName = (g: Group) => g.re.source.replace(/^\^/, '') + '…';
/** The message Code Lab opens on: the everyday move the Academy's lesson looks inside. */
const FIRST = 'MsgStructAttack';
const EVERYDAY = 'Everyday';

const START_HERE = ['MsgStructAttack', 'MsgStructBuildInitiate', 'MsgFleetMove', 'MsgPlanetExplore', 'MsgStructDefenseSet', 'MsgVaultSend'];

const human = (n: string) => n.replace(/^Msg/, '').replace(/([a-z])([A-Z])/g, '$1 $2');

/* Each message in a player's words, for the list (the chain's own name is the row's hover, and shows
 * beside it in Expert mode). Messages not named here keep their chain name, made readable. */
const PLAIN: Record<string, string> = {
  MsgStructAttack: 'Attack', MsgStructBuildInitiate: 'Build', MsgStructBuildComplete: 'Finish a build', MsgStructBuildCancel: 'Cancel a build',
  MsgStructDefenseSet: 'Guard', MsgStructDefenseClear: 'Unguard', MsgStructMove: 'Move', MsgStructStealthActivate: 'Stealth on', MsgStructStealthDeactivate: 'Stealth off',
  MsgStructActivate: 'Switch on', MsgStructDeactivate: 'Switch off', MsgStructDeactivateBatch: 'Switch off many', MsgStructTrash: 'Scrap',
  MsgStructGeneratorInfuse: 'Fuel a generator', MsgStructOreMinerComplete: 'Finish mining', MsgStructOreRefineryComplete: 'Finish refining',
  MsgFleetDepotBuy: 'Buy a ship', MsgFleetDepotSell: 'Sell a ship', MsgFleetDepotUpdateListing: 'Set prices', MsgFleetDepotSabotage: 'Sabotage a dark depot',
  MsgSubstationFleetDepotConnect: 'Plug a depot in', MsgSubstationFleetDepotDisconnect: 'Unplug a depot', MsgSubstationUpdateConnectionCapacityMaximum: 'Limit each player',
  MsgProviderRecoverBalance: 'Collect what’s left', MsgVaultIBCTransfer: 'Send to another chain',
  MsgFleetMove: 'Fly', MsgPlanetExplore: 'Explore', MsgPlanetRaidComplete: 'Finish a raid', MsgPlanetUpdateName: 'Name it',
  MsgPlayerSend: 'Send from an address', MsgVaultSend: 'Send alpha', MsgPlayerUpdateName: 'Your name', MsgPlayerUpdatePfp: 'Your picture', MsgPlayerUpdatePfpClientRenderAttributes: 'Your face',
  MsgPlayerUpdatePrimaryAddress: 'Main key', MsgPlayerUpdateGuildRank: 'Set a rank',
  MsgGuildCreate: 'Start a guild', MsgGuildUpdateName: 'Name it', MsgGuildUpdatePfp: 'Its picture', MsgGuildUpdateOwnerId: 'New leader', MsgGuildUpdateEndpoint: 'Its web address',
  MsgGuildRankPurchase: 'Buy a rank', MsgGuildMembershipJoinByRankPurchase: 'Buy your way in', MsgGuildUpdateRankPurchase: 'Rank prices',
  MsgGuildMembershipJoin: 'Join', MsgGuildMembershipRequest: 'Ask to join', MsgGuildMembershipInvite: 'Invite', MsgGuildMembershipKick: 'Remove a member',
  MsgGuildMembershipInviteApprove: 'Accept an invite', MsgGuildMembershipInviteDeny: 'Turn down an invite', MsgGuildMembershipInviteRevoke: 'Take back an invite',
  MsgGuildMembershipRequestApprove: 'Let them in', MsgGuildMembershipRequestDeny: 'Say no', MsgGuildMembershipRequestRevoke: 'Take back a request',
  MsgGuildBankMint: 'Make tokens', MsgGuildBankRedeem: 'Cash in tokens', MsgGuildBankConvert: 'Alpha to tokens', MsgGuildBankConvertToken: 'Tokens to alpha',
  MsgReactorInfuse: 'Put in alpha', MsgReactorDefuse: 'Take out alpha', MsgReactorCancelDefusion: 'Keep it in', MsgReactorBeginMigration: 'Move to another plant', MsgReactorRestart: 'Restart',
  MsgSubstationCreate: 'New hub', MsgSubstationDelete: 'Remove a hub', MsgSubstationPlayerConnect: 'Plug a player in', MsgSubstationPlayerDisconnect: 'Unplug a player', MsgSubstationPlayerMigrate: 'Move players',
  MsgSubstationAllocationConnect: 'Plug a link in', MsgSubstationAllocationDisconnect: 'Unplug a link', MsgSubstationUpdateName: 'Name it', MsgSubstationUpdatePfp: 'Its picture',
  MsgAllocationCreate: 'New link', MsgAllocationDelete: 'Remove a link', MsgAllocationUpdate: 'Change a link', MsgAllocationTransfer: 'Give a link away',
  MsgProviderCreate: 'Sell power', MsgProviderDelete: 'Stop selling', MsgProviderWithdrawBalance: 'Collect earnings', MsgProviderUpdateAccessPolicy: 'Who can buy',
  MsgAgreementOpen: 'Rent power', MsgAgreementClose: 'End a rental', MsgAgreementCapacityIncrease: 'Rent more', MsgAgreementCapacityDecrease: 'Rent less', MsgAgreementDurationIncrease: 'Rent longer',
  MsgAddressRegister: 'Add a key', MsgAddressRevoke: 'Remove a key', MsgUpdateParams: 'Game settings',
};
/** A message's name in the list: plain words where there are some, its chain name made readable elsewhere. */
const listName = (n: string, strip: string) => PLAIN[n] || (strip && human(n).startsWith(strip) ? human(n).slice(strip.length) : human(n));

/* ── Fields in plain words ────────────────────────────────────────────────
 * Each box gets a name a player would use ("Your ship", "Targets"); the field's real name (the one
 * in the code below it) sits small beside it, so the form still teaches the code. */
const LABELS: Record<string, string> = {
  operatingStructId: 'Your ship', targetStructId: 'Targets', weaponSystem: 'Weapon', structId: 'Your struct', structTypeId: 'What to build',
  operatingAmbit: 'Layer', ambit: 'Layer', slot: 'Slot', playerId: 'Player', planetId: 'Planet', fleetId: 'Fleet', guildId: 'Guild',
  defenderStructId: 'Guard', protectedStructId: 'Protect', destinationLocationId: 'Go to', locationType: 'Kind of place',
  substationId: 'Substation', reactorId: 'Reactor', allocationId: 'Allocation', providerId: 'Provider', agreementId: 'Agreement', infusionId: 'Infusions',
  amount: 'Amount', infuseAmount: 'Amount', to_address: 'Send to', from_address: 'From', address: 'Address', primaryAddress: 'Main address',
  delegator_address: 'Your address', validator_address: 'Validator', name: 'Name', playerName: 'Name', pfp: 'Picture', endpoint: 'Web address',
  permissions: 'Permissions', permission: 'Permission', objectId: 'Object', power: 'Power', capacity: 'Capacity', duration: 'Duration',
  proof: 'Proof', nonce: 'Nonce', rate: 'Price', accessPolicy: 'Who can rent', owner: 'Owner', controller: 'Controller', guildRank: 'Rank', rank: 'Rank',
  ownerId: 'From vault', recipientOwnerId: 'To vault', targetRank: 'Rank to reach', maxPrice: 'Most you pay', expectedRank: 'Your rank now', expectedGuildId: 'Your guild now',
  depotId: 'Depot', typeId: 'Ship type', recipientDepotId: 'To depot', quantity: 'How many', maximumTotal: 'Most you pay', minimumTotal: 'Least you take', deliveryMode: 'Delivery (fleet or depot)',
  bid: 'Depot pays', ask: 'Depot asks', maximum: 'Most in stock', referenceHeight: 'Proof block', denom: 'Paid in', rateCapacity: 'Power per payment (mW)', batchSize: 'Rentals per go',
  connectionCapacityMaximum: 'Most each (mW)', fromOwnerId: 'Vault owner', priorityDenoms: 'Coins to save first', sourceChannel: 'Channel', receiver: 'Send to',
};
/** The same field can mean something else in one message. */
const LABELS_BY_MSG: Record<string, Record<string, string>> = {
  MsgFleetMove: { destinationLocationId: 'Fly to' },
  MsgStructBuildInitiate: { playerId: 'Builder', operatingAmbit: 'Build on layer' },
  MsgStructMove: { ambit: 'To layer', slot: 'To slot' },
  MsgPlayerSend: { from_address: 'From (a vault or key)' },
};
function labelFor(msg: string, f: FieldSpec): string {
  return LABELS_BY_MSG[msg]?.[f.name] || LABELS[f.name] || humanize(f.name.replace(/_?[iI]ds?$/, '')) || f.name;
}
/** A box that must be filled for the move to make sense (the proto marks none, so: the ids, the
 * amounts and the names a move acts on; pictures, web addresses and other extras are optional). */
const OPTIONAL = new Set(['pfp', 'endpoint', 'pfpClientRenderAttributes', 'playerPfp', 'playerPfpClientRenderAttributes', 'controller', 'owner', 'entrySubstationId', 'migrationSubstationId', 'proofPubKey', 'proofSignature',
  // v0.22: an empty owner selects the signer's own vault; an empty delegator, that vault's position.
  'ownerId', 'delegator_address', 'expectedGuildId', 'fromOwnerId', 'priorityDenoms', 'packetMemo', 'recipientDepotId']);
const NEEDED_NUMBERS = new Set(['structTypeId', 'amountAlpha', 'amountToken', 'power', 'capacity', 'duration', 'capacityIncrease', 'capacityDecrease', 'durationIncrease', 'targetRank', 'maxPrice', 'typeId', 'quantity', 'maximumTotal', 'referenceHeight']);
function isRequired(f: FieldSpec): boolean {
  if (OPTIONAL.has(f.name) || f.kind === 'bool' || f.kind === 'enum' || f.kind === 'msg') return false;
  if (f.kind === 'string' || f.kind === 'coin' || f.kind === 'dec') return true;
  return NEEDED_NUMBERS.has(f.name);
}
const isEmpty = (v: unknown) => v === undefined || v === '' || (Array.isArray(v) && !v.length);

/** A plausible example for one box: the commander's own ids where there are some, else real ids
 * from the galaxy, else ids of the right shape. */
function exampleFor(msg: string, f: FieldSpec): string {
  const me = wallet.active?.playerId ? empire.players.get(wallet.active.playerId) : undefined;
  const mine = me ? [...empire.allStructs()].filter(([p]) => p.playerId === me.playerId).map(([, s]) => s) : [];
  const armed = mine.filter((s) => s.type?.category === 'fleet' && !s.destroyed);
  const someone = [...store.players.values()].find((p) => p.name && p.id !== me?.playerId && p.planetId);
  const pick = (k: number) => [...store.players.values()][k];
  switch (f.name) {
    case 'operatingStructId': case 'structId': return armed[0]?.id || mine[0]?.id || '5-1204';
    case 'targetStructId': return '5-1388';
    case 'defenderStructId': return armed[0]?.id || '5-1204';
    case 'protectedStructId': return armed[1]?.id || mine[1]?.id || '5-1205';
    case 'weaponSystem': return 'primaryWeapon';
    case 'playerId': case 'objectId': case 'ownerId': return me?.playerId || someone?.id || '1-404';
    case 'depotId': case 'recipientDepotId': return '12-1';
    case 'typeId': return '9';
    case 'deliveryMode': return 'fleet';
    case 'denom': return `uguild.${me?.guildId || '0-1'}`;
    case 'recipientOwnerId': return someone?.id || pick(1)?.id || '1-7';
    case 'planetId': return me?.planetId || someone?.planetId || '2-1';
    case 'destinationLocationId': return someone?.planetId || pick(1)?.planetId || '2-7';
    case 'fleetId': return me?.fleetId || someone?.fleetId || '9-1';
    case 'guildId': return me?.guildId || [...store.guilds.keys()][0] || '0-1';
    case 'structTypeId': return msg === 'MsgStructBuildInitiate' ? '5' : '1';
    case 'operatingAmbit': case 'ambit': return msg === 'MsgStructBuildInitiate' ? 'air' : 'space';
    case 'slot': return '0';
    case 'locationType': return 'planet';
    case 'name': case 'playerName': return 'Starlight Crew';
    case 'nonce': return '1';
    case 'proof': return '0000a1b2c3d4e5f6';
  }
  if (/[aA]ddress$/.test(f.name)) return me?.address || someone?.primaryAddress || '';
  if (/substationId$/i.test(f.name)) return '4-1';
  if (/reactorId$/.test(f.name)) return '3-1';
  if (/allocationId$/.test(f.name)) return '6-1';
  if (/providerId$/.test(f.name)) return '10-1';
  if (/agreementId$/.test(f.name)) return '11-1';
  if (f.kind === 'coin') return f.repeated ? '1000000ualpha' : '1000000';
  if (f.kind === 'dec') return '0.05';
  if (f.kind.startsWith('uint') || f.kind.startsWith('int')) return '1';
  return '';
}

/** Charge-spending messages (ante maps.go) and the type field that prices them. */
const CHARGED = new Set(['MsgStructActivate', 'MsgStructAttack', 'MsgStructBuildInitiate', 'MsgStructDefenseClear', 'MsgStructDefenseSet', 'MsgStructMove', 'MsgStructStealthActivate', 'MsgStructStealthDeactivate', 'MsgStructTrash']);

export class ForgeScreen extends PanelScreen {
  private list!: HTMLElement;
  private form!: HTMLElement;
  private filter = '';
  private current: string | null = null;

  constructor(engine: Engine, navigate: (hash: string) => void) { super(engine, navigate, 'forge', 8.8); }

  /** The open group in the list (one at a time, like a console menu), and the ? button's state. */
  private openGroup: string | null = null;
  private why = false;
  private frame!: HTMLElement;
  /** The open form's signer refresh (null on the empty Code Lab). */
  private formSync: (() => void) | null = null;

  protected mount(params: Record<string, string>) {
    // The screen lives on between visits, but its search box comes back empty: so does the search.
    this.filter = '';
    const search = h('input', { class: 'input', placeholder: `Search ${Object.keys(MSGS).length} messages…`, 'aria-label': 'Search messages', spellcheck: false }) as HTMLInputElement;
    search.addEventListener('input', () => { this.filter = search.value.trim().toLowerCase(); this.paintList(); });
    this.list = h('div', { class: 'fg-list scroll' });
    this.form = h('div', { class: 'fg-form scroll' });
    const whyBtn = h('button', { class: 'btn ghost icon dc-why-btn' + (this.why ? ' active' : ''), 'aria-label': 'Explain', 'aria-pressed': this.why ? 'true' : 'false', title: 'Explain: show what each message and box means',
      onclick: () => { this.why = !this.why; audio.play('select'); this.frame.classList.toggle('dc-why', this.why); whyBtn.classList.toggle('active', this.why); whyBtn.setAttribute('aria-pressed', this.why ? 'true' : 'false'); } },
    h('span', { html: icon('help', 18) }));
    this.frame = h('div', { class: 'fg' + (this.why ? ' dc-why' : '') },
      h('aside', { class: 'fg-side panel' },
        h('div', { class: 'panel-head' }, h('span', { class: 'fg-title' }, h('span', { html: icon('code', 20) }), h('span', { class: 't-label' }, 'Code Lab')), h('span', { class: 't-tiny c-hint x-only' }, `structsd ${PROTO_REF}`), whyBtn),
        h('div', { class: 'panel-body' }, search), this.list),
      h('main', { class: 'fg-main panel player' }, this.form));
    this.root.append(this.frame);
    // Own names only: /forge/constructor must not find Object.prototype's.
    // No message named: open on a real one (Struct Attack) with its example filled in, so the move,
    // its plain form and its code all show at once.
    // A name the game doesn't know shows as that, never as some other move.
    const named = params.msg && Object.hasOwn(MSGS, params.msg) ? params.msg : null;
    this.missing = params.msg && !named ? params.msg.slice(0, 60) : '';
    this.current = named || (this.missing ? null : Object.hasOwn(MSGS, FIRST) ? FIRST : null);
    // Opening fresh on the first move (bare /forge, or its own link: a reload, a share, back and
    // forward) fills its example in, so the screen shows a real move at once.
    this.exampleOnce = !!this.current && this.current === FIRST;
    if (!named && this.current) replaceRoute('/forge/' + this.current);
    // The message on show opens its own group; with none, the everyday moves.
    this.openGroup = this.current ? (GROUPS.find((g) => g.re.test(this.current!))?.label ?? EVERYDAY) : EVERYDAY;
    this.paintList();
    this.paintForm();
    // Arriving on a message (a link, a lesson): its row sits in the middle of the list, not below
    // the fold (on a phone the list is a short box over the form).
    const on = this.list.querySelector<HTMLElement>('.fg-item.on');
    if (on) {
      const box = this.list.getBoundingClientRect(), r = on.getBoundingClientRect();
      if (r.top < box.top || r.bottom > box.bottom) this.list.scrollTop += r.top - box.top - (box.height - r.height) / 2;
    }
    // A vault unlocking (or locking) only changes who signs: the boxes keep what was typed.
    this.cleanup.push(wallet.onChange(() => (this.formSync ? this.formSync() : this.paintForm())));
  }

  private paintList() {
    const seen = new Set<string>();
    const match = (n: string) => !this.filter || n.toLowerCase().includes(this.filter) || human(n).toLowerCase().includes(this.filter) || (PLAIN[n] || '').toLowerCase().includes(this.filter) || MSGS[n].doc.toLowerCase().includes(this.filter);
    // The moves every commander makes come first (shown again in their own group below).
    const start = this.filter ? [] : START_HERE.filter((n) => MSGS[n]);
    const groups: { g: Group; names: string[] }[] = [
      ...(start.length ? [{ g: { label: EVERYDAY, full: 'Start here: everyday moves', re: /^$/, ico: 'star', strip: '' }, names: start }] : []),
      ...GROUPS.map((g) => {
        // A search for the group itself ("units", "power plant") shows the whole group.
        const whole = !!this.filter && (g.label.toLowerCase().includes(this.filter) || g.full.toLowerCase().includes(this.filter));
        const names = Object.keys(MSGS).filter((n) => g.re.test(n) && !seen.has(n) && (whole || match(n)));
        for (const n of names) seen.add(n);
        return { g, names };
      })].filter(({ names }) => names.length);
    // The cursor (keyboard, pad) stays on the header or message it was on.
    keepFocus(this.list, () => this.list.replaceChildren(...groups.map(({ g, names }) => {
      // A search opens every group with a hit; otherwise one group at a time.
      const open = !!this.filter || this.openGroup === g.label;
      return h('div', { class: 'fg-group' + (open ? ' open' : '') },
        h('button', { class: 'fg-gh', 'aria-expanded': open ? 'true' : 'false', title: g.re.source === '^$' ? g.full : `${g.full} · ${chainName(g)}`,
          onclick: () => { audio.play('select'); this.openGroup = this.openGroup === g.label ? null : g.label; this.paintList(); } },
        h('span', { class: 'fg-gh-ico', html: icon(g.ico, 18) }), h('span', { class: 'fg-gh-word' }, g.label, g.re.source === '^$' ? null : h('span', { class: 'fg-gh-chain x-only' }, ` ${chainName(g)}`)), h('span', { class: 'fg-gh-n' }, String(names.length))),
        ...(open ? names.map((n) => h('button', { class: 'fg-item' + (n === this.current ? ' on' : ''), title: `${PLAIN[n] ? `${PLAIN[n]} · ` : ''}${n}` + (CHARGED.has(n) ? ' · spends charge' : ''), onclick: (ev: MouseEvent) => { audio.play('select'); this.current = n; replaceRoute('/forge/' + n); this.paintList(); this.paintForm(); this.showForm(ev.detail === 0); } },
          h('span', null, listName(n, g.strip), PLAIN[n] ? h('span', { class: 'fg-gh-chain x-only' }, ` ${n.replace(/^Msg/, '')}`) : null), CHARGED.has(n) ? h('span', { class: 'fg-charge', 'aria-label': 'spends charge', html: icon('charge', 12) }) : null)) : []));
    })));
  }

  /** After a pick: on a phone (one scroll, the form above the list) the page goes back up to the form.
   * A pad or keyboard pick (`keys`) also puts the cursor in the form's first box; a finger's doesn't
   * (that would open the on-screen keyboard over the form). */
  private showForm(keys: boolean) {
    if (matchMedia('(max-width: 559px)').matches) this.frame.scrollTo({ top: 0, behavior: this.engine.reduceMotion ? 'auto' : 'smooth' });
    if (keys || document.body.classList.contains('pad')) {
      const first = this.form.querySelector<HTMLElement>('.fg-fields :is(input, select, textarea)');
      first?.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    }
  }

  /** The next form painted fills its example in (the screen opened with no message named). */
  private exampleOnce = false;
  /** A message name in the route that the game doesn't have. */
  private missing = '';

  private paintForm() {
    const name = this.current;
    this.formSync = null;
    if (!name && this.missing) {
      this.form.replaceChildren(h('div', { class: 'fg-hero', title: `The game has no message called ${this.missing}.` },
        h('span', { class: 'fg-hero-ico', html: icon('find', 64) }),
        h('div', { class: 't-display c-enemy' }, 'No such message'),
        h('div', { class: 'mono c-hint' }, this.missing),
        h('button', { class: 'btn solid', onclick: () => { audio.play('select'); this.missing = ''; this.current = FIRST; this.exampleOnce = true; replaceRoute('/forge/' + FIRST); this.paintList(); this.paintForm(); } },
          h('span', { html: icon('code', 14) }), human(FIRST))));
      return;
    }
    if (!name) {
      this.form.replaceChildren(h('div', { class: 'fg-hero', title: 'Every move in the game is a message: a command with named details, just like calling a function in code.' },
        h('span', { class: 'fg-hero-ico', html: icon('code', 64) }),
        h('div', { class: 't-display c-player' }, 'Code Lab'),
        h('div', { class: 'dc-num c-hint', title: `${Object.keys(MSGS).length} messages` }, h('span', { html: icon('rules', 16) }), String(Object.keys(MSGS).length)),
        h('div', { class: 'fg-pick' }, 'Pick a message'),
        h('div', { class: 't-body c-hint dc-hint' }, `Every move in the game is a message: a command with named details, just like calling a function in code. Here are all ${Object.keys(MSGS).length} messages the game accepts. Pick one on the left (try the everyday moves at the top), fill in its boxes, and watch it turn into code.`),
        h('div', { class: 't-tiny c-hint dc-hint' }, 'Messages marked ⚡ use charge: they wait until you have enough.')));
      return;
    }
    const spec = MSGS[name];
    const values: Record<string, unknown> = {};
    const out = h('pre', { class: 'fg-json mono' });
    // The same message as a function call: the shape of code a curious player already knows.
    const code = h('code', { class: 'fg-code-line' });
    const status = h('div', { class: 't-tiny fg-status' });
    const fields = spec.fields.filter((f) => !(f.name === 'creator' || f.name === 'authority' || f.deprecated));
    /** The boxes still empty that the move needs, in plain words. */
    const missing = () => fields.filter((f) => isRequired(f) && isEmpty(values[f.name]));
    const setters = new Map<string, (v: string) => void>();
    const boxes = new Map<string, HTMLElement>();
    /** Queue or Dry run was pressed with boxes still empty: from then on the empty ones are a warning.
     * Before that they are only what comes next (a form that opens half-filled is not a mistake). */
    let tried = false;
    const refresh = () => {
      const msg = this.build(name, spec, values);
      // Drafting without a vault is fine; only the signer is missing.
      const errs = validateMsg(msg).filter((e) => wallet.active || !/needs a creator/.test(e));
      const need = missing();
      let bytes = 0;
      try { bytes = encodeMsg(msg).length; } catch { /* reported by validate */ }
      out.textContent = JSON.stringify({ '@type': msg.typeUrl, ...msg.value }, null, 2);
      code.textContent = callFor(name, fields.map((f) => f.name), values);
      for (const [k, el] of boxes) { const n = need.some((f) => f.name === k); el.classList.toggle('need', n); el.classList.toggle('warn', n && tried); }
      // Valid only when the move is whole: every box it needs is filled and the chain's encoder takes it.
      const labels = need.map((f) => labelFor(name, f)).join(', ');
      status.className = 't-tiny fg-status ' + (errs.length ? 'c-enemy' : need.length ? (tried ? 'c-warn' : 'c-hint next') : 'c-player');
      status.title = need.length && !tried ? 'Fill in these boxes, then Queue it or try a Dry run' : '';
      status.replaceChildren(...(errs.length ? [errs.join(' · ')]
        : need.length ? (tried ? [h('span', { html: icon('help', 14) }), `Fill in: ${labels}`] : [h('span', { html: icon('target', 14) }), `Next: ${labels}`])
        : [h('span', { html: icon('check', 14) }), 'Ready', h('span', { class: 'x-only' }, ` · ${bytes} bytes on the wire`)]));
    };
    const inputs = fields.map((f) => { const el = this.field(name, f, values, refresh, setters); boxes.set(f.name, el); return el; });
    const fillExample = () => {
      for (const f of fields) { const v = exampleFor(name, f); const set = setters.get(f.name); if (v && set) set(v); }
      audio.play('select');
      refresh();
    };
    const example = h('button', { class: 'btn ghost fg-example', title: 'Fill every box with an example: your own ships if you have a commander, otherwise real-looking ids. Then read it as code.', onclick: fillExample },
      h('span', { html: icon('dice', 14) }), 'Example');
    const queue = h('button', { class: 'btn solid big', title: 'Queue it: sign and send this message' }, h('span', { class: 'dc-face a' }, 'A'), 'Queue') as HTMLButtonElement;
    const simWord = h('span', null, 'Dry run');
    const sim = h('button', { class: 'btn secondary big', title: 'Dry run: ask the chain whether it would accept this, without sending it' }, h('span', { class: 'dc-face x' }, 'X'), simWord) as HTMLButtonElement;
    /** Pressed with boxes still empty: say which, and nothing else happens. */
    const blocked = () => {
      if (!missing().length) return false;
      tried = true;
      audio.play('deny'); refresh();
      status.classList.remove('flash'); void status.offsetWidth; status.classList.add('flash');
      return true;
    };
    queue.addEventListener('click', async () => {
      if (blocked()) return;
      if (wallet.state !== 'unlocked') { openVault(); return; }
      try {
        const msg = this.build(name, spec, values);
        // Hand-built messages get one look before they're signed: what, by whom, with which values.
        const summary = Object.entries(msg.value).filter(([k]) => k !== 'creator').map(([k, v]) => `${k} = ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ');
        const acct = wallet.active;
        if (!(await confirmBox(human(name), `Sign as ${acct?.label || 'your commander'} (${acct?.address || ''}): ${summary || 'no fields'}`, 'Queue it', /Send|Bank|Reactor|Provider|Agreement|Allocation|Trash|Delete|Kick|Revoke|Owner/.test(name) ? 'enemy' : 'player'))) return;
        const p = acct?.playerId ? empire.players.get(acct.playerId) : undefined;
        txq.enqueue(msg, { source: 'forge', lane: CHARGED.has(name) ? 'action' : 'immediate', chargeCost: CHARGED.has(name) ? chargeFor(name, values, p) : undefined, label: human(name) });
        audio.play('confirm');
        toast(`${human(name)} queued`, 'player');
      } catch (e) { audio.play('deny'); toast((e as Error).message, 'enemy'); }
    });
    sim.addEventListener('click', async () => {
      // A dry run asks the chain, which only answers a real account: without a commander it is off
      // (its title says why), never a surprise Enlist window. A locked vault opens to unlock.
      if (simOff()) { audio.play('deny'); status.className = 't-tiny fg-status c-warn'; status.replaceChildren(h('span', { html: icon('lock', 14) }), 'Dry run needs a commander'); return; }
      if (blocked()) return;
      if (wallet.state !== 'unlocked') { openVault(); return; }
      sim.disabled = true; simWord.textContent = 'Running…';
      try {
        const msg = this.build(name, spec, values);
        const key = wallet.key(wallet.activeIndex);
        const a = await account(key.address);
        const gas = await simulate(signTx(key, [msg], { chainId: await chainId(), accountNumber: a.accountNumber, sequence: a.sequence }, { amount: [{ denom: FEE_DENOM, amount: '0' }], gas: DEFAULT_GAS }));
        status.className = 't-tiny fg-status c-player'; status.textContent = `The chain would accept this now · ${gas.toLocaleString()} gas`;
        audio.play('ping');
      } catch (e) {
        status.className = 't-tiny fg-status c-enemy'; status.textContent = 'The chain would refuse: ' + stripCosmosTail(((e as Error).message || '').replace(/^.*?message index: \d+: /, ''));
        audio.play('deny');
      } finally { sim.disabled = false; simWord.textContent = 'Dry run'; }
    });
    const noSigner = 'No commander yet: you can build a message and see it as code, but testing or sending it needs a commander.';
    const simOff = () => wallet.state !== 'locked' && !(wallet.state === 'unlocked' && wallet.active?.playerId);
    const paintButtons = () => {
      const off = simOff();
      sim.classList.toggle('is-off', off);
      sim.setAttribute('aria-disabled', off ? 'true' : 'false');
      sim.title = off ? 'Dry run needs a commander: it asks the chain, and the chain only answers a real account. Enlist (top bar) to try it.' : 'Dry run: ask the chain whether it would accept this, without sending it';
      queue.title = wallet.state === 'empty' ? 'Queue it: sending a move needs a commander, so this opens Enlist' : 'Queue it: sign and send this message';
    };
    // Who signs: redrawn on its own when the vault changes, so typed values stay put.
    const signer = h('span', { class: 'fg-slot' });
    const signerNote = h('div', { class: 'fg-slot' });
    const paintSigner = () => {
      const acct = wallet.active;
      signer.replaceChildren(acct ? h('span', { class: 'chip fg-chip', title: `Signed by ${acct.label} · ${acct.address}` }, h('span', { html: icon('key', 12) }), acct.label, h('span', { class: 'x-only' }, ` · ${acct.address}`))
        : h('span', { class: 'chip fg-chip', title: noSigner }, h('span', { html: icon('lock', 12) }), 'No commander'));
      signerNote.replaceChildren(...(acct ? [] : [h('div', { class: 'fg-signer t-tiny c-hint dc-hint' }, noSigner)]));
    };
    paintSigner();
    paintButtons();
    this.formSync = () => { paintSigner(); paintButtons(); refresh(); };
    this.form.replaceChildren(...kids(
      h('div', { class: 'fg-head' },
        // The move in plain words, its name in the code small beside it (as each box has).
        h('div', { class: 't-display c-player', title: spec.doc || human(name) }, PLAIN[name] || human(name)),
        h('span', { class: 'fg-code-name mono fg-head-code', title: `${name} in the code` }, name.replace(/^Msg/, '')),
        h('div', { class: 'row wrap' },
          CHARGED.has(name) ? h('span', { class: 'chip warn fg-chip', title: 'Spends charge: it waits until you have enough' }, h('span', { html: icon('charge', 12) }), 'Charge') : null,
          h('span', { class: 'chip x-only' }, typeUrlOf(name)), h('span', { class: 'chip neutral x-only' }, `rpc ${spec.rpc}`),
          signer)),
      spec.doc ? h('div', { class: 't-body c-hint fg-doc dc-hint' }, spec.doc) : null,
      signerNote,
      h('div', { class: 'fg-fields' }, ...inputs),
      h('div', { class: 'fg-code', title: 'A move is a command plus named details, just like calling a function. Fill in the boxes and watch it change.' },
        // The code's own tools ride in its head: copy it as a terminal command, or as JSON.
        h('div', { class: 'fg-code-head' },
          h('span', { class: 'fg-code-k' }, h('span', { html: icon('code', 14) }), h('span', { class: 't-label c-hint' }, 'As code')),
          h('span', { class: 'fg-copies' },
            h('button', { class: 'btn ghost mini fg-copy', title: 'Copy as a structsd command', 'aria-label': 'Copy as a structsd command', onclick: () => copyText(cliFor(spec, values), 'structsd command copied') }, h('span', { html: icon('terminal', 14) }), h('span', { class: 'fg-copy-word' }, 'structsd')),
            h('button', { class: 'btn ghost mini fg-copy', title: 'Copy the JSON', 'aria-label': 'Copy the JSON', onclick: () => copyText(out.textContent || '', 'JSON copied') }, h('span', { html: icon('copy', 14) }), h('span', { class: 'fg-copy-word' }, 'JSON')))),
        code,
        h('span', { class: 't-tiny c-hint dc-hint' }, 'A move is a command plus named details, just like calling a function. Fill in the boxes and watch it change.')),
      // The verbs: always all on screen (on a phone they ride along the bottom edge).
      h('div', { class: 'fg-actions row wrap' }, queue, sim, example),
      status, out));
    refresh();
    // The opening example is only an example: the target stays empty (its box says what goes there),
    // so it reads "Next: Targets" and can't be sent as it stands.
    if (this.exampleOnce) { this.exampleOnce = false; for (const f of fields) { if (f.name === 'targetStructId') continue; const v = exampleFor(name, f); const set = setters.get(f.name); if (v && set) set(v); } refresh(); }
  }

  private build(name: string, spec: MsgSpec, values: Record<string, unknown>): Msg {
    const v: Record<string, unknown> = {};
    for (const f of spec.fields) if (values[f.name] !== undefined && values[f.name] !== '') v[f.name] = values[f.name];
    const acct = wallet.active;
    if (acct && spec.fields.some((f) => f.name === 'creator')) v.creator = acct.address;
    return { typeUrl: typeUrlOf(name), value: v };
  }

  /** One input for one proto field, with smart defaults and pickers. */
  private field(msg: string, f: FieldSpec, values: Record<string, unknown>, changed: () => void, setters?: Map<string, (v: string) => void>): HTMLElement {
    const id = `fg-${f.name}`;
    // The box's name in plain words, its name in the code small beside it; the kind is an expert's.
    const label = h('label', { class: 'fg-label', for: id, title: [`${labelFor(msg, f)} (${f.name} in the code)`, f.doc].filter(Boolean).join('\n') },
      h('span', { class: 't-label' }, labelFor(msg, f)), h('span', { class: 'fg-code-name mono' }, f.name), h('span', { class: 't-tiny c-hint x-only' }, kindLabel(f)));
    // The field's own documentation: on hover, while you are in the box, or under the ? button.
    const doc = f.doc ? h('div', { class: 't-tiny c-hint fg-fdoc' }, f.doc) : null;
    const set = (v: unknown) => { values[f.name] = v; changed(); };
    let input: HTMLElement;
    if (f.kind === 'enum') {
      const sel = h('select', { class: 'input', id }, ...(ENUMS[f.enum!] || []).map(([n]) => h('option', { value: n }, n))) as HTMLSelectElement;
      sel.addEventListener('change', () => set(sel.value));
      values[f.name] = sel.value;
      setters?.set(f.name, (v) => { if ([...sel.options].some((o) => o.value === v)) { sel.value = v; sel.dispatchEvent(new Event('change')); } });
      input = sel;
    } else if (f.kind === 'bool') {
      const cb = h('input', { type: 'checkbox', id }) as HTMLInputElement;
      cb.addEventListener('change', () => set(cb.checked));
      input = h('label', { class: 'row t-tiny' }, cb, 'true');
    } else if (f.kind === 'coin' && !f.repeated) {
      const amt = h('input', { class: 'input', id, placeholder: 'amount (base units)', inputmode: 'numeric' }) as HTMLInputElement;
      const den = h('input', { class: 'input', placeholder: 'denom', value: 'ualpha' }) as HTMLInputElement;
      const upd = () => set(amt.value ? { denom: den.value.trim(), amount: amt.value.trim() } : undefined);
      amt.addEventListener('input', upd); den.addEventListener('input', upd);
      setters?.set(f.name, (v) => { amt.value = v; den.value = den.value || 'ualpha'; upd(); });
      input = h('div', { class: 'row' }, amt, den);
    } else if (f.kind === 'msg') {
      const sub: Record<string, unknown> = {};
      input = h('div', { class: 'fg-nested' }, ...(NESTED[f.msg!] || []).map((nf) => this.field(msg, nf, sub, () => { values[f.name] = { ...sub }; changed(); })));
    } else {
      const inp = h('input', { class: 'input', id, spellcheck: false, autocomplete: 'off', placeholder: placeholderFor(f) }) as HTMLInputElement;
      const dflt = defaultFor(msg, f);
      if (dflt) { inp.value = dflt; values[f.name] = f.repeated ? dflt.split(/[\s,]+/).filter(Boolean) : dflt; }
      const opts = optionsFor(f);
      if (opts.length) {
        const dl = h('datalist', { id: id + '-dl' }, ...opts.map(([v, l]) => h('option', { value: v }, l)));
        inp.setAttribute('list', id + '-dl');
        input = h('div', null, inp, dl);
      } else input = inp;
      inp.addEventListener('input', () => {
        const v = inp.value.trim();
        if (f.repeated) set(v ? v.split(/[\s,]+/).filter(Boolean) : undefined);
        else set(v || undefined);
      });
      setters?.set(f.name, (v) => { inp.value = v; inp.dispatchEvent(new Event('input')); });
    }
    return h('div', { class: 'fg-field' + (isRequired(f) ? ' req' : '') }, label, input, doc);
  }
}

function kindLabel(f: FieldSpec) {
  const k = f.kind === 'enum' ? f.enum : f.kind === 'msg' ? f.msg : f.kind === 'dec' ? 'decimal' : f.kind;
  return f.repeated ? `${k}[]` : String(k);
}

function placeholderFor(f: FieldSpec): string {
  if (f.kind === 'coin' && f.repeated) return '100ualpha, 5uguild.0-1';
  if (f.name === 'targetStructId') return 'like 5-1388 (one or more)';
  if (f.repeated) return 'comma or space separated';
  if (f.kind === 'dec') return '0.05';
  if (/address/i.test(f.name)) return 'structs1…';
  if (/playerId$/.test(f.name)) return 'like 1-404';
  if (/planetId$/.test(f.name) || f.name === 'destinationLocationId') return 'like 2-7';
  if (f.name === 'weaponSystem') return 'primaryWeapon';
  if (/structId$/i.test(f.name) || /StructId$/.test(f.name)) return 'like 5-1204';
  if (/fleetId$/.test(f.name)) return 'like 9-1';
  if (/guildId$/.test(f.name)) return 'like 0-1';
  if (/substationId$/i.test(f.name)) return '4-…';
  if (/reactorId$/.test(f.name)) return '3-…';
  if (/allocationId$/.test(f.name)) return '6-…';
  if (/providerId$/.test(f.name)) return '10-…';
  if (/agreementId$/.test(f.name)) return '11-…';
  if (f.kind.startsWith('uint') || f.kind.startsWith('int')) return '0';
  return '';
}

/** The commander's own ids, offered first. */
function defaultFor(msg: string, f: FieldSpec): string {
  const p = wallet.active?.playerId ? empire.players.get(wallet.active.playerId) : undefined;
  if (!p) return '';
  if (f.name === 'playerId' && /^Msg(Planet|Player|StructBuild|Substation)/.test(msg)) return p.playerId;
  if (f.name === 'fleetId') return p.fleetId;
  if (f.name === 'planetId') return p.planetId;
  if (f.name === 'guildId' && /^MsgGuild/.test(msg)) return p.guildId;
  if (f.name === 'from_address' || f.name === 'delegator_address') return p.address;
  return '';
}

function optionsFor(f: FieldSpec): [string, string][] {
  const out: [string, string][] = [];
  if (/[sS]tructId$/.test(f.name) || f.name === 'structId') {
    for (const [p, s] of empire.allStructs()) if (p.account >= 0) out.push([s.id, `${s.type?.type || 'struct'} · ${p.name} · ${s.ambit} ${s.slot + 1}`]);
  }
  if (/playerId$/.test(f.name)) for (const a of wallet.accounts) if (a.playerId) out.push([a.playerId, a.label]);
  if (/[aA]ddress$/.test(f.name)) for (const a of wallet.accounts) out.push([a.address, a.label]);
  if (f.name === 'weaponSystem') out.push(['primaryWeapon', 'primary weapon'], ['secondaryWeapon', 'secondary weapon']);
  return out.slice(0, 200);
}

function chargeFor(msg: string, values: Record<string, unknown>, p?: { structs: Map<string, { type?: { activateCharge: number; buildCharge: number; defendChangeCharge: number; moveCharge: number; stealthActivateCharge: number; primaryWeaponCharge: number; secondaryWeaponCharge: number } }> }): number | undefined {
  const sid = String(values.structId || values.operatingStructId || values.defenderStructId || '');
  const t = p?.structs.get(sid)?.type;
  if (msg === 'MsgStructBuildInitiate') return typeOf(Number(values.structTypeId))?.buildCharge;
  if (!t) return undefined;
  switch (msg) {
    case 'MsgStructActivate': return t.activateCharge;
    case 'MsgStructAttack': return values.weaponSystem === 'secondaryWeapon' ? t.secondaryWeaponCharge : t.primaryWeaponCharge;
    case 'MsgStructDefenseSet': case 'MsgStructDefenseClear': return t.defendChangeCharge;
    case 'MsgStructMove': return t.moveCharge;
    case 'MsgStructTrash': return (t as { buildCharge: number }).buildCharge;
    case 'MsgStructStealthActivate': case 'MsgStructStealthDeactivate': return t.stealthActivateCharge;
    default: return 0;
  }
}

/** Selectors the v0.22 CLI takes as flags, not positional arguments (vault-send's owners stay positional). */
const CLI_FLAGS: Record<string, string> = { ownerId: '--owner-id', delegator_address: '--delegator-address', expectedGuildId: '--expected-guild-id',
  fromOwnerId: '--from-owner-id', priorityDenoms: '--priority-denoms', rateCapacity: '--rate-capacity', batchSize: '--batch-size',
  timeoutHeight: '--packet-timeout-height', timeoutRevision: '--packet-timeout-revision', timeoutTimestamp: '--packet-timeout-timestamp', packetMemo: '--packet-memo' };
const AMBIT_WORDS = ['none', 'water', 'land', 'air', 'space'];

/** structsd tx structs <kebab-rpc> <positional args…> [--flags] — for players who live in a terminal. */
function cliFor(spec: MsgSpec, values: Record<string, unknown>): string {
  const kebab = spec.rpc.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  const text = (v: unknown) => {
    if (Array.isArray(v)) return v.map((x) => (typeof x === 'object' ? `${(x as { amount: string }).amount}${(x as { denom: string }).denom}` : String(x))).join(',');
    if (typeof v === 'object' && v) return `${(v as { amount: string }).amount}${(v as { denom: string }).denom}`;
    return String(v);
  };
  // Two commands for one message: a ship for your fleet, or stock for a depot you run.
  if (spec.rpc === 'FleetDepotBuy') {
    const v = (k: string) => (values[k] == null || values[k] === '' ? `<${k}>` : text(values[k]));
    const head = `${v('depotId')} ${v('typeId')} ${v('denom')} ${v('maximumTotal')}`;
    const tail = values.deliveryMode === 'depot' ? `fleet-depot-import ${head} ${v('recipientDepotId')} ${v('quantity')}` : `fleet-depot-buy ${head} ${AMBIT_WORDS[Number(values.operatingAmbit)] ?? v('operatingAmbit')} ${v('slot')}`;
    return `structsd tx structs ${tail} --from <key> --gas auto --fees 0ualpha -y`;
  }
  const flag = (f: FieldSpec) => !(f.name === 'ownerId' && /^Vault/.test(spec.rpc)) && CLI_FLAGS[f.name];
  const fields = spec.fields.filter((f) => f.name !== 'creator' && !f.deprecated);
  const args = fields.filter((f) => !flag(f)).map((f) => (values[f.name] == null || values[f.name] === '' ? `<${f.name}>` : text(values[f.name])));
  const flags = fields.filter((f) => flag(f) && values[f.name] != null && values[f.name] !== '').map((f) => `${flag(f)} ${text(values[f.name])}`);
  return `structsd tx structs ${kebab} ${[...args, ...flags].join(' ')} --from <key> --gas auto --fees 0ualpha -y`;
}

/** A message written as a call: structAttack({ operatingStructId: "5-12", … }); blanks show as ?. */
export function callFor(name: string, fields: string[], values: Record<string, unknown>): string {
  const fn = name.replace(/^Msg/, '').replace(/^./, (c) => c.toLowerCase());
  const args = fields.map((f) => {
    const v = values[f];
    const shown = v === undefined || v === '' ? '?' : typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v);
    return `${f}: ${shown}`;
  });
  return `${fn}(${args.length ? '{ ' + args.join(', ') + ' }' : ''})`;
}
