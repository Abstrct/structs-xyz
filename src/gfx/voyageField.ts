/** The interactive field is a projection of real slots, including holes in
 * the formation. The layer, unit identities and permitted orders belong to
 * the caller. Resizing, hovering and aiming never change their order. */
import * as THREE from 'three';
import { AMBITS } from '../data/catalogue';
import { AimLines } from './aimLines';
import type { RaidStage } from './raidStage';
import type { HelionBay, PortDetail } from './helionBay';
import type { FramedUnit } from './voyageTactics';
import { ice, ember } from './helionKit';

export interface FieldPiece {
  id:string; label:string; value:string; typeId?:number; health?:number; ambit?:string;
  built?:boolean; online?:boolean; hidden?:boolean; powerCut?:boolean; held?:boolean;
  side?:'own'|'ally'|'target';
  state?:'open'|'blocked'|'selected'|'ready'|'locked'|'preview'|'critical'|'risk';
  intercept?:boolean; guards?:string[]; counters?:string[]; exposed?:boolean; forecast?:string; cannon?:boolean;
}
export interface FieldView {
  kind:'planet'|'fleet'|'guard'|'attack'|'raid';
  planet:string;
  lead?:FieldPiece;
  pieces:FieldPiece[];
  destination?:string;
}

const {min,max,cos,sin} = Math;

// A slot has a horizontal landing light and a camera-facing targeting
// surface. Both are raycastable, including the centre of a hollow ring.
function signal() {
  return new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, side:THREE.DoubleSide,
    uniforms:{
      tint:{value:new THREE.Color()}, time:{value:0}, intensity:{value:0},
      mode:{value:0}, focus:{value:0}, layer:{value:0},
      reach:{value:0}, cover:{value:0},
    },
    vertexShader:`
      varying vec2 p;
      void main(){
        p = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform vec3 tint;
      uniform float time, intensity, mode, focus, layer, reach, cover;
      void main(){
        float r = length(p);
        float w = max(.007,fwidth(r));
        float a = atan(p.y,p.x+.000001);
        float light, fill;
        vec3 base=vec3(.009,.045,.097);
        if (mode <= 0.) {
          fill = .3*(1.-smoothstep(.5,1.,r));
          if (layer == 1.) {
            // A single satellite coasts along the tilted orbit.
            float d = length(vec2(p.x,1.7*p.y-.48*p.x));
            vec2 sat = .85*vec2(cos(time),sin(time));
            sat.y = (sat.y+.48*sat.x)/1.7;
            light = 1.-smoothstep(.01,.018+w,abs(d-.85));
            light += 2.*exp(-length(p-sat)*19.);
          } else if (layer == 2.) {
            // Split contrails over a soft contact shadow.
            vec2 q = abs(p);
            light = (1.-smoothstep(.027,.027+w,abs(q.x-.46+.18*p.y)))*
              (.7+.3*cos(11.*p.y-time*6.))*(1.-smoothstep(.64,.96,r));
            fill += .4*exp(-r*r*6.);
          } else if (layer == 3.) {
            // Fixed square foundations, with road markings at either end.
            vec2 q=abs(p);
            float d=max(q.x,q.y);
            light=(1.-smoothstep(.022,.022+w,abs(d-.68)))*1.3;
            light+=step(.49,q.y)*step(q.y,.6)*step(q.x,.58)*step(0.,sin(31.*p.x));
            fill+=.36*step(d,.68);
            if (mode<0. && d<.68) {
              // Upper deck lit along both edges. A dark contact patch
              // anchors the tracks even against a bright horizon.
              base=vec3(.085,.136,.204)*(.6+.4*smoothstep(.22,.52,r));
              base*=.4+.6*step(.03,abs(fract(p.x*5.)-.5));
              fill=1.;
            }
          } else if (layer == 4.) {
            // A broken waterline and the widening bow wake.
            float d=r+.035*sin(5.*a+time*2.);
            light=(1.-smoothstep(.024,.024+w,abs(d-.81)))*(.7+.3*sin(14.*a-time));
            light+=.95*pow(max(0.,cos(23.*d-time*5.)),6.)*(1.-r);
            fill+=.2*(1.-r);
            if (mode<0. && d<.81) {
              base=vec3(.01,.25,.34)*(.3+smoothstep(.23,.87,r));
              fill=.95;
            }
          } else {
            light=1.-smoothstep(.017,.017+w,abs(r-.84));
          }
          light += .28*exp(-abs(r-.84)*18.);
        } else if (mode == 1.) {
          // Hollow diamonds tighten on approach. The plus always faces
          // the viewer, even for a grazing camera on a small display.
          vec2 q = abs(p);
          float d = q.x+q.y;
          float edge = abs(d-.85);
          light = (1.-smoothstep(.016,.016+w*1.3,edge))*smoothstep(.07,.14,min(q.x,q.y));
          light += .65*exp(-edge*9.);
          float crosshair = max(min(q.x,q.y)-.065,max(q.x,q.y)-.335);
          light += 2.6*(1.-smoothstep(0.,w,crosshair));
          fill = .9*(1.-smoothstep(.56,.84,d));
        } else {
          float arc = smoothstep(.32,.45,cos(4.*a+3.14));
          light = reach==0. ? arc*(1.-smoothstep(.018,.018+w,abs(r-.9))) : 0.;
          fill = 0.;
        }
        float k = light * intensity;
        vec3 col = mix(base,tint*(1.5+focus*.8),min(1.,k));
        gl_FragColor = vec4(col,clamp(fill+k,0.,1.));
        // Square sights when exposed, a broken halo beyond range.
        if (reach>1.5) {
          // The open sight stays lighter than a committed lock.
          vec2 q=abs(p);
          float d=max(q.x-.76,q.y-.55);
          if (min(q.x-.21,q.y)>.365 && d<=0. && d> -max(.019,1.6*w))
            gl_FragColor=vec4(1.7,.21,.05,.78+.22*focus);
        } else if (reach>0.) {
          vec2 q=abs(p);
          float d=max(q.x-.77,q.y-.62);
          if (min(q.x-.1,q.y)>.32 && d<=0. && d>(mode==1.?-.105:-.065))
            gl_FragColor=vec4(1.35,.025,.04,1.);
        } else if (reach<0. && abs(r-.88)<.045 && cos(12.*a)>.1) {
          gl_FragColor=vec4(.25,.94,1.,1.);
        }
        // A split amber shield previews a friendly loss of cover.
        // Reserve the square sights above for weapon reach.
        if (cover!=0.) {
          vec2 q=vec2(abs(p.x),p.y-.69);
          if (cover>1.5) q=vec2(abs(p.x),p.y-.51)*1.84;
          float d=max(max(q.x-.23,q.y-.22),.62*q.x-.26-q.y);
          if (d<0.) {
            float split=abs(p.x-.24*q.y+.04*sign(q.y));
            gl_FragColor=cover<0. ? (d>-.046 || split<.026 ? vec4(1.5,.58,.1,1.) : vec4(.18,.046,.0,1.))
              : (d<-.06 ? vec4(.0,.1,.15,1.) : vec4(.15,1.3,1.7,1.));
          }
        }
      }`,
  });
}

