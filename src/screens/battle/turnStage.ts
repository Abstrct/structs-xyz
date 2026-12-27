import * as THREE from 'three';
import type { Engine } from '../../core/engine';
import { asset } from '../../core/base';
import { h } from '../../core/dom';
import { damp } from '../../core/util';
import { createStarfield, tickSpace } from '../../gfx/space';
import { AMBIT_NAME, typeOf } from '../../data/catalogue';
import { YOU } from '../../sim/fleets';
import type { Choice, Exchange, Turn } from '../../sim/turning';
import { BattleView } from './view';
import { addBattleLights, FIELD, WORLD_PALETTES } from './env';

/** A close shot of the orbital duel. Other encounters stay on the four
 * decks so a change of battleground is always visible. The camera fits
 * the space between the controls, even while a phone rotates. */
export class TurnStage {
  readonly view: BattleView;
  private sky = new THREE.TextureLoader().load(asset('/img/last-light.webp'));
  private stars = [createStarfield(1800, 640, 51)];
  private aim = new THREE.Vector3();
  private weight = 0;
  private beat = 0;
  private drift = 0;
  private ready = false;
  private orbit: boolean;
  private small: boolean;
  private time = 0;
  private framing?: DOMRect;
  private measure = true;
  private invalidate = () => { this.measure = true; };
  private dimensions = new ResizeObserver(this.invalidate);
  private before?: Choice;
  private ordering = true;

  constructor(private scene: THREE.Scene, private camera: THREE.PerspectiveCamera, private engine: Engine, private turn: Turn, layer: HTMLElement, private field: HTMLElement) {
    this.orbit = turn.code === 'intercept';
    this.small = !turn.code.startsWith('T');
    addBattleLights(this.scene);
    this.sky.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = this.sky;
    this.scene.add(...this.stars);
    this.view = new BattleView(this.camera, layer, { palette: WORLD_PALETTES[turn.code === 'crossfire' ? 4 : 3], seed: 15 });
    const v = this.view;
    v.set.group.visible = !this.orbit;
    if (this.small) v.xFor = (side, _, command) => (side === 'enemy' ? 1 : -1) *
      (this.orbit ? command ? 7.75 : 3.45 : command ? 11.8 : 3.9);
    this.scene.add(v.group);
    v.onFocus = (p, w) => { this.aim.copy(p); this.weight = Math.max(w, this.weight); };
    v.onCinematic = p => { this.aim.copy(p); this.beat = 1; };
    v.onShake = a => engine.addShake(a * .6);
    v.onFlash = (a, c) => engine.addFlash(a * .75, c);
    v.reduceMotion = engine.reduceMotion;
    this.drift = engine.reduceMotion ? 0 : 1;
    this.dimensions.observe(field);
    field.parentElement!.addEventListener('scroll', this.invalidate);
    this.resize();
  }

  async reset() {
    this.ready = false;
    this.ordering = true;
    this.before = undefined;
    this.weight = this.beat = 0;
    const v = this.view;
    v.paused = false;
    FIELD.compact = !this.small && innerWidth < 760;
    if (!await v.build(this.turn.before, YOU.id)) return false;
    v.syncFromChain(this.turn.before, YOU.id);
    for (const u of v.units.values()) {
      if (u.destroyed) continue;
      if (this.small) {
        u.tag.prepend(h('span', { class: 'tp-name' }, u.command ? 'Flagship' : typeOf(u.typeId).type));
        if (!this.orbit) u.tag.title = AMBIT_NAME[u.ambit];
      }
    }
    this.ready = true;
    this.frame();
    this.placeOrbit();
    this.preview();
    return true;
  }

  private placeOrbit() {
    if (!this.orbit || !this.ready || !this.framing) return;
    const stretch = Math.min(2.3, this.framing.height / this.framing.width * 2.5);
    let moved = false;
    for (const u of this.view.units.values()) {
      const y = (u.command ? -1.3 : 1.0) * Math.max(1, stretch);
      if (y !== u.root.position.y) moved = true;
      u.root.position.y = y;
      u.root.rotation.y = u.facing * (u.command ? -.32 : .22);
      u.root.rotation.x = .12;
    }
    if (moved) this.view.realignGuards();
  }

