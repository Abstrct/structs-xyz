/* Transfers: what every commander in this wallet holds (its vault, and anything left on its keys),
 * a sender for any coin to anyone, and the alpha unit ladder. Since v0.22 a player's coins live in
 * its vault: a send to a player or guild goes vault to vault (MsgVaultSend); a send to a literal
 * address goes from the vault to exactly that address (MsgPlayerSend). Amounts typed in alpha
 * become ualpha through exact decimal parsing, never a float. */
import { h, copyText } from '../../core/dom';
import { store } from '../../chain/store';
import { wallet } from '../../wallet/wallet';
import { isAddress } from '../../wallet/keys';
import { alphaLadder, formatDecimal, guildOfDenom, parseAlpha, parseDecimal, redeemQuote } from '../../game/economy';
import { isOwnerId, transferMsg } from '../../chain/vault';
import { eco, type Coin, type Mine } from './data';
import { act, alphaNum, alphaText, amount, btn, chip, empty, enlistCta, field, fromVault, kids, M, powerText, preview, section, select, spendable, tile, tokenText, type EcoCtx } from './kit';

/** Base units for a typed amount of `denom`: alpha accepts the whole ladder (mg, g, kg). */
function parseAmount(v: string, denom: string): bigint | null {
  if (denom === 'ualpha') return parseAlpha(v);
  if (guildOfDenom(denom)) return parseDecimal(v, 6);
  return /^\s*\d+\s*$/.test(v) ? BigInt(v.trim()) : null;
}
function showAmount(v: bigint, denom: string, maxFrac = 6): string {
  if (denom === 'ualpha') return alphaText(v, maxFrac);
  if (guildOfDenom(denom)) return tokenText(v, eco.denomLabel(denom), maxFrac);
  return `${v.toLocaleString()} ${denom}`;
}
/** Alpha a holding is worth (guild tokens at their bank's redemption value). */
function alphaWorth(c: Coin): bigint | null {
  const a = BigInt(c.amount || '0');
  if (c.denom === 'ualpha') return a;
  const gid = guildOfDenom(c.denom);
  const b = gid ? eco.bank(gid) : null;
  const q = b ? redeemQuote(a, b) : null;
  return q?.ok ? q.alpha : null;
}

/** Every coin a commander can move: its vault plus its keys' retained coins. */
function holdings(m: Mine): Coin[] {
  const t = new Map<string, bigint>();
  for (const c of [...m.vault, ...(m.funds?.retained.flatMap((r) => r.coins) ?? [])]) t.set(c.denom, (t.get(c.denom) || 0n) + BigInt(c.amount || '0'));
  return [...t].filter(([, a]) => a > 0n).map(([denom, a]) => ({ denom, amount: a.toString() }));
}
const coinsEl = (coins: Coin[]) => h('div', { class: 'eco-coins' }, ...coins.map((c) => h('div', { class: 'eco-coin', title: c.denom }, c.denom === 'ualpha' ? amount('alpha', alphaNum(BigInt(c.amount), 3), alphaText(BigInt(c.amount), 6), 'c-player') : h('span', { class: 'c-player' }, showAmount(BigInt(c.amount), c.denom, 3)), c.denom !== 'ualpha' ? h('span', { class: 't-tiny c-hint x-only' }, c.denom) : null)));

