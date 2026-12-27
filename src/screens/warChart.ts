import * as THREE from 'three';
import { asset } from '../core/base';
import { h } from '../core/dom';
import { clamp, damp } from '../core/util';
import { WarScene, type World } from './warScene';
import '../styles/warChart.css';

type Label = { name: string; by?: string };
type Pointer = { x: number; y: number };

/** A single projection drives the WebGL map, keyboard stops and touch targets.
 * Only the chart takes gestures, so sheets and the journal can scroll normally. */
export class WarChart {
  private map: WarScene;
  private overlay = h('div', { class: 'wt-chart', role: 'group', 'aria-label': 'Campaign planets' });
  private reset = h('button', {
    type: 'button', class: 'wt-recenter', hidden: true, onclick: () => this.home(),
  }, '◎  Recenter');
  private markers = new Map<string, ReturnType<WarChart['makeMarker']>>();
  private observer = new ResizeObserver(() => this.resize());
  private rect = new DOMRect();
  private zoom = 1;
  private x = 0;
  private y = 0;
  private selected = '';
  private follow?: Pointer;
  private pointers = new Map<number, Pointer>();
  private start: Pointer = { x: 0, y: 0 };
  private moved = false;
  private sky: THREE.Texture;
  private background: THREE.Scene['background'];

  constructor(private scene: THREE.Scene, camera: THREE.PerspectiveCamera, field: HTMLElement,
              private select: (id: string) => void) {
    this.map = new WarScene(scene, camera);
    this.background = scene.background;
    this.sky = new THREE.TextureLoader().load(asset('/img/observatory.webp'), sky => {
      if (this.overlay.parentNode) {
        sky.colorSpace = THREE.SRGBColorSpace;
        sky.center.set(.5, .5);
        this.scene.background = sky;
        this.resize();
      }
    });
    this.overlay.append(this.reset);
    field.prepend(this.overlay);
    this.observer.observe(this.overlay);
    this.overlay.addEventListener('pointerdown', this.down);
    this.overlay.addEventListener('pointermove', this.move);
    this.overlay.addEventListener('pointerup', this.up);
    this.overlay.addEventListener('pointercancel', this.up);
    this.overlay.addEventListener('lostpointercapture', this.up);
    this.overlay.addEventListener('wheel', this.wheel, { passive: false });
    this.resize();
  }

  private makeMarker(id: string) {
    const name = h('span');
    const by = h('small');
    const button = h('button', {
      class: 'wt-world', type: 'button', 'data-world': id,
      onclick: (e: MouseEvent) => {
        if (!e.detail || !this.moved) this.select(id);
      },
      onfocus: () => {
        if (!button.matches(':focus-visible')) return;
        const p = this.map.project(id);
        if (!p) return;
        const r = this.rect;
        if (p.x < r.left + 45 || p.x > r.right - 45 || p.y < r.top + 26 || p.y > r.bottom - 61) this.home();
      },
    }, h('span', { class: 'wt-sign' }, name, by));
    this.overlay.insertBefore(button, this.reset);
    return { name, by, button, lastX: NaN, lastY: NaN, lastR: NaN };
  }

  set(worlds: World[], selected: string, links: Parameters<WarScene['set']>[2], labels: Map<string, Label>) {
    this.map.set(worlds, selected, links);
    for (const [id, marker] of this.markers) {
      if (!worlds.some(w => w.id === id)) {
        marker.button.remove();
        this.markers.delete(id);
      }
    }
    for (const world of worlds) {
      const { id, tone } = world;
      const label = labels.get(id) ?? { name: id };
      const marker = this.markers.get(id) ?? this.makeMarker(id);
      this.markers.set(id, marker);
      const { button, name, by } = marker;
      button.dataset.tone = tone;
      button.setAttribute('aria-pressed', String(id === selected));
      button.title = label.by ? label.name + ' · ' + label.by : label.name;
      name.textContent = label.name;
      by.textContent = label.by ?? '';
    }
    // A replay may jump to a world outside a magnified chart. Leave a
    // player's framing alone until the new selection would be clipped.
    if (this.selected !== selected) {
      this.selected = selected;
      this.follow = undefined;
      const p = this.map.project(selected);
      if (p && !this.reset.hidden && !this.pointers.size) {
        const r = this.rect;
        const inset = Math.min(128, Math.min(r.width, r.height) * .16 * this.zoom);
        if (p.x < r.left + inset || p.x > r.right - inset || p.y < r.top + inset || p.y > r.bottom - inset - 38) {
          this.follow = {
            x: this.boundPan(this.x + r.left + r.width / 2 - p.x, r.width),
            y: this.boundPan(this.y + r.top + r.height * .42 - p.y, r.height),
          };
        }
      }
    }
    this.place();
  }