type Model = { position:THREE.Vector3; root:THREE.Group; height:number };
export class Pad {
  readonly lamp = new THREE.Mesh(new THREE.CircleGeometry(1,48),signal());
  readonly icon = new THREE.Mesh(this.lamp.geometry,signal());
  readonly label = new THREE.Object3D();
  frame?:FramedUnit;
  piece!:FieldPiece;
  hull?:Model;
  lit = 0;
  floor = false;
  place(piece:FieldPiece,hull:Model|undefined,floor:boolean) {
    this.piece=piece;
    this.hull=hull;
    this.floor=floor;
    this.lit=0;
    // A raid hides the deck during flight. The next formation can borrow
    // these pads before that flight ever lands.
    this.lamp.visible=this.icon.visible=true;
    const {state,side}=piece;
    const enemy=side==='target';
    const color=state==='blocked'?0x73859d : state==='preview'||state==='selected'||state==='risk'?0xffbd6a : enemy||state==='critical'?ember:ice;
    for (const m of [this.lamp,this.icon]) m.material.uniforms.tint.value.set(color);
    this.frame=hull && {id:piece.id,side:side || 'own',typeId:piece.typeId!,health:piece.health ?? 0,
      root:hull.root,height:0,center:0,selected:state==='locked'};
    this.icon.material.uniforms.mode.value=hull || state==='blocked'?2:1;
    this.icon.material.depthTest=!piece.forecast;
    this.icon.renderOrder=piece.forecast?4:0;
    this.icon.material.uniforms.reach.value=piece.forecast && state==='ready'?2:piece.exposed==null?0:piece.exposed?1:-1;
    this.icon.material.uniforms.cover.value=state==='risk'?-1:piece.forecast && piece.guards?.length?2:
      piece.intercept && (state==='open' || piece.typeId===1 && side!=='ally')?1:0;
    this.lamp.material.uniforms.layer.value=1+AMBITS.findIndex(a=>a===piece.ambit);
    this.lamp.rotation.x=floor ? -Math.PI/2 : piece.ambit==='space' ? -.69 : piece.ambit==='water' ? -1.36 : -1.12;
  }
  update(camera:THREE.Camera,hover:string,t:number,dt:number,still:boolean) {
    const {piece,hull,lamp,icon}=this;
    const hot=hover===piece.id;
    const blocked=piece.state==='blocked';
    const selected=['selected','preview','locked'].includes(piece.state || '');
    const aim=hot || selected || piece.state==='risk' ? 1 : 0;
    this.lit=still?aim:this.lit+(aim-this.lit)*(1-Math.exp(-dt*16));
    const pulse=.5+.5*cos(2.8*t);
    const idle=blocked ? .24 : !hull ? .82 : piece.state==='ready' ? .56 : this.floor ? .34 : .47;
    lamp.material.uniforms.time.value=t*.75;
    lamp.material.uniforms.intensity.value=idle+this.lit*.85+(!hull && !blocked ? .18*pulse : 0);
    lamp.material.uniforms.focus.value=this.lit;
    icon.quaternion.copy(camera.quaternion);
    // A hostile lock gets a red reticle from the tactical overlay.
    icon.material.uniforms.intensity.value=piece.side==='target' ? 0 : hull || blocked ? this.lit*.95 : .84+.24*pulse+this.lit;
    icon.material.uniforms.focus.value=this.lit;
    // Preserve the pick surface even when this layer is fully transparent.
    const u=icon.material.uniforms;
    icon.material.visible=!!(u.intensity.value>.0001 || u.reach.value || u.cover.value);
    if (!hull) {
      icon.scale.setScalar(lamp.scale.x*(.45+.047*pulse+.06*this.lit));
      icon.position.y=lamp.position.y+lamp.scale.x*(.44+.04*pulse);
    } else {
      icon.position.copy(hull.root.position).y+=this.frame!.center;
      icon.scale.setScalar(max(this.frame!.height,hull.root.scale.x)*(.68-.075*this.lit));
    }
  }
  dispose() {
    this.lamp.geometry.dispose();
    this.lamp.material.dispose();
    this.icon.material.dispose();
  }
}