export function mountTransfers(ctx: EcoCtx) {
  const players = eco.minePlayers();
  const accts = wallet.accounts;
  const totals = new Map<string, bigint>();
  for (const m of players) for (const c of holdings(m)) totals.set(c.denom, (totals.get(c.denom) || 0n) + BigInt(c.amount));
  // Keys without a player hold their own coins (nothing spends them for a player).
  const loose = accts.filter((a) => !a.playerId);
  for (const a of loose) for (const c of eco.wallets.get(a.address) || []) totals.set(c.denom, (totals.get(c.denom) || 0n) + BigInt(c.amount || '0'));
  const worth = [...totals].reduce((s, [denom, amount]) => s + (alphaWorth({ denom, amount: amount.toString() }) ?? 0n), 0n);
  ctx.host.replaceChildren(...kids(
    accts.length ? h('div', { class: 'eco-tiles' },
      tile('Alpha', alphaNum(totals.get('ualpha') || 0n, 1), `alpha in ${players.length} vault${players.length === 1 ? '' : 's'} and on your keys`, 'player', 'alpha'),
      tile('Worth', alphaNum(worth, 1), 'everything, in alpha: guild tokens at redemption value', '', 'star'),
      tile('Coins', String(totals.size), `kinds of coin held: ${[...totals.keys()].map((d) => eco.denomLabel(d)).join(' · ') || '—'}`, '', 'bank')) : enlistCta('Sending alpha'),
    h('div', { class: 'eco-cols' },
      h('div', { class: 'eco-col' },
        players.length ? section('Vaults', 'Each commander’s vault: the account the chain spends from. Coins left on a key can be collected into it.', [h('div', { class: 'col', style: 'gap:6px' }, ...players.map((m) => vaultCard(ctx, m)))], { icon: 'base' }) : null,
        loose.length ? section('Keys', 'Keys in this wallet with no player yet: their coins stay on the key.', [h('div', { class: 'col', style: 'gap:6px' }, ...loose.map((a) => {
          const coins = eco.wallets.get(a.address);
          return h('div', { class: 'eco-item' },
            h('div', { class: 'spread' }, h('div', { class: 'row wrap', style: 'gap:6px; min-width:0' }, h('span', { class: 't-label-lg' }, a.label), chip('no player', 'warn')),
              Object.assign(btn('Copy', () => copyText(a.address, 'Address copied'), 'ghost mini'), { title: 'Copy address' })),
            h('div', { class: 't-ticker c-hint eco-ell' }, a.address),
            coins == null ? h('div', { class: 't-tiny c-hint', title: 'Reading balances…' }, 'Reading…') : coins.length ? coinsEl(coins) : h('div', { class: 't-tiny c-hint' }, 'Empty'));
        }))], { icon: 'key' }) : null,
        ladder(ctx)),
      h('div', { class: 'eco-col' }, accts.length ? sendCard(ctx) : null)),
  ));
}

function vaultCard(ctx: EcoCtx, m: Mine) {
  const f = m.funds;
  const acct = wallet.accounts.find((a) => a.index === m.account);
  return h('div', { class: 'eco-item' + (m.account === wallet.activeIndex ? ' home' : '') },
    h('div', { class: 'spread' },
      h('div', { class: 'row wrap', style: 'gap:6px; min-width:0' }, h('span', { class: 't-label-lg' }, acct?.label || m.label), chip(m.playerId, 'player'),
        f && !f.vault.provisioned ? h('span', { title: 'Not opened on chain yet: the first transfer into it opens it' }, chip('new', 'neutral')) : null),
      f ? Object.assign(btn('Copy', () => copyText(f.vault.address, 'Vault address copied'), 'ghost mini'), { title: 'Copy the vault address' }) : null),
    f ? h('div', { class: 't-ticker c-hint eco-ell x-only', title: 'The vault’s address: a chain account, not a key anyone signs with' }, f.vault.address) : null,
    !f ? h('div', { class: 't-tiny c-warn', title: 'The vault couldn’t be read. Its coins are unknown, not zero.' }, 'Vault unreadable')
      : m.vault.length ? coinsEl(m.vault) : h('div', { class: 't-tiny c-hint' }, 'Empty'),
    ...(f?.retained ?? []).map((r) => h('div', { class: 'eco-item-sub' },
      h('div', { class: 'spread' },
        h('span', { class: 't-tiny c-hint eco-ell', title: `Coins still on ${r.address}, a signing key of ${m.playerId}. The chain spends from the vault, so collect them (a spend also collects what it needs).` }, `On key ${r.address.slice(0, 12)}…${r.address.slice(-4)}`),
        btn('Collect', () => void act(ctx, {
          title: 'Collect into the vault', label: `Collect ${r.address.slice(0, 10)}… → vault`, as: { account: m.account, playerId: m.playerId },
          text: `Move everything spendable on ${r.address} (${r.coins.map((c) => showAmount(BigInt(c.amount), c.denom)).join(', ')}) into ${m.playerId}'s vault ${f!.vault.address}. Needs Token Transfer on ${m.playerId}.`,
          msgs: [M('MsgPlayerSend', { from_address: r.address, to_address: f!.vault.address, amount: r.coins.map((c) => ({ denom: c.denom, amount: c.amount })) })],
        }), 'ghost mini')),
      coinsEl(r.coins))),
    f && !f.retainedComplete ? h('div', { class: 't-tiny c-warn', title: 'A key of this player couldn’t be read: its coins are unknown, not zero.' }, 'A key couldn’t be read') : null);
}