  private down = (e: PointerEvent) => {
    if (e.button || (e.target as Element).closest('.wt-recenter')) return;
    this.follow = undefined;
    if (!this.pointers.size) {
      this.start = { x: e.clientX, y: e.clientY };
      this.moved = false;
    } else this.moved = true;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Capture on the original button to preserve native activation on a tap.
    ((e.target as Element).closest('button') ?? this.overlay).setPointerCapture(e.pointerId);
  };

  private up = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    if (!this.pointers.size) this.overlay.classList.remove('wt-drag');
  };

  private move = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const { clientX: x, clientY: y } = e;
    if (!this.moved && Math.hypot(x - this.start.x, y - this.start.y) < 6) return;
    this.moved = true;
    this.overlay.classList.add('wt-drag');
    const other = this.pointers.size > 1 ? [...this.pointers.values()].find(q => q !== p) : null;
    if (other) {
      const dist = Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
      this.scale(Math.hypot(x - other.x, y - other.y) / dist, (p.x + other.x) / 2, (p.y + other.y) / 2);
    }
    this.x += (x - p.x) * (other ? .5 : 1);
    this.y += (y - p.y) * (other ? .5 : 1);
    p.x = x;
    p.y = y;
    this.frame();
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    this.follow = undefined;
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.rect.height : 1);
    this.scale(Math.exp(-dy * (e.ctrlKey ? .012 : .002)), e.clientX, e.clientY);
    this.frame();
  };

  /** Keep the surface under the pointer stationary when zoom changes. */
  private scale(factor: number, x: number, y: number) {
    const zoom = clamp(this.zoom * factor, 1, 2.5);
    const r = this.rect;
    this.x += (x - r.left - r.width / 2 - this.x) * (1 - zoom / this.zoom);
    this.y += (y - r.top - r.height / 2 - this.y) * (1 - zoom / this.zoom);
    this.zoom = zoom;
  }

  private home() {
    this.follow = undefined;
    this.zoom = 1;
    this.x = this.y = 0;
    this.frame();
  }

  private boundPan(offset: number, span: number) {
    const limit = span * ((this.zoom - 1) / 2 + .24);
    return clamp(offset, -limit, limit);
  }

  private frame() {
    const { left, top, width, height } = this.rect;
    // Keep two rows of type below the southern worlds even in short landscape
    // layouts. The 27px minimum globe would otherwise consume the callsign.
    const trim = clamp((210 - height) * .45, 0, 16) / this.zoom;
    const offset = (this.zoom - 1) / 2;
    this.x = this.boundPan(this.x, width);
    this.y = this.boundPan(this.y, height);
    this.reset.hidden = this.zoom === 1 && Math.hypot(this.x, this.y) < 1;
    const shift = height < 170 ? .125 : -.25;
    this.map.frame(new DOMRect(left + this.x - width * offset, top + this.y - height * offset + shift * trim,
      width * this.zoom, height * this.zoom - .75 * trim));
    this.place();
  }

  resize() {
    this.rect = this.overlay.getBoundingClientRect();
    this.follow = undefined;
    const image = this.sky.image as HTMLImageElement | null;
    if (image) {
      const aspect = (window.innerWidth / window.innerHeight) / (image.width / image.height);
      this.sky.repeat.set(Math.min(1, aspect), Math.min(1, 1 / aspect));
    }
    this.frame();
  }

  private place() {
    for (const [id, marker] of this.markers) {
      const p = this.map.project(id);
      if (!p) continue;
      const x = Math.round(p.x - this.rect.left);
      const y = Math.round(p.y - this.rect.top);
      const r = Math.round(p.r * 1.25);
      if (marker.lastX === x && marker.lastY === y && marker.lastR === r) continue;
      marker.lastX = x;
      marker.lastY = y;
      marker.lastR = r;
      const style = marker.button.style;
      style.left = x + 'px';
      style.top = y + 'px';
      style.setProperty('--orbit', r + 'px');
    }
  }

  update(dt: number, still: boolean) {
    if (this.follow) {
      const { x, y } = this.follow;
      if (still || Math.hypot(this.x - x, this.y - y) < .5) {
        this.x = x;
        this.y = y;
        this.follow = undefined;
      } else {
        this.x = damp(this.x, x, 14, dt);
        this.y = damp(this.y, y, 14, dt);
      }
      this.frame();
    }
    this.map.update(dt, still);
    this.place();
  }

  dispose() {
    this.observer.disconnect();
    this.overlay.remove();
    this.markers.clear();
    this.pointers.clear();
    this.map.dispose();
    if (this.scene.background === this.sky) this.scene.background = this.background;
    this.sky.dispose();
  }
}