/** Sites are placed in world space once per layout, independent of any
 * subsequent camera drag. A berth stays put as its blueprint changes. */
export class VoyageField {
  readonly root = new THREE.Group();
  private slots:Pad[]=[];
  private active=0;
  private shields?:AimLines;
  private vertical=false;
  hover='';
  view?:FieldView;
  raid?:RaidStage;
  pitch=.2;
  width=12;
  depth=0;
  private layout='';
  clear() {
    this.root.removeFromParent();
    this.root.clear();
    this.active=0;
    this.view=this.raid=undefined;
    this.layout='';
    this.hover='';
    for (const s of this.slots) s.frame=s.hull=undefined;
  }
  dispose() {
    this.clear();
    this.shields?.geometry.dispose();
    this.shields?.material.dispose();
    this.shields=undefined;
    for (const s of this.slots) s.dispose();
    this.slots=[];
  }
  releaseContext(release:(node:THREE.Object3D)=>void) {
    // An empty formation can still own a stage. Smaller formations park
    // the remaining pads outside the render tree until the next switch.
    if (!this.root.parent) this.root.traverse(release);
    if (this.shields && !this.shields.parent) release(this.shields);
    for (let i=this.active;i<this.slots.length;i++) {
      release(this.slots[i].lamp);
      release(this.slots[i].icon);
    }
  }
  add(piece:FieldPiece,hull?:Model) {
    const i=this.active++;
    const s=this.slots[i]??=new Pad();
    s.place(piece,hull,!this.view || this.view.kind==='planet');
    s.lamp.material.uniforms.mode.value=hull && (this.view?.kind==='guard' || this.view?.kind==='fleet') ? -1 : 0;
    this.root.add(s.lamp,s.icon);
    return s;
  }
  overview(piece:FieldPiece,x:number,z:number) {
    const s=this.add(piece);
    s.lamp.position.set(x,.035,z);
    s.lamp.scale.setScalar(1.54);
    s.icon.position.set(x,.7,z);
    s.label.position.set(x,-.27,z+.76);
    return s;
  }