function sendCard(ctx: EcoCtx) {
  const signers = eco.minePlayers();
  if (!signers.length) return section('Send', null, [empty('Needs a commander', 'Sending needs a player on chain: the chain moves a player’s funds from its vault.')], { icon: 'send' });
  const from = select(ctx, 'tx:from', signers.map((m) => [m.playerId, `${m.label} · ${m.playerId}`]), { label: 'From', value: ctx.me?.playerId ?? signers[0].playerId });
  const src = () => signers.find((m) => m.playerId === from.sel.value) ?? signers[0];
  const coinsOf = () => holdings(src());
  const denoms = (): [string, string][] => { const c = coinsOf(); return (c.length ? c : [{ denom: 'ualpha', amount: '0' }]).map((x) => [x.denom, eco.denomLabel(x.denom)]); };
  const denom = select(ctx, 'tx:denom', denoms(), { label: 'Coin', value: 'ualpha', hint: 'What to send' });
  // Your own commanders by player id (vault to vault), or anyone else.
  const toOpts: [string, string][] = [...signers.map((m): [string, string] => [m.playerId, `${m.label} · ${m.playerId}`]), ['other', 'Someone else…']];
  const to = select(ctx, 'tx:to', toOpts, { label: 'To', value: 'other' });
  const other = field(ctx, 'tx:other', { placeholder: 'player 1-…, guild 0-… or structs1… address', mode: 'text', label: 'Who', hint: 'A player id (1-…) or guild id (0-…) sends to that vault; a structs1… address receives at exactly that address' });
  const amount = field(ctx, 'tx:amt', { placeholder: '0', label: 'Amount', unit: 'alpha' });
  const unit = amount.el.querySelector('.eco-unit') as HTMLElement | null;
  const maxB = btn('Max', () => { const bal = spendable(src(), denom.sel.value).total; amount.input.value = denom.sel.value === 'ualpha' || guildOfDenom(denom.sel.value) ? formatDecimal(bal, 6) : bal.toString(); ctx.drafts.set('tx:amt', amount.input.value); amount.input.dispatchEvent(new Event('input')); }, 'ghost mini');
  from.sel.addEventListener('change', () => { denom.sel.replaceChildren(...denoms().map(([v, t]) => h('option', { value: v }, t))); });

  /** The recipient: a vault (player or guild id) or a literal address, with a name for it. */
  const target = (): { to: string | null; label: string } => {
    const v = to.sel.value !== 'other' ? to.sel.value : other.input.value.trim();
    if (isAddress(v)) { const pid = store.byAddress.get(v); return { to: v, label: pid ? `the address ${v.slice(0, 12)}… (a key of ${store.playerName(pid)}; it lands on that key, not the vault)` : `the address ${v.slice(0, 12)}…` }; }
    if (/^1-\d+$/.test(v)) return { to: v, label: `${store.playerName(v) || v}’s vault (${v})` };
    if (/^0-\d+$/.test(v)) return { to: v, label: `${store.guildName(v) || v}’s guild vault (${v})` };
    return { to: null, label: 'Recipient: a player id, a guild id or a structs1… address' };
  };

  const go = btn('Send', () => {
    const t = target(), d = denom.sel.value, a = parseAmount(amount.input.value, d), m = src();
    if (!t.to || !a || !m.funds) return;
    const pay = fromVault(m, a, [transferMsg(m.funds, t.to, a, d)], d);
    void act(ctx, {
      title: 'Send', label: `Send ${showAmount(a, d, 3)} to ${t.to}`, as: { account: m.account, playerId: m.playerId },
      text: `${m.label} (${m.playerId}) sends ${showAmount(a, d)} (exactly ${a.toString()} ${d}) to ${t.label}. Transfers are final.${pay.note}`,
      msgs: pay.msgs,
    });
  }, 'solid');
  const pv = preview([from.sel, denom.sel, to.sel, other.input, amount.input], () => {
    const d = denom.sel.value;
    other.el.classList.toggle('eco-hide', to.sel.value !== 'other');
    if (unit) unit.textContent = d === 'ualpha' ? 'alpha' : eco.denomLabel(d);
    const t = target(), m = src();
    const a = parseAmount(amount.input.value, d);
    const s = spendable(m, d);
    if (!m.funds) return { lines: ['The vault couldn’t be read: try again in a moment'], ok: false, tone: 'warn' };
    const lines: string[] = [`${m.label}’s vault holds ${showAmount(s.vault, d, 3)}${s.retained ? `, its keys ${showAmount(s.retained, d, 3)}` : ''}`];
    if (!t.to) return { lines: [...lines, t.label], ok: false, tone: 'warn' };
    lines.push(`→ ${t.label}`);
    if (t.to === m.playerId || t.to === m.funds.vault.address) return { lines: [...lines, 'That is the same vault'], ok: false, tone: 'warn' };
    if (a == null || a <= 0n) return { lines: [...lines, d === 'ualpha' ? 'Amount in alpha (or 250 mg, 1.5 kg, 1000 ualpha)' : 'Amount'], ok: false };
    if (a > s.total) return { lines: [...lines, 'More than the vault and its keys hold'], ok: false, tone: 'enemy' };
    const fromKeys = a > s.vault ? a - s.vault : 0n;
    return { lines: [...lines, `= ${a.toLocaleString()} ${d}${fromKeys ? ` (${showAmount(fromKeys, d, 3)} collected from your keys first)` : ''}${isOwnerId(t.to) ? '' : ' · from the vault to that exact address'}`], ok: true };
  }, go);
  return section('Send', 'From a commander’s vault to any player or guild vault, or to an address. Free: this chain charges no fee. Transfers are final.', [
    h('div', { class: 'eco-form' }, h('div', { class: 'eco-form-grid' }, from.el, to.el, other.el, denom.el, h('div', { class: 'row', style: 'align-items:flex-end' }, amount.el, maxB)), pv, h('div', { class: 'row' }, go)),
  ], { tone: 'player', icon: 'send' });
}

