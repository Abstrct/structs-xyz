import { finishHull, releaseHullFinish } from './helionFinish';
/* The camera follows the identities in a real empire snapshot. No read model
 * is mutated, and no object is drawn on the strength of an expected order. */
import * as THREE from 'three';
import type { ProductionView, RawFleet } from '../chain/lcd';
import { live } from '../chain/live';
import { pilotName, worldName } from '../game/helionNames';
import { store } from '../chain/store';
import { audio } from '../core/audio';
import { asset } from '../core/base';
import { hash32, rngFor } from '../core/util';
import { typeOf } from '../data/catalogue';
import { validId } from '../game/depotId';
import { currentReading, readyStep } from '../game/bridge';
import type { OwnedStruct, PlayerState } from '../game/empire';
import { airborne, critical, harborAlert, onPatrol, rigMarker, rigMode, rigReading, type RigMode } from '../game/helionLife';
import { voyagePosition } from '../game/voyage';
import type { HelionWatch, HelionIndustry, HelionPatrol } from './helionWatch';
import type { Anchorage } from './helionPatrol';
import type { HarborBattle } from './harborBattle';
import { firstVisitor } from '../game/voyageNetwork';
import { baySky, creditRack, HelionBay } from './helionBay';
import { shoreline, worldLook } from './helionShore';
import { ember, glow, ice, lamps, lights, makeHull, ring, type Hull } from './helionKit';
import { Planet, WORLD_PALETTES } from './planet';
import { VoyageField, farWharf, type FieldPiece, type FieldView } from './voyageField';
export type { FieldPiece, FieldView } from './voyageField';
import type { FramedUnit, TacticalOverlay, TacticalView } from './voyageTactics';
export type { TacticalView } from './voyageTactics';

export type VoyageLens = 'home' | 'fleet' | 'guild' | 'sector';
export interface VoyagePin {
  id: string;
  ambit?:string;
  forecast?:string;
  kind: 'struct' | 'fleet' | 'visitor' | 'planet' | 'slot' | 'blocked' | 'signal';
  state?:FieldPiece['state'];
  label: string;
  value: string;
}
type Point = { x:number; y:number; visible:boolean };
type Mark = { pin: VoyagePin; root: THREE.Object3D; offset:number; point:Point };
type HullStatus = Pick<OwnedStruct,'health'|'online'|'built'|'hidden'> & {ambit?:string};
export type Craft = Hull & {
  paint:boolean|'neutral';
  typeId:number; jets:THREE.Object3D[]; mode:RigMode; industry?:HelionIndustry;
  flag?:string;
  active:boolean; joints?:ReturnType<typeof import('./helionIndustry').bearings>;
  meter?:(n:number,required?:number,mode?:RigMode)=>void; progress?:number; credited?:boolean;
  position:THREE.Vector3; air:boolean; phase:number; health?:number; ambit?:string;
  arrive:number; flash:number; building:boolean;
};