  /** Project a grid onto the ground plane or the formation plane. Keep
   * 40px beneath each model clear for its world-space control. The lead
   * can use its own row on portrait screens. */
  arrange(w:number,h:number,open:number,bay:HelionBay) {
    const key=[w,h,open].join('/');
    if (key===this.layout || !this.view) return;
    this.layout=key;
    if (this.raid) {
      this.pitch=.16; this.depth=0;
      this.width=this.raid.arrange(this.slots.slice(0,this.active),w,h,open,this.pitch);
      return;
    }
    const area=h*open, ratio=w/area;
    const count=this.active;
    if (!count) {
      this.width=11; this.pitch=.27; this.depth=0;
      if (this.view.kind==='planet') bay.arrange(0);
      return;
    }
    const ground=this.view.kind==='planet';
    const targets=this.view.kind==='guard'||this.view.kind==='attack';
    const tall=ratio<1.08 || this.view.kind==='guard' && w<560;
    // Sort positions only. Keep the same slot, tap and navigation order.
    // A ward above or below the entire wing has a row of its own. A ward
    // between layers shares the grid so a tank never flies over a ship.
    const altitude=(s:Pad)=>['space','air','water','land'].indexOf(s.piece.ambit!);
    const wing=tall && count>2 && this.view.kind==='guard' && this.slots.slice(0,count);
    const lower=wing && wing.some(s=>altitude(s)<altitude(wing[0]));
    if (wing) wing.sort((a,b)=>lower?altitude(b)-altitude(a):altitude(a)-altitude(b));
    const hasLead=!!this.view.lead && count>1 && (!wing || wing[0]===this.slots[0]);
    const n=count-Number(hasLead);
    const wide=!wing && w>=count*122 && ratio>count*.54;
    const cols=wide && !hasLead ? count : min(n,2);
    const rows=Math.ceil(n/cols);
    const strip=hasLead && tall && count>=3;
    const compact=wing && area<248;
    const band=compact ? (lower ? .4 : .3) : .36;
    const length=hasLead ? strip?2:count===2?2.4:3.2 : max(cols,1.8);
    const width=this.width=length*4.05;
    if (this.view.kind==='attack' && this.view.pieces.some(s=>s.forecast)) {
      this.vertical=tall;
      this.root.add(this.shields??=new AimLines());
      this.shields.halfWidth=width/w*.88;
    }
    const height=width/ratio, distance=height/open/.728;
    const pitch=this.pitch=ground ? rows>1 ? .72 : .307 : .14;
    const depth=this.depth=ground ? rows>1?max(2.6,height*.39):.56 : 0;
    if (ground) bay.arrange(count);
    for (let i=0;i<count;i++) {
      const s=this.slots[i], {lamp,icon,hull,frame}=s;
      const lead=hasLead && i===0;
      const j=(wing?wing.indexOf(s):i)-Number(hasLead);
      let cw=1/cols,ch=1/rows, x=(j%cols+.5)*cw,y=(Math.floor(j/cols)+.5)*ch;
      if (n===3 && !wide && j===2) x=.5;
      if (lead) {
        x=strip ? .5 : targets ? .188 : .5;
        y=strip ? band/2 : .5;
        cw=strip ? .63 : count===2 ? .48 : .355;
        ch=strip ? band : 1;
        if (count===2) x=.245;
      } else if (strip) {
        y=band+(1-band)*y;
        ch*=1-band;
      } else if (hasLead) {
        if (count===2) {
          x=.755;cw=.48;
        } else if (targets) {
          x=.36+x*.64;
          cw*=.64;
          if (n===2) {x=.72; y=.25+.5*j; ch=.5; cw=.48;}
          if (n===3) {x=[.527,.824,.527][j]; y=[.244,.5,.756][j];}
        } else {
          x=j%2 ? .84 : .16;cw=.315;
          if (n===3 && j===1) y=.5;
        }
      }
      if (lower) y=1-y;
      // Leave the bottom row room for a two-line nameplate on short screens.
      if (compact && !hasLead && rows>2) y*=.9;
      // On a tall display put the airborne partner above the deck.
      // Compact windows need the full height for both hit areas.
      if (count===2 && this.view.kind==='guard' && area>270) {
        y+=Math.sign(altitude(s)-altitude(this.slots[1-i]))*min(.18,.25/ratio,(area-270)/400);
      }
      const tag=min(41,area*ch*.36);
      const maxH=height*(ch-tag/area);
      // Ground objects stand at the back of their label. Intersecting
      // the planned screen ray with y=0 compensates for perspective.
      const v=(y-.5)*height-tag*height/area*.46;
      let scale=1, z=v*sin(pitch), level=-v*cos(pitch);
      if (ground) {
        const margin=min(cw*width*.17,maxH*.18);
        scale=1/(1+(v+margin)/(distance*Math.tan(pitch)));
        z=depth+(v+margin)*scale/sin(pitch);
        level=.025;
      }
      const px=(x-.5)*width*scale*(ground ? .93 : 1);
      const span=min(cw*width*.75,maxH*(ground?1.28:targets?1.32:1.84))*scale;
      const radius=ground ? min(1.87,span*.503) : span*.488;
      if (ground) bay.pad(i,px,z,radius/1.67);
      const size=hull ? min(radius*(ground?1.67:1.9),maxH*scale*(ground ? .58 : .8)/hull.height) : 0;
      const objH=hull ? hull.height*size : 0;
      const middle=ground ? level+objH/2 : level;
      if (hull && frame) {
        frame.height=objH;
        frame.center=frame.typeId>=14?objH/2:0;
        hull.position.set(px,middle-frame.center,z);
        hull.root.scale.setScalar(size);
      }
      const base=ground ? level : middle-(hull?min(maxH*.36,max(objH*.53,radius*.21)):radius*.39);
      lamp.position.set(px,base,z);
      lamp.scale.setScalar(radius);
      icon.position.set(px,middle,z);
      s.label.position.set(px,base-min(radius*(ground ? .49 : .37),maxH*.22),z);
    }
  }