function ladder(ctx: EcoCtx) {
  const f = field(ctx, 'ladder', { placeholder: '1.5 kg', mode: 'text', label: 'Convert', value: '1', hint: 'Type an amount of alpha: 2.5, 750 mg, 3 kg or 1000000 ualpha' });
  const out = h('div', { class: 'eco-ladder' });
  const draw = () => {
    const v = parseAlpha(f.input.value);
    out.replaceChildren(...(v == null ? [h('div', { class: 't-tiny c-hint', title: 'Try 2.5, 750 mg, 3 kg or 1000000 ualpha' }, 'Try 2.5 or 750 mg')]
      : [...alphaLadder(v).map((r) => h('div', { class: 'eco-rung' }, h('span', { class: 'eco-num c-player' }, r.value), h('span', { class: 't-label c-hint' }, r.label))),
        h('div', { class: 'eco-rung', title: 'The power it makes if infused (before commission)' }, amount('power', powerText(v), null, 'eco-num c-warn'), h('span', { class: 't-label c-hint' }, 'infused'))]));
  };
  f.input.addEventListener('input', draw);
  draw();
  return section('Units', 'How alpha is measured: 1 alpha = 1 gram of Alpha Matter = 1,000 mg = 1,000,000 ualpha (micro-alpha). Put in a reactor, each gram makes 1 kilowatt of power. Type a number to convert it.', [f.el, out], { icon: 'alpha' });
}