  settle(x: Exchange) {
    if (this.view.busy) this.view.halt();
    this.placeOrbit();
    this.view.syncFromChain(x.chain, YOU.id);
  }

  /** A red lock is the opponent's scripted intent. The preview of your
   * own order changes the actors' rings without changing any guard links. */
  preview(choice?: Choice) {
    this.before = choice;
    if (!this.ready) return;
    const v = this.view;
    v.clearIntent();
    const threat = this.turn.replay.txs.find(t => t.height === this.turn.height && t.signer !== YOU.id)?.msg;
    v.group.updateMatrixWorld(true);
    if (threat && 'operatingStructId' in threat) v.showIntent(threat.operatingStructId, threat.targetStructId[0], false);
    for (const u of v.units.values()) {
      u.selected = choice ? u.id === choice.actor || (u.id === choice.target && u.side === 'player') : u.id === this.turn.focus && u.side === 'player';
      u.targetable = u.side === 'enemy' && u.id === (choice?.target || this.turn.focus);
    }
  }

  play(x: Exchange) {
    this.ordering = false;
    this.view.clearIntent();
    for (const u of this.view.units.values()) u.selected = u.targetable = false;
    this.view.playBlock(x.block, x.chain, YOU.id);
  }

  resize() {
    this.measure = true;
    this.framing = undefined;
    this.view.fx.setScale(innerHeight, this.camera.fov);
  }

  private frame() {
    if (!this.measure) return;
    this.measure = false;
    const rect = this.field.getBoundingClientRect(), prev = this.framing;
    if (!rect.height || !rect.width || (prev && prev.top === rect.top && prev.height === rect.height &&
        prev.width === rect.width && prev.left === rect.left)) return;
    this.framing = rect;
    this.field.closest('.turning')?.classList.toggle('tp-tight', rect.height < (this.orbit ? 135 : 268));
    const w = innerWidth, height = innerHeight;
    // Preserve aspect ratio, keeping the sunset in a portrait crop.
    const span = Math.min(1, w / height * 9 / 16), rise = Math.min(1, height / w * 16 / 9);
    this.sky.repeat.set(span, rise);
    this.sky.offset.set(.7 * (1 - span), .42 * (1 - rise));
    this.camera.setViewOffset(w, height, (w - rect.width) / 2 - rect.left, (height - rect.height) / 2 - rect.top - 10, w, height);
    this.camera.updateProjectionMatrix();
    this.view.floorY = rect.top;
    this.view.ceilY = rect.bottom;
    if (this.orbit && !this.view.busy) {
      this.placeOrbit();
      if (this.ordering) this.preview(this.before);
    }
  }

  update(dt: number) {
    this.frame();
    const r = this.framing;
    if (!r) return;
    const camera = this.camera, v = this.view;
    const still = v.reduceMotion = this.engine.reduceMotion;
    const step = v.paused ? 0 : dt;
    if (!still) this.time += step;
    this.weight = damp(this.weight, 0, 3, step);
    this.beat = damp(this.beat, 0, 3, step);
    this.drift = damp(this.drift, 0, 4, step);
    const focus = still ? 0 : Math.min(.26, this.weight * .09 + this.beat * .25);
    const x = this.aim.x * focus, y = this.aim.y * focus;
    const halfWidth = this.small ? (this.orbit ? 11.65 : 15.8) : FIELD.compact ? 16.5 : 23;
    const halfHeight = this.orbit ? 4.05 : 11.9;
    const dist = Math.max(halfWidth / r.width, halfHeight / Math.max(70, r.height - 30)) * innerHeight / Math.tan(camera.fov * Math.PI / 360);
    const zoom = still ? 1 : 1 + this.drift * .15 - focus * .72;
    camera.position.set(x, y + 1.9, dist * zoom);
    camera.lookAt(x, y, 0);
    camera.updateMatrixWorld();
    tickSpace(this.stars, this.time);
    v.update(dt, this.time);
  }

  dispose() {
    this.dimensions.disconnect();
    this.field.parentElement?.removeEventListener('scroll', this.invalidate);
    this.view.dispose();
    this.sky.dispose();
    for (const s of this.stars) { s.geometry.dispose(); s.material.dispose(); }
    this.scene.clear();
    this.scene.background = null;
  }
}
