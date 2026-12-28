import '../styles/homeBriefing.css';
import { h, toast } from '../core/dom';
import { audio } from '../core/audio';
import { goTo } from '../core/nav';
import { live } from '../chain/live';
import { empire, type PlayerState } from '../game/empire';
import type { Track } from '../game/landfall';
import type { Arrival } from '../game/homeworld';
import { colonyLeads, shiftOrder, type Lead } from '../game/shift';
import { keepFocus } from '../ui/keepFocus';
import { txq } from '../wallet/queue';
import { wallet } from '../wallet/wallet';
import { icon } from '../ui/icons';
import { shortRole } from '../ui/war/kit';
import { catchUp, canCatchUp, signals, watchKey, watchSignals, type Signal } from '../ui/war/signals';

const glyph = (key: string, size = 20) => h('i', { html: icon(key, size), 'aria-hidden': 'true' });
const stamp = (at: number) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const seenKey = (scope: string) => 'xyz.briefing.v1:' + scope;
const memory = new Map<string, string[]>();

// Acknowledgements belong to the active profile. They have no effect on
// campaign history, other players' briefings or room read receipts.
function seen(scope: string) {
  try {
    const ids = JSON.parse(localStorage.getItem(seenKey(scope)) || '[]');
    if (Array.isArray(ids) && ids.length <= 96 && ids.every(v => typeof v === 'string' && v.length <= 200))
      return new Set<string>([...ids, ...(memory.get(scope) || [])]);
  } catch { /* Reads may be blocked. */ }
  return new Set(memory.get(scope));
}

function remember(scope: string, shown: Signal[]) {
  if (!shown.length) return;
  const ids = [...new Set([...shown.map(s => s.id), ...seen(scope)])].slice(0, 96);
  try { localStorage.setItem(seenKey(scope), JSON.stringify(ids)); memory.delete(scope); }
  catch { memory.set(scope, ids); }
}

type Highlight = { kind: string; glyph: string; source: string; title: string; detail: string; action: string; run: () => void; urgent?: boolean; focus?: Lead['focus'] };

const training: Highlight = {
  kind: 'training', source: 'Local exercise', title: 'Black Sunrise', glyph: 'space',
  detail: 'Take four stations through one operation.', action: 'Play', run: () => goTo('/sunrise'),
};
const campaign: Highlight = {
  kind: 'call', source: 'War Table', title: 'Call your crew', glyph: 'flag',
  detail: 'Ask the next shift for help or answer a call.', action: 'War Table', run: () => goTo('/war#calls'),
};

const symbols = { orbit:'eye', mine:'mine', refine:'alpha', raid:'ship', power:'power', depot:'trade' };
const time = (at:number) => new Date(at).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});

function crewStory(s: Signal): Highlight {
  return {
    kind:s.kind, glyph:s.glyph, title:s.title, detail:s.detail,
    source:(s.discovery ? 'Guild · ' : '') + s.campaign + ' · ' + stamp(s.at),
    action:s.kind === 'impact' ? 'See impact' : s.kind === 'incoming' ? (s.discovery ? 'Preview call' : 'Review copy') : 'Answer call',
    run:() => goTo(s.path + (s.kind === 'impact' ? '#impact' : '')),
  };
}

/** No automatic modal, order, follow, acknowledgement or post on arrival.
 * The strip is a short version of the same ranked stories on the shift sheet. */
export class HomeBriefing {
  private scope = '';
  private player?: PlayerState;
  private arrival?: Arrival;
  private list: Signal[] = [];
  private page?: HTMLElement;
  private shown: Signal[] = [];
  private hidden = '';
  private stop: () => void;

  constructor(private root: HTMLElement, private select: (t: Track) => void) {
    this.stop = watchSignals(this.refresh);
  }

  bind(p: PlayerState | undefined, arrival?: Arrival) {
    if (this.player?.planetId !== p?.planetId || this.scope !== watchKey()) {
      this.close(false);
      this.hidden = '';
    }
    this.player = p;
    this.arrival = arrival;
    if (this.scope === watchKey()) return this.badge();
    this.scope = watchKey();
    this.refresh();
  }

  private valid() {
    return this.root.isConnected && this.scope === watchKey() &&
      this.player?.playerId === (wallet.active?.playerId || undefined);
  }