  link() {
    if (this.raid) return this.raid.link(this.hover);
    const kind=this.view?.kind, lead=this.slots[0]?.frame;
    if ((kind!=='attack' && kind!=='guard') || !this.view?.lead || !lead) return;
    const cards=this.slots.slice(1,this.active).filter(s=>s.frame && s.piece.state!=='blocked');
    const over=cards.find(s=>s.piece.id===this.hover && (kind!=='guard' || s.piece.side!=='target'));
    const active=cards.filter(s=>s.piece.state==='locked'||s.piece.state==='selected');
    if (over && !active.includes(over)) active.unshift(over);
    const targets=active.map(s=>{ s.frame!.selected=true; return s.frame!; });
    return {
      frames:[lead,...targets],
      mode:kind==='guard'?'defend' as const:'battle' as const,
      intercept:active[0]?.piece.intercept===true,
    };
  }
  // A tap on the bright upper arc should select the same hull. Never
  // steal a direct hit, an overlapping sight or empty sky with this aid.
  guardPick(ray:THREE.Raycaster) {
    if (this.view?.kind!=='guard') return;
    let hit:string|undefined;
    for (let i=0;i<this.active;i++) {
      const {icon,piece,hull}=this.slots[i];
      if (!hull || !icon.material.visible || !ray.intersectObject(icon).length) continue;
      if (hit) return;
      hit=piece.id;
    }
    return hit;
  }
  update(camera:THREE.Camera,t:number,dt:number,still:boolean) {
    this.raid?.draw(t,still,camera);
    if (this.shields?.parent) this.shields.draw(camera,this.slots,this.hover,this.width,this.vertical);
    for (let i=0;i<this.active;i++) this.slots[i].update(camera,this.hover,t,dt,still);
  }
}

export const farWharf:PortDetail=(box,{steel,iron,beacon,lit,guide,graphite})=>{
  // Louvered sun collector above the right terminal. Matching apertures
  // in the scattering volume cast alternating light and shadow over the sea.
  for (const z of [-11.6,-8.8,-6]) box([13.5,1.94,z],[.11,4.62,.12],steel);
  for (const [bottom,top] of [[1.41,1.64],[1.96,2.28],[2.91,3.14],[3.35,3.84],[4.12,4.32]])
    box([13.5,(bottom+top)/2,-8.8],[.27,top-bottom,5.7],iron);
  for (const z of [-11.6,-6]) box([13.5,4.34,z],[.12,.11,.12],beacon);
  // Two depth layers of service towers across the inlet.
  for (const side of [-1,1]) {
    box([side*12,-.76,-12.6],[12.3,.74,3.2],iron);
    box([side*12,-.41,-11.04],[12.3,.13,.24],graphite);
    for (let k=0;k<14;k++) box([side*(6.1+k*.83),-.61,-10.98],[.45,.058,.08],k%4?guide:lit);
  }
  for (let i=-13;i<=13;i++) {
    const x=i*1.32;
    if (Math.abs(x)<6.3) continue;
    const h=.86+1.22*Math.pow(Math.sin(i*8.34),4), z=-12.5-(i%3)*.38;
    box([x,h/2-.97,z],[1.15,h,.99],iron);
    box([x,h-.91,z],[.62,.12,.62],graphite);
    for (let row=0;row<3;row++) if (h-.28*row>.8)
      box([x,h-1.12-row*.28,z+.5],[.67,.04,.035],row===1?lit:guide);
    if (h>1.34) box([x+.17,h-.46,z],[.095,.88,.1],steel);
  }
};