const V = THREE.Vector3;
const { clamp } = THREE.MathUtils;
const gold = 0xffad51;
const redSun=new THREE.Color(0xff4722), watchFill=new THREE.Color(0x979fff);
// Local sockets from the hull recipes. Only spacecraft and aircraft have plumes.
const engines = [[], [-1.282,.744], [-1.47,.275], [-.69,.66], [-1.13,.15], [-1.04,.122], [-.5,.24], [-.86,.46]];
const isPlanet = (id:string) => validId(id,'2-');
function short(text:string) {
  const words = Array.from(text.replace(/[<>\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/gu,' ').replace(/\s+/g,' ').trim());
  return words.length > 12 ? words.slice(0,11).join('')+'…' : words.join('');
}
function hullStatus(s:OwnedStruct,step?:ProductionView) {
  const max = typeOf(s.typeId).maxHealth;
  // A working rig normally shows production credit. When the hull is
  // burning, name the HP explicitly so it can't be confused with steps.
  if (critical(s) && s.online)
    return {value:s.health+' HP',state:'critical' as const};
  return {value:step ? rigMarker(step) : !s.built ? 'Building' : !s.online ? 'Off' :
    s.health>0 && s.health<=max ? s.health+'/'+max : 'Unknown'};
}
const readStep=(p:PlayerState,s:OwnedStruct)=>currentReading(p)?rigReading(p,s,live.now()):undefined;
function spent(p:PlayerState|null, id:string) {
  const home = p?.planet?.Planet, destination = p?.target?.Planet;
  const world = home?.id===id ? home : destination?.id===id ? destination : undefined;
  return world?.status ? !['active','0'].includes(world.status) : store.planets.get(id)?.active===false;
}
const absent = {x:0, y:0, visible:false};
const group = () => new THREE.Group();

/** A bay has three inspection pads. Prefer showing a rig of each kind, then
 * a defence. A manually selected machine always earns a pad. */
function arrange(list:OwnedStruct[], focus:string) {
  const sorted = list.slice().sort((a,b)=>a.typeId-b.typeId || a.slot-b.slot);
  const machines = new Set<OwnedStruct>();
  for (const type of [14,15,19]) {
    const preferred = sorted.find(s=>s.typeId===type);
    if (preferred) machines.add(preferred);
  }
  for (const s of sorted) machines.add(s);
  const front = [...machines].slice(0,3);
  const selected = sorted.find(s=>s.id===focus);
  if (selected && !front.includes(selected)) front[front[2].typeId===19?0:2] = selected;
  return front;
}

function materialize(geo:THREE.BufferGeometry, color:number) {
  return new THREE.Mesh(geo, glow(color));
}

export class VoyageWorld {
  readonly camera = new THREE.PerspectiveCamera(40,1,.08,180);
  readonly scene = new THREE.Scene();
  readonly pins: VoyagePin[] = [];
  private marks = new Map<string,Mark>();
  private picks = new Map<THREE.Object3D,string>();
  private bay = new HelionBay(true,farWharf);
  private shoreId='';
  private heard='';
  private surf?:ReturnType<typeof shoreline>['surf'];
  private daylight=0xffc486;
  private board = new VoyageField();
  private models = group();
  private signals = group();
  private globeRig = group();
  private worlds:Planet[] = [];
  private destination='';
  private prepared='';
  private uploaded=false;
  private lanes = group();
  private sky = new Map<string,THREE.Texture>();
  private art!:THREE.Texture;
  private motes: THREE.Points;
  private makeGlow = lights();
  private reticle = ring(1.49,ice,.028);
  private radar = group();
  private incoming = 0;
  private visitor = '';
  private pulse = this.makeGlow(ice,1.35);
  private flight?: THREE.QuadraticBezierCurve3;
  private pool = new Map<string,Craft>();
  private sockets = new Map<string,number>();
  private standby = new Map<string,Craft>();
  // Detached fittings for the last few hulls, scoped to this voyage.
  // Never include these in picking, battle actors or transition history.
  private rack = new Map<string,Craft>();
  private set = '';
  private picture = '';
  private t = 0;
  private lift = 0;
  private open = 1;
  private width = 1;
  private height = 1;
  private yaw = 0;
  private tilt = 0;
  private zoom = 1;
  private priorView?:{set:string;yaw:number;tilt:number;zoom:number};
  private snap = true;
  private selected = '';
  private powered = true;
  private alert = false;
  private home = '';
  private alarm = 0;
  private watchTime = 0;
  private inOrbit = false;
  private stale = false;
  private weather?:HelionWatch;
  private patrol?:HelionPatrol;
  private anchorage?:Anchorage;
  private damage?:ReturnType<typeof import('./helionWatch').damageTrail>;
  battle?:HarborBattle;
  stage(Battle:typeof HarborBattle) {
    return this.battle??=new Battle(this.scene,this.fit.bind(this),this.discard.bind(this));
  }
  private harbor=group();
  private wing:Craft[]=[];
  private hulls:Craft[]=[];
  private fittings?:typeof import('./helionWatch');
  private loading=false;
  private readonly sun=new THREE.DirectionalLight(0xffc486,3.5);
  private readonly fill=new THREE.DirectionalLight(0xc8e5ff,2.3);
  holding=false;
  private aim = new V();
  private eye = new V();
  private towards = new V();
  private temp = new V();
  private pointer = new THREE.Vector2();
  private ray = new THREE.Raycaster();
  private overlay?:TacticalOverlay;
  private tactic?:TacticalView['kind'];
  private tacticalHeight = 0;
  private revision = 0;
  private staging:{point:THREE.Vector3; x:number; y:number; row:number}[] = [];

  constructor(private readyAt:(p:PlayerState,id:string)=>boolean=()=>false) {
    const {sun,fill}=this;
    sun.position.set(5,2,-4);
    fill.position.set(-3,6,4);
    const dust = new THREE.BufferGeometry(), points:number[] = [], random = rngFor('voyage');
    for (let i=0; i<245; i++) points.push(24*random()-12,12*random()-4,random()*16-11);
    dust.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    this.motes = new THREE.Points(dust,new THREE.PointsMaterial({
      color:0xc4fbff,size:.023,transparent:true,opacity:.65,depthWrite:false,
    }));
    this.scene.add(sun,fill,new THREE.HemisphereLight(0xd3eaff,0x453354,1.12),
      this.motes,this.bay.root,this.reticle,this.globeRig,this.lanes,this.models,this.signals,this.harbor);
    this.bay.root.visible = this.reticle.visible = false;
    // A radar return when the queue is known and the hull is not.
    const beacon = materialize(new THREE.OctahedronGeometry(.21),gold);
    const outer = ring(.62,gold,.018), inner = ring(.43,gold,.01);
    outer.rotation.x = -.52;
    inner.rotation.x = .38;
    this.radar.add(this.makeGlow(gold,1.9),beacon,outer,inner);
    this.backdrop('observatory');
    this.scene.userData.releaseContext=(release:(node:THREE.Object3D)=>void)=>{
      // The renderer visits mounted objects. Include everything we keep
      // between views without attaching it or disturbing a live lock.
      this.board.releaseContext(release);
      for (const root of [this.overlay?.root,this.radar,this.pulse])
        if (root && !root.parent) root.traverse(release);
      for (const hull of this.rack.values()) hull.root.traverse(release);
      for (const globe of this.worlds) {
        if (!globe.group.parent) globe.group.traverse(release);
        globe.release();
      }
      this.sky.get('observatory')?.dispose();
      this.uploaded=false;
      this.prepared='';
      releaseHullFinish();
    };
    // Upload the sky, compile for orbit and bake the maps on separate
    // main views. A harbor reflection can draw the scene twice in one frame.
    this.scene.onBeforeRender=(renderer,_scene,camera)=>{
      if (!this.destination || camera!==this.camera) return;
      const sky=this.sky.get('observatory');
      if (!this.uploaded && sky?.image) {
        renderer.initTexture(sky);
        this.uploaded=true;
        return;
      }
      if (this.worlds.length) {
        if (!this.worlds[0].group.parent) {
          this.globe(null,this.destination,0).prepareMaps(renderer);
          this.prepared=this.destination;
        }
        this.destination='';
        return;
      }
      this.globe(null,this.destination,0).prepare(renderer,this.camera,this.scene);
    };
  }

  private horizon?:string;
  private backdrop(name:string) {
    let texture = this.sky.get(name);
    if (!texture) {
      // Orbital arrival uses a separately flipped bitmap. All other
      // paintings are shared with the campaign.
      texture = name!=='observatory' ? baySky(name) : new THREE.TextureLoader().load(asset('/img/observatory.webp'),t=>{
        // Decode and flip off the firing path. ImageBitmap ignores WebGL's
        // flipY setting. Keep the loaded image if the pilot got there first.
        if (typeof createImageBitmap==='function')
          void createImageBitmap(t.image,{imageOrientation:'flipY',premultiplyAlpha:'none'}).then(image=>{
            if (this.art===t || this.uploaded || this.worlds.length) image.close();
            else {
              (t as THREE.Texture).image=image;
              t.flipY=false;
              t.needsUpdate=true;
            }
          }).catch(()=>{ /* The original texture remains valid. */ });
      });
      texture.colorSpace = THREE.SRGBColorSpace;
      this.sky.set(name,texture);
    }
    this.scene.background=this.art=texture;
  }

  private mark(pin:VoyagePin, root:THREE.Object3D, offset:number) {
    const mark={pin,root,offset,point:{...absent}};
    // Reserve room for wounded hulls before laying out routine labels.
    // This changes neither the picking order nor keyboard navigation.
    if (pin.state==='critical') this.marks=new Map([[pin.id,mark],...this.marks]);
    else this.marks.set(pin.id,mark);
    this.picks.set(root,pin.id);
    this.pins.push(pin);
  }

  private fit(typeId:number, paint:Craft['paint']):Craft {
    const model = makeHull(typeId,1,paint);
    // The stock material uses a shared wall clock. Give this scene its
    // own clock so a reduced-motion view can also freeze holograms.
    model.fx.uTime = {value:0};
    model.body.material.onBeforeRender = ()=>{};
    const craft:Craft = { ...model, paint, typeId, jets:[], mode:'off', active:false, air:false, phase:0, position:new V(),
      arrive:0, flash:0, building:false };
    const {body,root} = craft;
    const bounds = body.geometry.boundingBox!;
    const ship = typeId<14;
    if (ship) body.position.y = -(bounds.max.y+bounds.min.y)*.5*body.scale.x;
    if (engines[typeId]) {
      const [x,z] = engines[typeId];
      const color = paint==='neutral' ? gold : paint ? ember : ice;
      for (const side of [-1,1]) {
        const jet = materialize(new THREE.ConeGeometry(typeId===1 ? .13 : .082,1,10),color);
        jet.rotation.z = Math.PI/2;
        jet.geometry.translate(0,.5,0);
        jet.position.set(x,0,side*z);
        const flare = this.makeGlow(color,typeId===1 ? 1.42 : .92);
        flare.position.copy(jet.position);
        body.add(jet,flare);
        craft.jets.push(jet,flare);
      }
    }
    if (typeId===1 && !paint) craft.meter = lamps(craft,ice,1);
    if (typeId===14 || typeId===15) craft.meter=creditRack(root,typeId===14);
    return craft;
  }

  /** Reuse by identity, independently of place in the formation. Animations
   * happen on observed transitions, never on camera changes or unchanged reads. */
  private put(id:string, typeId:number, width:number, x:number, y:number, z:number, heading:number,
              air:boolean, fresh:boolean, unit?:HullStatus, step?:ProductionView, paint:Craft['paint']=unit ? false : 'neutral') {
    const previous=this.standby.get(id);
    const old=previous?.typeId===typeId && previous.paint===paint ? previous : undefined;
    const stored=old || this.rack.get(id);
    const m=stored?.typeId===typeId && stored.paint===paint ? stored : this.fit(typeId,paint);
    if (old) this.standby.delete(id);
    else {
      if (m===stored) this.rack.delete(id);
      else finishHull(m.body.material,id);
      m.flash=0;
    }
    m.flag=undefined;
    this.pool.set(id,m);
    this.models.add(m.root);
    m.position.set(x,y,z);
    m.root.visible=true;
    m.root.position.copy(m.position);
    m.root.rotation.set(0,heading,0,'YXZ');
    m.root.scale.setScalar(width);
    m.air = air;
    m.ambit=unit?.ambit;
    m.mode='off';
    m.active=false;
    m.phase = hash32(id)%77;
    m.fx.uShade.value = unit && !unit.online && unit.built ? .53 : .96;
    m.body.material.emissiveIntensity = unit && !unit.online ? .38 : 1.55;
    m.fx.uCloak.value = unit?.hidden ? .62 : 0;
    if (fresh) {
      m.arrive = m.flash = 0;
    } else if (!old) {
      m.arrive = Number(!this.battle?.active);
    } else if (unit) {
      const credit = step && old.progress!==undefined &&
        (step.progress>old.progress || !old.credited && step.solvedToday);
      if (old.health!==undefined && unit.health>0 && unit.health<old.health && !this.priorView) m.flash=1;
      else if (old.building && unit.built || credit) m.flash=.48;
    }
    m.building = !!unit && !unit.built;
    m.progress = step?.progress;
    m.credited = step?.solvedToday;
    m.health = unit?.health;
    // Only observe() has the current grid, alert and authority together.
    m.meter?.(typeId===1 ? m.health ?? 0 : 0);
    for (const jet of m.jets) jet.visible = air && (!unit || unit.online && unit.built);
    return m;
  }

  private owned(p:PlayerState, s:OwnedStruct, x:number, y:number, z:number, width:number, flying:boolean, fresh:boolean) {
    const machine = typeOf(s.typeId);
    const known = readStep(p,s);
    const yaw = s.typeId===14 ? .4 : s.typeId===19 ? -2.65 : -.48;
    const m = this.put(s.id,s.typeId,width,x,y,z,yaw,flying,fresh,s,known);
    const status=hullStatus(s,known);
    if (!status.state && this.readyAt(p,s.id) && currentReading(p)) status.value='Ready';
    this.mark({id:s.id,ambit:s.ambit,kind:'struct',label:short(machine.defaultCosmeticName),...status},m.root,
      flying ? -(m.height*.48+.075)*width : -.12);
  }

  private coast(id='') {
    if (this.shoreId===id) return;
    this.shoreId=id;
    const shore=id ? shoreline(worldLook(id,WORLD_PALETTES)) : undefined;
    this.bay.setShore(shore);
    this.daylight=shore?.sun.getHex() ?? 0xffc486;
    this.surf=shore?.surf;
  }

  private surface(p:PlayerState, units:OwnedStruct[], ships:OwnedStruct[], fresh:boolean, f?:RawFleet, open:FieldPiece[] = []) {
    const planet = p.planet!.Planet;
    this.coast(planet.id);
    const pads = arrange(units,this.selected || this.battle?.installation || '');
    const count = Number(planet.locationListCount);
    const blocked = Math.max(Number.isSafeInteger(count) ? count : 0,planet.locationListStart ? 1 : 0);
    this.bay.root.visible = true;
    // Keep the refinery and battery on their stands after a neighbor falls.
    const empty=pads.length ? [-4,0,4] : [0,-4,4];
    for (const s of pads) {
      const preferred=pads.length===1 || s.typeId===15 ? 0 : s.typeId===19 ? 4 : -4;
      const [x]=empty.splice(Math.max(0,empty.indexOf(preferred)),1);
      this.sockets.set(s.id,1+x/4);
      this.owned(p,s,x,.01,x ? .3 : 1.1,2.79,false,fresh);
    }
    for (let i=0;i<Math.min(open.length,empty.length);i++) {
      const x=empty[i];
      const station=this.board.overview(open[i],x,x ? .3 : 1.1);
      this.place(open[i],station);
    }

    const home = p.fleet?.locationId===p.planetId && p.fleet.status==='onStation';
    const flyers=ships.filter(s=>onPatrol(p,s));
    const lead = flyers[0] || ships.find(s=>airborne(s) && !s.hidden);
    if (home && lead) {
      const m = this.put(lead.id,lead.typeId,2.5,-3.2,4.15,-3.2,-.38,true,fresh,lead);
      this.mark({id:lead.id,ambit:lead.ambit,kind:'struct',label:short(typeOf(lead.typeId).defaultCosmeticName),
        ...hullStatus(lead)},m.root,-.78);
      const escort = flyers[1];
      if (escort) {
        const wing = this.put(escort.id,escort.typeId,1.43,-5.62,3.52,-4.3,-.48,true,fresh,escort);
        this.mark({id:escort.id,ambit:escort.ambit,kind:'struct',label:short(typeOf(escort.typeId).defaultCosmeticName),
          ...hullStatus(escort)},wing.root,-.42);
      }
    }

    const moored=home && ships.find(s=>s.typeId===1 && !s.hidden && (s.ambit==='land' || s.ambit==='water'));
    if (moored) {
      const sea=moored.ambit==='water';
      this.owned(p,moored,-3.2,sea?-.73:.32,sea?-6.88:4.42,2.5,false,fresh);
    }
    if (!blocked) {
      this.visitor = '';
      this.incoming = 0;
      return;
    }
    const id = validId(planet.locationListStart,'9-') && planet.locationListStart!==p.fleetId
      ? planet.locationListStart : p.planetId;
    const pin = {id,kind:'visitor' as const,label:f && short(pilotName(f.owner,'Visitor')) || 'Visitor',
      value:blocked>1 ? '×'+blocked : 'Orbit'};
    const arrival = !fresh && this.visitor!==id;
    this.visitor = id;
    // The queue alone says nothing about a ship's model, HP or intentions.
    if (f && validId(f.commandStruct,'5-')) {
      const m = this.put(f.id,1,2.51,3.1,4.02,-2.65,Math.PI+.48,true,fresh || (!arrival && !this.standby.has(f.id)));
      m.flag=f.commandStruct;
      this.mark(pin,m.root,-.78);
    } else {
      if (fresh || arrival) this.incoming = arrival ? 1 : 0;
      this.radar.position.set(3.1,4,-2.45);
      this.signals.add(this.radar);
      this.mark(pin,this.radar,-.65);
    }
  }

  private fleet(p:PlayerState, ships:OwnedStruct[], fresh:boolean) {
    if (!ships.length) return;
    const fleet = p.fleet!;
    if (fleet.status==='away' && isPlanet(fleet.locationId) && fleet.locationId!==p.planetId) {
      this.world(p,fleet.locationId,0,3.7,0,.95,-11);
    }
    const active = ships.slice(0,5), other = ships.find(s=>s.id===this.selected);
    if (other && !active.includes(other)) active[4] = other;
    for (let i=0; i<active.length; i++) {
      const ship = active[i];
      // This is a formation inspector. Surface and sea units are models
      // in the formation, with a thin base ring instead of engine wakes.
      const x = i===0 ? 0 : i%2 ? -3.84 : 3.84;
      const y = i===0 ? .3 : i<3 ? 1.93 : -1.42;
      const z = i===0 ? .5 : i<3 ? -1.1 : 0;
      const width = i===0 ? 3.82 : 2.37;
      this.owned(p,ship,x,y,z,width,airborne(ship),fresh);
      if (!airborne(ship)) {
        const base = ring(width*.53,ice,.017);
        base.position.set(x,y-this.pool.get(ship.id)!.height*width*.52,z);
        base.material.opacity = .52;
        this.signals.add(base);
      }
    }
  }

  /** Match the seed and palette seen in the planet dossier. A chart has
   * five small discs, so use fewer silhouette triangles per atmosphere. */
  private globe(p:PlayerState|null,id:string,index:number) {
    if (!index && this.prepared!==id) this.prepared='';
    const {seed,palette}=worldLook(id,WORLD_PALETTES);
    const world = {seed,palette,spent:spent(p,id)};
    let globe = this.worlds[index];
    if (!globe) {
      globe = new Planet({ ...world, radius:1, segments:48, detail:index===0?192:128,
        sun:new V(-.75,.48,.39), tilt:[-.38, .34] });
      this.worlds.push(globe);
    } else globe.setWorld(world);
    return globe;
  }

  private world(p:PlayerState|null, id:string, index:number, radius:number, x:number, y:number, z:number) {
    const globe=this.globe(p,id,index);
    this.globeRig.add(globe.group);
    globe.group.position.set(x,y,z);
    globe.group.scale.setScalar(radius);
    return globe.group;
  }

  private chart(p:PlayerState|null, worlds:readonly string[]) {
    const ids = [...new Set([p?.planetId || '', ...worlds].filter(isPlanet))];
    const active = ids.slice(0,5);
    if (ids.includes(this.selected) && !active.includes(this.selected)) active[4] = this.selected;
    const n = active.length;
    const positions:THREE.Vector3[] = [];
    for (let i=0;i<n;i++) {
      const id = active[i];
      const mine = p?.planetId===id;
      const item = store.planets.get(id);
      const owner = store.homeOf.get(id) || item?.owner;
      const name = worldName(id,p || undefined);
      const x = n===2 ? i ? 2.96 : -2.96 : i ? i%2 ? -3.9 : 3.9 : 0;
      const y = n<4 ? i ? -.1 : .2 : i ? i<3 ? 1.85 : -1.23 : 0;
      const radius = i===0 ? n===1 ? 2.14 : 1.63 : n===2 ? 1.42 : 1.05;
      const root = this.world(p,id,i,radius,x,y,i===0 ? .36 : -.25);
      const orbit = ring(radius*1.16,mine ? ice : 0x7eadee);
      orbit.material.opacity = mine ? .64 : .36;
      orbit.position.copy(root.position);
      orbit.rotation.set(-.62,.18,i%2 ? .25 : -.25);
      this.lanes.add(orbit);
      positions.push(root.position);
      this.mark({id,kind:'planet',label:short(name),value:!p?'View planet':mine?'Home':owner?short(pilotName(owner,'Orbit')):'Orbit'},root,-radius-.08);
    }
    // Thin dotted lines express the selected network of worlds. Only
    // an observed fleet away from home gets a solid course with a pulse.
    if (!p || active[0]!==p.planetId) return;
    for (let i=1;i<n;i++) {
      const a = positions[0], b = positions[i], mid = a.clone().lerp(b,.5);
      mid.y += (n===2 ? 3 : 1.1)*(b.y<-.5 ? -1 : 1);
      mid.z += 1.42;
      const path = new THREE.QuadraticBezierCurve3(a,mid,b);
      const deployed = p.fleet?.status==='away' && p.fleet.owner===p.playerId && p.fleet.id===p.fleetId &&
        p.fleet.locationType==='planet' && p.fleet.locationId===active[i];
      if (deployed) {
        this.flight = path;
        this.lanes.add(materialize(new THREE.TubeGeometry(path,32,.013,6,false),gold),this.pulse);
      } else {
        const segments = new THREE.BufferGeometry().setFromPoints(path.getPoints(25));
        this.lanes.add(new THREE.Points(segments,new THREE.PointsMaterial({
          color:ice,size:.064,transparent:true,opacity:.8,depthWrite:false,blending:THREE.AdditiveBlending,
        })));
      }
    }
  }

  private clear() {
    this.battle?.resetPose();
    this.revision++;
    if (this.board.view?.kind==='planet') this.bay.arrange();
    this.board.clear();
    this.staging.length = 0;
    this.overlay?.root.removeFromParent();
    this.tactic = undefined;
    this.models.clear();
    this.pins.length = 0;
    this.sockets.clear();
    this.marks.clear();
    this.picks.clear();
    this.radar.removeFromParent();
    this.pulse.removeFromParent();
    this.flight = undefined;
    for (const root of [this.lanes,this.signals]) {
      for (const shape of root.children) if (shape instanceof THREE.Mesh || shape instanceof THREE.Points) {
        shape.geometry.dispose();
        shape.material.dispose();
      }
      root.clear();
    }
    this.globeRig.clear();
    this.horizon=undefined;
    this.bay.root.visible = this.reticle.visible = false;
    this.wing.length=0;
    this.hulls.length=0;
  }

  private retire() {
    for (const [id,m] of this.standby) {
      const prior=this.rack.get(id);
      if (prior) this.disposeHull(prior);
      this.rack.delete(id);
      this.rack.set(id,m);
    }
    this.standby.clear();
    while (this.rack.size>8) {
      const [id,m]=this.rack.entries().next().value!;
      this.rack.delete(id);
      this.disposeHull(m);
    }
  }

  private discard(group:Map<string,Craft>) {
    for (const m of group.values()) this.disposeHull(m);
    group.clear();
  }

  private disposeHull(m:Craft) {
    m.industry?.dispose();
    m.joints?.dispose();
    m.root.traverse(node=>{
      if (node instanceof THREE.Mesh || node instanceof THREE.Sprite) {
        // The hull recipe and sprite geometry are shared with other scenes.
        if (node instanceof THREE.InstancedMesh) node.dispose();
        if (node instanceof THREE.Mesh && node!==m.body) node.geometry.dispose();
        node.material.dispose();
      }
    });
  }

  /** Pin positions and picking are synchronous. Load scan, shield and
   * receipt effects only when someone opens a tactical view. */
  private async effects(view:TacticalView, units:FramedUnit[]) {
    if (!this.overlay) {
      const revision = this.revision;
      const { TacticalOverlay } = await import('./voyageTactics');
      if (this.revision!==revision) return;
      // The pointer can leave a label while the same aim is loading.
      // Both promises must update a single overlay, or one stays at (0,0,0).
      this.overlay ??= new TacticalOverlay(this.makeGlow);
    }
    this.overlay.set(view,units);
    this.scene.add(this.overlay.root);
  }

  /** Model the supplied order. A build is a blueprint and a line of sight
   * is only a preview. Keep these separate from subsequent live readings. */
  tactics(view:TacticalView) {
    const {kind,planet} = view;
    const identity = 'tactics/'+kind;
    const destination = planet && isPlanet(planet) ? planet : undefined;
    const picture = JSON.stringify([view,destination && spent(null,destination)]);
    if (identity===this.set && picture===this.picture) return;
    if (identity!==this.set) {
      // A tactical volley can paint a frame before the harbor renderer
      // loads. Preserve the field bearing through both presentations.
      if (view.shot && this.board.view?.kind==='attack') this.rememberView();
      this.center(false);
      this.snap = true;
    }
    this.clear();
    this.set = identity;
    this.picture = picture;
    this.selected = '';
    this.tactic = kind;
    this.powered = true;
    this.standby = this.pool;
    this.pool = new Map();

    const build = kind==='build', raid = kind==='raid', battle = kind==='battle';
    const allowed = view.units.filter(u=>u.id && !!typeOf(u.typeId));
    const actor = allowed.find(u=>u.side==='own') || (!battle ? allowed[0] : undefined);
    const others = allowed.filter(u=>u.id!==actor?.id && (!battle || u.side==='target'));
    const targets = others.slice(0,battle ? 3 : 1);
    const selected = others.find(u=>u.selected);
    if (selected && !targets.includes(selected)) targets[targets.length-1] = selected;
    const n = targets.length;
    const framed:FramedUnit[] = [];
    this.tacticalHeight = n===3 ? 7.35 : n===2 ? 6.45 : 5.35;
    this.backdrop(build ? 'homeworld' : raid || destination && (battle || !allowed.length) ? 'observatory' : 'last-light');

    const stage = (point:THREE.Vector3,row=0)=>this.staging.push({point,x:point.x,y:point.y,row});
    const place = (unit:TacticalView['units'][number], x:number, y:number, z:number, width:number, maxHeight:number,row=0)=>{
      if (this.pool.has(unit.id)) return;
      const {id,typeId,health} = unit;
      const target = unit.side==='target', surface = typeId>=14;
      const heading = target ? Math.PI+.46 : surface ? .42 : -.46;
      const status = {ambit:unit.ambit,health:build ? 0 : health,built:!build && unit.built!==false,
        hidden:!!unit.hidden,online:unit.online!==false};
      const m = this.put(id,typeId,width,x,y,z,heading,!build && airborne(unit),true,status,undefined,target);
      width = Math.min(width,maxHeight/m.height);
      const height = m.height*width, center = surface ? height/2 : 0;
      m.root.scale.setScalar(width);
      m.position.y = build ? (surface ? .02 : height/2+.3) : y-center;
      stage(m.position,row);
      m.root.position.copy(m.position);
      const machine = typeOf(typeId);
      const value = build ? 'Preview' : !status.built ? 'Building' : !status.online ? 'Off' :
        Number.isSafeInteger(health) && health>=0 ? health+'/'+machine.maxHealth : '—';
      const margin = m.air ? width*.104 : .17;
      this.mark({id,ambit:unit.ambit,kind:target?'visitor':'struct',label:short(unit.label || machine.defaultCosmeticName),value},m.root,center-height/2-margin);
      framed.push({...unit,root:m.root,height,center});
      if (!build && !m.air) {
        const foot = ring(width*.55,target ? ember : ice,.019);
        foot.position.set(x,y-height/2-.05,z);
        stage(foot.position,row);
        foot.material.opacity = .53;
        this.signals.add(foot);
      }
    };
    if (build) {
      this.coast(destination);
      this.bay.root.visible = true;
      this.reticle.visible = true;
      this.reticle.position.set(0,.08,1.1);
      if (actor) place(actor,0,0,1.1,actor.typeId<14 ? 3.42 : 2.84,2.45);
    } else if (raid || !allowed.length) {
      if (actor) place(actor,destination ? -2.72 : 0,.26,.45,4.22,2.78);
      if (destination) {
        const globe = this.world(null,destination,0,2.14,actor ? 2.69 : 0,.05,-.53);
        const orbit = ring(2.62,gold,.018);
        orbit.position.copy(globe.position);
        stage(globe.position);
        stage(orbit.position);
        orbit.rotation.set(-.49,.21,.29);
        this.lanes.add(orbit);
      }
    } else {
      if (battle && destination) this.world(null,destination,0,10.1,1,-13.84,-11);
      if (actor) place(actor,n ? -2.91 : 0,.23,.41,3.82,2.96);
      targets.forEach((unit,i)=>{
        const row = (n-1)*.5-i;
        const x = n===1 ? 2.91 : n===2 ? 2.93 : row ? 3.95 : 1.64;
        place(unit,x,.26+row*(n===2 ? 2.83 : 2.19),row ? -.44 : .18,
          n===1 ? 3.82 : n===2 ? 2.92 : 2.35,n===1 ? 2.96 : n===2 ? 1.87 : 1.4,row);
      });
    }
    if (raid) this.overlay?.hide();
    else void this.effects(view,framed).catch(error=>console.warn('[voyage] effects unavailable',error));
    this.retire();
  }

  private place(piece:FieldPiece,station:ReturnType<VoyageField['add']>) {
    const {id,label,value,state,side}=piece;
    this.scene.add(this.board.root);
    this.mark({id,ambit:piece.ambit,forecast:piece.forecast,label,value,state,kind:state==='blocked'?'blocked':
      !station.hull || state==='preview'?'slot':side==='target'?'visitor':'struct'},station.label,0);
    this.picks.set(station.hull?.root || station.icon,id);
    this.picks.set(station.lamp,id);
  }

  field(view:FieldView,raid?:VoyageField['raid']) {
    const identity='field/'+view.kind+'/'+view.planet;
    const picture=JSON.stringify([view,raid?.travelling,raid?.beat?.id]);
    if (identity===this.set && picture===this.picture && raid===this.board.raid) return;
    const fresh=this.set!==identity;
    if (fresh) { this.center(false); this.snap=true; }
    const hover=this.board.hover;
    this.clear();
    this.set=identity;
    this.picture=picture;
    this.selected='';
    this.powered=true;
    this.standby=this.pool;
    this.pool=new Map();
    this.board.view=view; this.board.raid=raid;
    const ground=view.kind==='planet';
    const pieces=view.lead?[view.lead,...view.pieces]:view.pieces;
    const layer=pieces[0]?.ambit;
    // Mixed escorts share a coastline when either hull touches the
    // surface. The same two layers look alike whichever ship we chose first.
    if (view.destination) this.horizon=view.destination==='space'?undefined:view.destination;
    else if ((view.kind==='guard' || view.kind==='fleet') && layer!=='space' &&
        pieces.every(s=>s.ambit===layer)) this.horizon=layer;
    else if (view.kind==='guard' && pieces.some(s=>s.ambit==='land'||s.ambit==='water'))
      this.horizon=pieces.every(s=>s.ambit==='land'||s.ambit==='water')?'land':
        pieces.some(s=>s.ambit==='land')?'quay':'coast';
    if (ground) this.coast(view.planet);
    this.bay.root.visible=ground;
    this.backdrop(ground || this.horizon?'homeworld':view.kind==='guard'?'last-light':'observatory');
    if (raid) {
      this.board.root.add(raid.root);
      raid.globe=this.world(null,view.planet,0,1,0,0,-11);
      if (raid.travelling) raid.departure=this.world(null,raid.origin,1,1,0,0,-11);
    } else if (!ground && !this.horizon && isPlanet(view.planet) && view.kind!=='guard') this.world(null,view.planet,0,10.1,1,-13.84,-11);
    for (const piece of pieces.slice(0,ground?4:raid?6:5)) {
      const {id,typeId,side}=piece;
      if (!id || this.marks.has(id)) continue;
      const enemy=side==='target';
      const state={ambit:piece.ambit,health:piece.health??0,built:piece.built!==false && piece.state!=='preview',
        hidden:!!piece.hidden,online:piece.online!==false};
      const yaw=enemy ? Math.PI+.46 : typeId===19 ? -2.65 : typeId===15 ? -.48 :
        typeId && typeId>=14 ? .42 : -.46;
      const hull=typeId && typeOf(typeId) ? this.put(id,typeId,1,0,0,0,yaw,
        airborne({typeId,ambit:piece.ambit}),!this.standby.has(id) || fresh,state,undefined,enemy) : undefined;
      // The online bit still holds a berth. Lose propulsion and light,
      // never the hull, its health meter or the ability to pick it.
      if (hull && piece.powerCut) {
        hull.fx.uShade.value=.32;
        hull.body.material.emissiveIntensity=.04;
        for (const jet of hull.jets) jet.visible=false;
      }
      if (hull && raid && piece.held) hull.active=true;
      if (ground) this.sockets.set(id,this.sockets.size);
      this.place(piece,this.board.add(piece,hull));
    }
    if (!fresh && this.marks.has(hover)) this.board.hover=hover;
    this.board.arrange(this.width,this.height,this.open,this.bay);
    this.aimAt();
    this.retire();
  }

  hover(id:string) {
    if (id===this.board.hover) return;
    this.board.hover=id;
    this.aimAt();
  }
  private aimAt() {
    const link=this.board.link();
    if (!link) return;
    const {mode,frames,intercept}=link;
    void this.effects({kind:mode,units:frames,intercept},frames).catch(error=>console.warn('[voyage] aim unavailable',error));
  }

  show(p:PlayerState|null, lens:VoyageLens, focus='', worlds:readonly string[]=[], pads:FieldPiece[] = []) {
    const identity = [p?.playerId,p?.planetId,lens].join('/');
    const fresh = identity!==this.set || this.selected!==focus;
    // Take a single bearing for the whole exchange. At a steep angle the
    // flagship and guard overlap and a close zoom puts the shooter offscreen.
    // Ease toward a clear firing lane without fighting a drag in progress.
    if (this.battle?.active && !this.priorView) {
      const {yaw,tilt,zoom}=this;
      this.rememberView();
      if (!this.holding) {
        this.yaw=clamp(yaw,-.21,.21);
        this.tilt=clamp(tilt,-.08,.07);
        this.zoom=clamp(zoom,.98,1.06);
      }
    }
    // Keep the actors in place through impact, even when the LCD removes
    // the victim first. Reconcile between exchanges and on skip.
    if (!fresh && this.battle?.engaged) return;
    const planet = p?.planet?.Planet;
    const fleet = p?.fleet && p.fleet.id===p.fleetId && p.fleet.owner===p.playerId &&
      (!p.fleet.locationType || p.fleet.locationType==='planet') ? p.fleet : null;
    let f = p && lens==='home' ? firstVisitor(p) : undefined;
    const fallen=this.battle?.fallen;
    if (f && fallen?.has(f.commandStruct)) f={...f,commandStruct:''};
    const chart = lens==='guild' || lens==='sector';
    const all = p && !chart ? [...p.structs.values()].filter(s=>!s.destroyed && !fallen?.has(s.id) && validId(s.id,'5-') && !!typeOf(s.typeId)) : [];

    // A clock tick or another commander's block should leave the entire
    // formation, including its materials, labels and motion, untouched.
    const locations = [p?.planetId,fleet?.locationId,...(chart ? worlds : [])];
    const picture = JSON.stringify([
      pads,this.battle?.installation,
      p?.online,planet?.id,planet?.owner,planet?.status,planet?.name,planet?.locationListStart,planet?.locationListCount,
      fleet?.id,fleet?.status,fleet?.commandStruct,f && [f.id,f.owner,store.playerName(f.owner),f.commandStruct],
      all.map(s=>{
        const step = readStep(p!,s);
        return [s.id,s.typeId,s.locationId,s.ambit,s.slot,s.built,s.online,s.hidden,s.health,
          this.readyAt(p!,s.id) && currentReading(p!),
          step && [step.required,step.progress,step.online,step.underRaid,step.solvedToday,step.submissionBlocker]];
      }),
      locations.map(id=>{
        if (!id) return;
        const item = store.planets.get(id), owner = store.homeOf.get(id) || item?.owner;
        return [id,spent(p,id),worldName(id,p || undefined),owner && store.playerName(owner)];
      }),
    ]);
    if (!fresh && this.picture===picture) return;
    this.picture = picture;
    if (fresh) this.center(false);
    if (identity!==this.set) this.snap = true;
    this.set = identity;
    this.selected = focus;
    if (this.tactic) this.overlay?.hide();
    this.clear();
    this.standby = this.pool;
    this.pool = new Map();
    if (p && !chart) {
      const ships = fleet ? all
        .filter(s=>s.locationId===p.fleetId && typeOf(s.typeId).category==='fleet')
        .sort((a,b)=>Number(b.id===fleet.commandStruct)-Number(a.id===fleet.commandStruct) || a.typeId-b.typeId) : [];
      if (lens==='home' && planet?.id===p.planetId && planet.owner===p.playerId && ['active','0'].includes(planet.status)) {
        this.surface(p,all.filter(s=>s.locationId===p.planetId && typeOf(s.typeId).category==='planet'),ships,fresh,f,pads);
      } else if (lens==='fleet' && ships.length) {
        this.fleet(p,ships,fresh);
      } else {
        const where = lens==='fleet' && fleet?.locationId ? fleet.locationId : p.planetId;
        if (isPlanet(where)) {
          const root = this.world(p,where,0,2.08,0,0,0);
          this.mark({id:where,kind:'planet',label:short(worldName(where,p)),value:where===p.planetId?'Home':'In orbit'},root,-2.2);
        } else if (!p.planetId) {
          // There is no colony to draw before the first claim. The beacon
          // requests a reading without suggesting the pilot owns a world.
          this.radar.position.set(0,.16,0);
          this.signals.add(this.radar);
          this.mark({id:'beacon',kind:'signal',label:'Beacon',value:'Scan'},this.radar,-1.65);
        }
      }
    } else if (chart) this.chart(p,worlds);
    this.retire();
    this.backdrop(this.bay.root.visible ? 'homeworld' :
      lens==='fleet' && fleet?.status==='onStation' ? 'last-light' : 'observatory');
    const selected = this.marks.get(focus);
    if (selected && this.bay.root.visible && selected.pin.kind==='struct') {
      this.reticle.visible = true;
      this.reticle.position.copy(selected.root.position).y = .08;
    }
  }

  approachReady(id:string) {return this.prepared===id && !this.destination;}

  /** Reconcile after the view has picked its models, including when the
   * slot layout did not change. A projection of a build never runs a rig. */
  observe(p:PlayerState|undefined,current:boolean,approach='') {
    const now=live.now(), home=p?.planet?.Planet;
    this.anchorage=undefined;
    const same=!!p && !!home && home.owner===p.playerId && home.id===p.planetId;
    const scope=same?p.playerId+'/'+p.planetId:'';
    this.stale=!current;
    // A globe can survive a reset without its maps. Recheck the destination
    // while it's offstage, including after a lost signal or a second raid.
    this.destination=current && same && !this.worlds[0]?.group.parent && p.fleet?.status==='away' &&
      voyagePosition(p)?.away?p.fleet.locationId:approach;
    this.bay.feeds.set(0,0,0,0);
    const aiming=this.board.view?.kind==='attack';
    this.inOrbit=!!same && p.fleet?.locationId===p.planetId &&
      (aiming || this.board.view?.kind==='fleet' || this.set===scope+'/fleet');
    if (same && current) this.alert=harborAlert(p,now);
    else if (scope!==this.home) this.alert=false;
    if (this.battle && !this.alert) this.battle.loss='';
    if (scope!==this.home) {
      this.battle?.dispose(); this.battle=undefined;
      this.home=scope;
      this.alarm=this.watchTime=Number(this.alert);
    }
    if (!this.battle?.active && this.priorView &&
        !(this.tactic==='battle' && this.priorView.set.startsWith('field/attack/'))) {
      if (this.priorView.set===this.set) Object.assign(this,this.priorView);
      this.priorView=undefined;
    }
    if (!current || !same || this.battle?.engaged) for (const m of this.pool.values()) {
      if (m.typeId===14 || m.typeId===15) {m.mode='off';m.meter?.(0);}
    }
    if (this.battle?.engaged) return;
    this.wing.length=0;
    this.hulls.length=0;
    const ground=this.bay.root.visible && !this.tactic;
    this.powered=!ground || !same || p.online;
    // A single wash of surf on approach. A build preview, a replay and a
    // refresh of the same reading should never announce a new landing.
    if (!this.bay.root.visible) this.heard='';
    if (ground && same && current && !this.board.view && this.heard!==this.shoreId) {
      this.heard=this.shoreId;
      if (this.surf && !this.alert && !this.battle?.active && !document.hidden) audio.shore(this.surf);
    }
    if (!same || !ground && !this.inOrbit && !this.board.raid && !aiming && this.board.view?.kind!=='guard') return;
    if (!this.loading && !this.fittings) {
      this.loading=true;
      void import('./helionWatch').then(mod=>{this.fittings=mod;})
        .catch(err=>console.warn('Harbor animation unavailable',err)).finally(()=>{this.loading=false;});
    }
    for (const [id,m] of this.pool) {
      // Aiming uses the scanned formation, including visitors absent from
      // our own roster. Keep the damage visible when a pilot takes aim.
      if (this.board.raid || aiming) {
        if (current && !m.building) this.hulls.push(m);
        continue;
      }
      const s=p.structs.get(id);
      if (!s || s.typeId!==m.typeId) continue;
      // Wounded escorts keep smoking while the pilot compares cover.
      // Only actual hulls can burn, never a blueprint or a projected hit.
      if (current && s.built && !s.destroyed && !this.battle?.fallen.has(id)) this.hulls.push(m);
      if (!ground) continue;
      m.active=current && this.powered && s.built && s.online && !s.destroyed;
      const pad=this.sockets.get(id);
      if (pad!==undefined && current && s.locationId===p.planetId && s.built && !s.destroyed && !this.battle?.fallen.has(id))
        this.bay.feeds.setComponent(pad,m.active?1:-1);
      if (!this.board.view && !this.alert && m.active && m.typeId===1 && p.account>=0 &&
          s.locationType==='fleet' && s.health>0 && !s.hidden && voyagePosition(p)?.ship===s) {
        this.anchorage={pilot:[p.playerId,p.account,p.address,p.fleetId,id,s.ambit].join('/'),
          planet:p.planetId,height:p.readHeight,at:p.readAt,flag:m};
      }
      m.fx.uShade.value=!this.powered ? .32 : s.online ? .96 : .53;
      m.body.material.emissiveIntensity=!this.powered ? .04 : s.online ? 1.55 : .38;
      for (const jet of m.jets) jet.visible=m.air && m.active;
      if (!this.board.view && current && onPatrol(p,s)) this.wing.push(m);
      if (m.typeId===14 || m.typeId===15) {
        const step=current && this.powered && !this.battle?.fallen.has(id)?rigReading(p,s,now):undefined;
        m.mode=rigMode(s,step,this.powered,this.alert);
        if (m.mode==='running' && this.readyAt(p,id)) m.mode='ready';
        // A public reading can show work, never a prompt to start it.
        if (m.mode==='idle' && (this.alert || !readyStep(p,m.typeId===14?'mine':'refine',id))) m.mode='off';
        // A fresh share may make this rig startable. Light the lead-in,
        // leaving the circuit open until the machine is actually online.
        if (m.mode==='idle' && pad!==undefined) this.bay.feeds.setComponent(pad,.5);
        if (m.mode==='off') m.body.material.emissiveIntensity=0;
        m.meter?.(step?.progress ?? 0,step?.required,m.mode);
      }
    }
  }

  release() {
    this.priorView=undefined;
    this.battle?.dispose(); this.battle=undefined;
    this.clear();
    this.board.dispose();
    this.coast();
    this.heard='';
    this.bay.releaseMirror();
    this.patrol?.dispose(); this.patrol=undefined;
    this.anchorage=undefined;
    this.damage?.dispose(); this.damage=undefined;
    this.weather?.dispose(); this.weather=undefined;
    this.home='';
    this.prepared=this.destination='';
    this.holding=this.inOrbit=this.alert=false;
    this.watchTime=this.alarm=0;
    this.discard(this.pool);
    this.discard(this.rack);
    this.overlay?.dispose();
    this.overlay = undefined;
    for (const world of this.worlds) world.release();
    this.set = this.picture = this.visitor = '';
    this.incoming = 0;
    this.selected = '';
    this.snap = true;
    this.center();
  }

  resize(w:number,h:number) {
    // Keep easing when only the render scale changes.
    if (this.width===w && this.height===h) return;
    this.width = Math.max(w,1);
    this.height = Math.max(h,1);
    this.snap = true;
  }
  frame(top:number,bottom:number) {
    this.lift = (bottom-top)/2;
    this.open = Math.max(.16,1-(top+bottom)/this.height);
  }
  private rememberView() {
    const {set,yaw,tilt,zoom}=this;
    this.priorView??={set,yaw,tilt,zoom};
  }
  private steer() {
    // A new manual view wins in the harbor. A separate targeting board
    // retains its own bearing when we return to it.
    if (this.priorView?.set===this.set) this.priorView.set='';
  }
  bearing():[number,number,number] {return [this.yaw,this.tilt,this.zoom];}
  restoreBearing([yaw,tilt,zoom]:[number,number,number]) {
    this.steer();
    this.yaw=clamp(yaw,-1.2,1.2);
    this.tilt=clamp(tilt,-.31,.68);
    this.zoom=clamp(zoom,.63,1.38);
    this.snap=true;
  }
  center(manual=true) {
    if (manual) this.steer();
    this.yaw=this.tilt=0; this.zoom=1;
  }
  drag(x:number,y:number) {
    this.steer();
    this.yaw = clamp(this.yaw-x/this.width*2.4,-1.2,1.2);
    this.tilt = clamp(this.tilt+y/this.height*1.45,-.31,.68);
  }
  dolly(d:number) { this.steer(); this.zoom=clamp(this.zoom*Math.exp(.001*d),.63,1.38); }

  private compose(dt:number, still:boolean) {
    const w = this.width, h = this.height, aspect=w/h, surface=this.bay.root.visible;
    const map = this.art;
    const deck=this.horizon;
    const crop = deck==='water' ? .32 : deck==='land' ? .49 : deck==='air' ? .67 :
      deck==='quay' && aspect<1 ? .64 : deck==='coast' || deck==='quay' || surface && aspect>1 ? .78 : 1;
    map.repeat.set(Math.min(1,aspect/1.78*crop),Math.min(crop,1.78/aspect));
    map.offset.set((1-map.repeat.x)*(deck==='water' ? .72 : deck ? .37 : .97),
      deck==='water' ? .244 : deck==='air' ? .33 : deck ? 0 : (1-map.repeat.y)*.13);

    const target = this.towards;
    const focus = this.marks.get(this.selected);
    const ground = !!focus && surface && focus.pin.kind==='struct';
    let width = 12.6, height = surface ? 6.1 : 6, pitch = surface ? .24 : .16, yaw=0;
    target.set(0,surface ? 2 : .02,surface ? .53 : 0);
    if (this.board.view) {
      width=this.board.width;
      height=0;
      pitch=this.board.pitch;
      target.set(0,0,this.board.depth);
    } else if (this.tactic==='build') {
      width=5.65; height=4.03; pitch=.28; yaw=.25;
      target.set(0,1.02,1.1);
    } else if (this.tactic) {
      const single = this.tactic!=='raid' && this.pins.length===1;
      width=single ? 7.4 : 11.75;
      height=single ? 4.5 : this.tacticalHeight;
      pitch=.15;
    } else if (focus) {
      target.copy(focus.root.position);
      if (ground) {
        target.y += 1;
        width=4.95; height=4.15; pitch=.28; yaw=target.x>0 ? -.25 : .25;
      } else {
        const globe = focus.pin.kind==='planet';
        width = globe ? 5.25 : Math.max(4.55,focus.root.scale.x*1.55);
        height = globe ? 4.52 : 3.9;
        yaw = globe ? -.25 : focus.pin.kind==='visitor' ? -.35 : .35;
        pitch = globe ? .05 : .24;
      }
    } else if (this.pins.length===1 && !surface) {
      width=7.4;
      height=5.7;
    }
    const action=this.battle?.zoom || 0;
    if (action) {
      const {center,lane,pan}=this.battle!;
      if (lane!=='sky') {
        // Look along the road or channel, over the quay for crossfire.
        const shore=lane==='shore',cross=lane==='mixed',pier=lane==='pier';
        target.lerp(center,action);
        target.x=0;
        pitch+=(shore ? .46 : cross ? .83 : lane==='channel' ? .4 : pier ? .12 : .26)*action;
        const spanning=cross || lane==='road' && center.z<4;
        height+=(shore ? 2.47 : spanning ? 1.54 : pier ? .61 : -.6)*action;
        if (shore) width+=1.32*action;
      } else {
        target.y+=.91*action;
        target.z-=action;
        height-=.91*action;
        pitch-=.065*action;
      }
      target.x+=pan;
      width-=1.34*action;
    }
    yaw += this.yaw+.018*Math.sin(this.t*.45);
    pitch = clamp(this.tilt+pitch, surface ? .05 : -.58,1.16);
    const r = Math.max(width/aspect,height/this.open)*this.zoom/.728;
    this.temp.set(r*Math.cos(pitch)*Math.sin(yaw),r*Math.sin(pitch),r*Math.cos(pitch)*Math.cos(yaw)).add(target);
    const ease = this.snap || still ? 1 : 1-Math.exp(-dt*5.45);
    this.snap = false;
    this.eye.lerp(this.temp,ease);
    this.aim.lerp(target,ease);
    this.camera.position.copy(this.eye);
    this.camera.lookAt(this.aim);
    this.camera.setViewOffset(w,h,0,this.lift,w,h);
    this.camera.updateMatrixWorld();
  }

  private projectPins() {
    // Guard pins carry two lines of status (41vw up to 156px).
    const half = this.board.view?.kind==='guard' ? Math.min(this.width*.205,78)+1 :
      this.board.view ? this.width<600?44:57 : this.width<=360?44:this.width<600?52:72;
    const top = (1-this.open)*this.height*.5-this.lift;
    const bottom = top+this.open*this.height;
    const seen:Point[] = [];
    const focus = this.marks.get(this.selected);
    for (const mark of this.marks.values()) {
      const {point,root,offset} = mark;
      const p = this.temp.copy(root.position);
      p.y += offset;
      p.project(this.camera);
      point.x = (p.x+1)*.5*this.width;
      point.y = (1-p.y)*.5*this.height;
      const py = point.y;
      if (!this.board.view && mark.pin.state==='critical' && this.pool.get(mark.pin.id)?.air) {
        // Clear the flight deck. In a shallow window use the free space
        // beside the formation instead of covering the wounded escort.
        if (py>top+80) point.y-=76;
        else if (bottom-top<140) point.x+=Math.sign(p.x)*(half+18);
      }
      // Cull against the actual, clamped HUD positions. This matters when
      // two labels approach the same screen edge while orbiting on a phone.
      point.x = clamp(point.x,half,this.width-half);
      point.y = clamp(point.y,top,bottom-43);
      point.visible = Math.abs(p.z)<1 && Math.abs(p.x)<.99 && py>=top-36 && py<=bottom+36 &&
        (!focus || mark===focus) && !seen.some(q=>Math.abs(q.x-point.x)<half*2+3 && Math.abs(q.y-point.y)<45);
      if (point.visible) seen.push(point);
    }
  }

  // Meter the chosen object in camera space. The far bank can soften
  // without defocusing the foreground or any of its pickable neighbors.
  get focalDepth() {
    const id=this.pins.find(p=>p.state==='locked' || p.state==='preview')?.id ||
      this.pins.find(p=>p.state==='selected')?.id || this.selected || (this.tactic?this.pins[0]?.id:'');
    const mark=id && this.marks.get(id);
    if (!mark) return;
    return -this.temp.copy(mark.root.position).applyMatrix4(this.camera.matrixWorldInverse).z;
  }
  project(id:string) { return this.marks.get(id)?.point ?? absent; }
  pick(x:number,y:number) {
    if (this.board.raid?.travelling || this.board.raid?.beat) return;
    this.pointer.set(x/this.width*2-1,1-y/this.height*2);
    this.ray.setFromCamera(this.pointer,this.camera);
    let distance=Infinity, result:string|undefined;
    for (const [root,id] of this.picks) {
      root.updateWorldMatrix(true,true);
      const hit = this.ray.intersectObject(root,true).find(h=>h.object.visible && h.object instanceof THREE.Mesh);
      if (hit && hit.distance<distance) { result=id; distance=hit.distance; }
    }
    // Foreground hulls and their controls always win over the planet.
    if (!result && this.board.raid?.overPlanet(this.ray.ray)) return this.board.view?.planet;
    return result || this.board.guardPick(this.ray);
  }

  update(dt:number,still:boolean) {
    this.battle?.resetPose();
    const ground=this.bay.root.visible && !this.tactic;
    if (this.fittings && (ground || this.inOrbit || this.board.raid || this.hulls.length)) {
      this.patrol??=new this.fittings.HelionPatrol(this.harbor);
      this.damage??=this.fittings.damageTrail(this.harbor);
      this.weather??=new this.fittings.HelionWatch(this.harbor);
    }
    const freeze=still || this.stale;
    this.watchTime=freeze?Number(this.alert):clamp(this.watchTime+dt*(this.alert?1/1.45:-1/2.6),0,1);
    this.alarm=THREE.MathUtils.smoothstep(this.watchTime,0,1);
    const warning=ground || this.inOrbit ? this.alarm : 0;
    this.sun.color.setHex(this.bay.root.visible ? this.daylight : 0xffc486).lerp(redSun,warning);
    this.fill.color.setHex(0xc8e5ff).lerp(watchFill,warning);
    this.sun.intensity=3.5+1.55*warning;
    this.fill.intensity=2.3-.82*warning;
    this.t = still ? 0 : this.t+dt;
    const t = this.t;
    if (this.bay.root.visible) this.bay.update(t,this.powered ? 1 : .03,warning,freeze);
    this.reticle.material.opacity = .58+.24*Math.cos(t*4);
    this.motes.position.set(Math.sin(t*.62),Math.cos(t*.46),Math.sin(t*.52));
    this.incoming = still ? 0 : Math.max(0,this.incoming-dt);
    if (this.radar.parent) {
      this.radar.rotation.set(.12*Math.sin(t*1.3),t*.46,.17);
      this.radar.scale.setScalar(this.marks.has('beacon')?2.2+.08*Math.sin(t*2):1+.7*Math.sin(this.incoming*Math.PI));
    }
    if (this.flight) this.flight.getPoint(.14+(t*.18)%.72,this.pulse.position);

    // Give the ships more separation when the controls leave a wide
    // viewport, and more vertical separation on a portrait display.
    if (this.tactic) {
      const ratio = this.width*this.tacticalHeight/(this.height*this.open*11.75);
      for (const {point,x,y,row} of this.staging) {
        point.x = x*clamp(ratio*.91,1,2.25);
        point.y = y+row*clamp((1/ratio-1)*2,0,.86);
      }
    }
    this.board.arrange(this.width,this.height,this.open,this.bay);
    for (const [id,m] of this.pool) {
      const time = t+m.phase;
      m.arrive = still ? 0 : Math.max(0,m.arrive-dt*.94);
      m.flash = still ? 0 : Math.max(0,m.flash-dt*1.8);
      m.fx.uTime.value = t;
      m.fx.uFlash.value = m.flash;
      m.fx.uHolo.value = m.building ? .82 : m.air ? 0 : m.arrive*.82;
      m.root.position.copy(m.position);
      if (m.air) {
        m.root.position.y += .097*Math.sin(time*1.3);
        m.root.position.x += (m.position.x>0 ? 1 : -1)*10*m.arrive**3;
        const bank=m.ambit==='air'?.17:.046;
        m.root.rotation.x = .31+.045*Math.sin(time*.9);
        m.root.rotation.z = bank*(1+.75*Math.sin(time*.78));
        for (const jet of m.jets) if (jet instanceof THREE.Mesh) jet.scale.y=.59+.12*Math.sin(time*22);
      } else if (m.typeId<14 && m.ambit==='water' && !freeze) {
        m.root.position.y+=.04*Math.sin(time*1.7);
        m.root.rotation.z=.028*Math.sin(time*1.23);
      }
      const held=this.board.raid && !this.stale && m.active;
      if ((ground || held) && !m.building && this.fittings && (m.typeId===14 || m.typeId===15))
        m.industry??=new this.fittings.HelionIndustry(m.body,m.typeId);
      m.industry?.update(ground ? m.mode : held ? 'held' : 'off',time,freeze,warning);
      if (ground && m.active && this.fittings && [16,17,19,20,22].includes(m.typeId))
        m.joints??=this.fittings.bearings(m.body,m.typeId);
      m.joints?.pose(ground && m.active && !freeze?time:0,ground && m.active?warning:0,
        m.active ? this.battle?.sight(id,freeze) : undefined);
    }
    const action=!!this.battle?.active;
    this.patrol?.update(this.wing,dt,freeze || action,this.holding || !!this.board.hover || !!this.selected,warning,
      this.selected || document.hidden ? undefined : this.anchorage);
    this.board.root.visible=!action && (!!this.board.view || this.open<1);
    if (action) this.battle!.draw(this.pool,dt,still);
    this.radar.visible=!this.battle?.active;
    // Reserve the first smoke emitters for the participants, including
    // temporary hulls. Replays must not borrow today's damage.
    const actors=this.battle?.active && this.battle.actors;
    if (actors && !this.battle!.replaying)
      for (const m of this.hulls) if (!actors.includes(m)) actors.push(m);
    this.compose(dt,still);
    // The alarm shader draws the entire sky, including the underlying
    // artwork. Skip Three's extra backdrop in both camera passes.
    this.scene.background=this.weather?.update(this.art,t,warning,ground)?null:this.art;
    this.board.update(this.camera,t,dt,still);
    this.damage?.update(actors || this.hulls,freeze?0:t);
    for (const globe of this.worlds) if (globe.group.parent) globe.update(still?0:dt,t);
    if (this.overlay?.root.parent) this.overlay.update(this.camera,t,dt,still);
    this.projectPins();
  }
}