  private refresh = () => {
    if (!this.valid()) return this.close(false);
    this.list = signals();
    if (this.page && this.shown.some(s => !this.list.some(v => v.id === s.id && v.path === s.path && v.sender === s.sender))) this.close(false);
    this.badge();
  };

  private ordered() {
    const read = seen(this.scope);
    return [...this.list].sort((a,b) => Number(read.has(a.id))-Number(read.has(b.id)));
  }

  private badge() {
    const b = this.root.querySelector<HTMLButtonElement>('[data-k=hw-brief]');
    if (!b || !this.valid()) return;
    const read = seen(this.scope);
    const next = this.list.find(s => !read.has(s.id));
    const current = next || this.list[0];
    const unread = !!next;
    b.disabled = false;
    b.classList.toggle('unread', unread);
    b.setAttribute('aria-label', unread ? 'Your shift · new transmissions' : 'Your shift');
    const host = this.root.querySelector<HTMLElement>('.hw-shift');
    if (!host || !this.player) return;
    const arrival = this.arrival;
    const id = [this.scope,arrival?.height,current?.id].join('/');
    if ((!current && !arrival) || this.hidden === id) { host.replaceChildren(); return; }
    const lines = arrival?.lines ?? [];
    const changes = lines.length + (lines.length===1 ? ' change' : ' changes');
    const home = h('button',{class:'hw-shift-home','data-k':'hw-shift-home','aria-haspopup':'dialog',
      onclick:() => this.open() },
      glyph('news'), h('span',null, h('b',null,'Your shift'),
        h('small',null,arrival ? (current ? changes + ' ›' : 'Since ' + time(arrival.from)) : 'Open briefing')),
      lines.length ? h('span',{class:'hw-deltas'}, lines.slice(0,4).map(line => h('span',null,line))) : null,
      lines.length ? h('span',{class:'hw-delta-count'}, changes, h('i',{'aria-hidden':'true'},'›')) :
        current ? h('span',{class:'hw-deltas'},h('span',null,current.title)) : null);
    const crew = current && h('button',{class:'hw-shift-crew','data-k':'hw-shift-crew','aria-haspopup':'dialog',
      onclick:() => this.open(true) }, glyph(current.glyph),
      h('span',null, h('b',null,current.request ? shortRole[current.request] + ' needed' :
        current.kind === 'impact' ? 'Your impact' : 'Crew update'),
        h('small',null,current.request ? current.author + ' · ' + current.campaign : current.title)),
      h('i', { 'aria-hidden':'true' }, '›'));
    const dismiss = h('button',{'data-k':'hw-dismiss', title:'Hide shift summary', 'aria-label':'Hide shift summary',
      onclick:() => { this.hidden=id; host.replaceChildren(); b.focus({preventScroll:true}); }}, '×');
    keepFocus(host, () => host.replaceChildren(home,...(crew?[crew]:[]),dismiss), () => b);
  }

  private home(p: PlayerState, lead: Lead): Highlight {
    const {focus} = lead;
    return { ...lead, glyph:symbols[focus], kind:'home', source:'Home · #' + p.readHeight + ' · ' + time(p.readAt),
      run:() => {
        if (lead.drill) goTo(lead.drill);
        else if (focus === 'orbit') goTo('/planet/' + p.planetId);
        else if (focus === 'power') goTo('/economy/power');
        else this.select(focus);
      } };
  }

