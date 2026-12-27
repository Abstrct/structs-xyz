/** Playback controls for the local simulator only. A seek replays the
 * recorded prefix from the opening formation, including failed orders. */
import { h } from '../../core/dom';
import { goTo } from '../../core/nav';
import { icon } from '../../ui/icons';
import { turnPath } from '../../game/turnLinks';
import { Chain } from '../../sim/chain';
import { chainSetup, YOU, type ReplayCode } from '../../sim/fleets';
import { turnFromReplay, type Turn } from '../../sim/turning';
import type { BattleView } from './view';

export type Playback = {
  code: ReplayCode; chain: Chain; i: number; acc: number; speed: number; end: number; done: boolean; ready: boolean;
  timeline?: ReturnType<typeof timeline>;
};

export function turnButton(turn: Turn, launch: () => void) {
  return h('button', { class: 'btn bs-turn', type: 'button', title: turn.goal + ' Change one order in a local copy.',
    onclick: launch }, h('i', { html: icon('battle', 18) }), 'Turning Point',
    h('span', null, 'Turn ' + (turn.height - turn.replay.start)));
}

export function timeline(r: Playback, v: BattleView, active: () => boolean, onSeek: (chain: Chain) => void) {
  const { code } = r;
  const moment = turnFromReplay(code);
  const duration = r.end - code.start;
  const canSeek = duration <= 126 && code.txs.length <= 240;
  const play = h('button', { class: 'btn bs-pause', type: 'button', onclick: toggle });
  const track = h('input', { type: 'range', min: '0', max: String(duration), value: '0', step: '1',
    'aria-label': 'Replay turn', onchange: () => void seek(Number(track.value)), oninput: () => {
      v.paused = true;
      update(false);
    } });
  const readout = h('span', { class: 'bs-tick' });
  const jump = h('div', { class: 'bs-jump' });
  const mark = moment && h('i', { class: 'bs-mark', style: { left: ((moment.height - code.start) / duration * 100) + '%' } });
  const root = h('div', { class: 'bs-timeline panel' }, play,
    canSeek && h('div', { class: 'bs-scrub' }, track, mark), canSeek && readout, jump);
  let seeking = 0;
  let displayed = '';
  function update(follow = true) {
    if (follow) track.value = String(r.chain.height - code.start);
    readout.textContent = track.value + ' / ' + duration;
    const label = r.done && canSeek ? 'Restart replay' : v.paused ? 'Resume' : 'Pause';
    if (play.title !== label) {
      play.title = label;
      play.setAttribute('aria-label', label);
      play.innerHTML = icon(r.done && canSeek ? 'replay' : v.paused ? 'play' : 'pause', 19);
    }
    if (follow) {
      // Scrub to a chosen volley, or take the strongest alternative.
      const t = (v.paused && turnFromReplay(code, r.chain.height)) || moment;
      if (displayed !== (t?.code ?? '')) {
        displayed = t?.code ?? '';
        jump.replaceChildren(...(t ? [turnButton(t, () => goTo(turnPath(t.code)))] : []));
      }
    }
  }
  function toggle() {
    if (!r.ready) return;
    if (r.done && canSeek) { void seek(0, true); return; }
    v.paused = !v.paused;
    update();
  }
  async function seek(offset: number, resume = false) {
    if (!active() || !canSeek) return;
    const seq = ++seeking;
    r.ready = false;
    const chain = new Chain(chainSetup(code.units, code.seed, { player:9, computer:9 }).setup);
    let i = 0;
    while (chain.height < code.start + offset && chain.fleetsAtBattle().length === 2) {
      while (i < code.txs.length && code.txs[i].height === chain.height + 1) {
        const tx = code.txs[i++];
        chain.submit(tx.signer, tx.msg);
      }
      chain.produceBlock();
    }
    if (!await v.build(chain, YOU.id) || !active() || seeking !== seq) return;
    v.syncFromChain(chain, YOU.id);
    v.paused = !resume;
    r.i = i; r.chain = chain; r.acc = 0;
    r.done = chain.fleetsAtBattle().length < 2 || chain.height === r.end;
    r.ready = true;
    onSeek(chain);
    update();
  }
  update();
  return { root, update, toggle };
}