  open(crewFirst = false) {
    if (!this.valid() || this.page) return;
    this.refresh();
    const p = this.player, planet = p?.planetId;
    const active = () => this.page === back && this.valid() && planet === empire.commander?.planetId;
    const back: HTMLElement = h('div',{ class:'hw-transmission modal-back', 'data-pad-scroll':'',
      onkeydown:(e: KeyboardEvent) => {
        if (e.defaultPrevented || [...document.querySelectorAll('.modal-back')].at(-1) !== back) return;
        if (e.key === 'Escape') { e.preventDefault(); this.close(); }
        if (e.key !== 'Tab') return;
        const all = [...back.querySelectorAll<HTMLButtonElement>('button:enabled:not([hidden])')];
        e.preventDefault();
        all[(all.indexOf(document.activeElement as HTMLButtonElement) + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
      }, onclick:(e: MouseEvent) => { if (e.target === back) this.close(); } });
    const greeting = p?.name ? 'Welcome back, ' + p.name : 'Answer the call';
    const arrival = this.arrival;
    const history = arrival && h('section',{class:'hw-history','aria-label':'Since your last visit'},
      h('small',null,'Since ' + stamp(arrival.from) + ' · #' + arrival.fromHeight + ' → #' + arrival.height),
      h('div',null,arrival.lines.map(line => h('span',null,line))));
    const stories = h('div',{class:'hw-stories'});
    const status = h('span',{role:'status'});
    const more = h('button',{class:'btn', 'data-k':'hw-earlier', onclick:async () => {
      if (!active()) return;
      more.disabled = true;
      status.textContent = 'Checking earlier guild messages…';
      try {
        const found = await catchUp(active);
        if (!active()) return;
        this.refresh();
        if (!active()) return;
        populate();
        status.textContent = found ? 'Earlier reports loaded. Check conditions before acting.' : 'No new calls found in the messages checked.';
        stories.querySelector('button')?.focus({preventScroll:true});
      } catch {
        if (active()) status.textContent = 'Could not check earlier messages. Reopen to retry.';
      } finally { more.disabled = false; }
    }}, 'Check earlier calls');
    const exit = h('button',{class:'btn', 'data-k':'hw-close',onclick:() => this.close()},glyph('back'),'Homeworld');
    const sheet = h('section',{class:'hw-sheet',role:'dialog','aria-modal':'true','aria-label':'Your shift'},
      h('header',null,h('small',null,glyph('news'),'Your shift'),h('h2',{title:greeting},greeting)),
      stories,h('footer',null,status,more,exit));
    const populate = () => {
      const p = this.player;
      const local = p ? colonyLeads(p,arrival,txq.jobs,live.now()) : [];
      const { crew, homeFirst } = shiftOrder(local,this.list.length);
      this.shown = this.ordered().slice(0,crew);
      const tips = this.shown.map(crewStory);
      if (p && local.length) {
        tips.splice(homeFirst ? 0 : 1,0,this.home(p,local[0]));
        if (local[1] && tips.length < 3) tips.push(this.home(p,local[1]));
      }
      if (!this.shown.length) tips.push(...(p ? [campaign,training] : [training,campaign]));
      more.hidden = !canCatchUp();
      status.textContent = this.shown.length ? 'Crew reports are unverified. Check conditions before acting.' :
        local.length ? 'Choose a station to review your next move.' : 'Training and planning issue no orders.';
      const cards = tips.slice(0,3).map(item => h('button',{class:'hw-story', 'data-kind':item.kind,
        'data-k': item.focus && 'hw-lead-' + item.focus,
        'data-alert':item.urgent, onclick:() => {
          if (!active()) return this.close(false);
          this.refresh();
          if (!this.page) return toast('Transmission changed. Reopen your shift.', 'warn');
          if (item.kind==='home' && p && this.player && !colonyLeads(this.player,arrival,txq.jobs,live.now())
              .some(v => v.focus === item.focus && v.title === item.title && v.detail === item.detail)) {
            populate(); status.textContent = 'The colony changed. Review the latest reading.';
            stories.querySelector('button')?.focus();
            return;
          }
          this.close();
          item.run();
        } }, glyph(item.glyph,24),
        h('span',null,h('small',null,item.source),h('strong',null,item.title),h('span',null,item.detail)),
        h('b',null,item.action,h('i',{'aria-hidden':'true'},'›'))));
      stories.replaceChildren(...(history?[history]:[]),...cards);
    };
    populate();
    back.append(sheet);
    this.page = back;
    this.root.inert = true;
    document.body.append(back);
    (crewFirst ? stories.querySelector<HTMLButtonElement>('button:not([data-kind=home])') : null)?.focus({ preventScroll:true });
    if (!back.contains(document.activeElement)) stories.querySelector('button')?.focus({ preventScroll:true });
    audio.play('ping');
  }

  private close(acknowledge = true) {
    if (!this.page) return;
    this.page.remove();
    this.page = undefined;
    this.root.inert = false;
    if (this.valid()) {
      if (acknowledge) remember(this.scope,this.shown);
      this.badge();
      this.root.querySelector<HTMLButtonElement>('[data-k=hw-brief]')?.focus({ preventScroll:true });
      if (acknowledge) audio.play('select');
    }
    this.shown = [];
  }

  dispose() { this.stop(); this.close(false); }
}
