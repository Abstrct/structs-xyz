/* Shared hull fittings for the scripted and live ports. */
import * as THREE from 'three';
import { hullPaint, hullFxMaterial, type HullUniforms } from './hull/finish';
import { hullGeometry } from './hull/recipes';

const V = THREE.Vector3;
export const ice = 0x60ffff, ember = 0xff6437;
export const glow = (color: number) => new THREE.MeshBasicMaterial({
  color: new THREE.Color(color).multiplyScalar(2.6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
});
export function ring(radius: number, color: number, width = .011) {
  const m = new THREE.Mesh(new THREE.RingGeometry(radius, radius + width, 96), glow(color));
  m.rotation.x = -Math.PI / 2;
  return m;
}
export function lights() {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(48,48,0,48,48,48);
  for (const [x, a] of [[0,1],[.1,.58],[.24,.23],[.55,.067],[1,0]]) g.addColorStop(x, 'rgba(255,255,255,' + a + ')');
  ctx.fillStyle = g;
  ctx.fillRect(0,0,96,96);
  const map = new THREE.CanvasTexture(c);
  return (color: number, size: number) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: new THREE.Color(color).multiplyScalar(2),
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    sprite.scale.setScalar(size);
    return sprite;
  };
}

/** Keep recipe coordinates so engine plumes and machine effects move with their sockets. */
export function makeHull(id: number, width: number, hostile: boolean | 'neutral' = false) {
  const root = new THREE.Group();
  const geometry = hullGeometry(id, false)!;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = geometry.boundingBox!, size = box.getSize(new V());
  const material = hullFxMaterial(hullPaint(hostile === 'neutral' ? 'neutral' : hostile ? 'enemy' : 'player'));
  const fx = material.userData.hull as HullUniforms;
  fx.uBounce.value.setRGB(.08,.16,.25);
  fx.uShade.value = .96;
  fx.uRimStrength.value = .62;
  material.emissiveIntensity = 1.5;
  const body = new THREE.Mesh(geometry, material);
  body.scale.setScalar(width / Math.max(size.x, size.z));
  if (id > 3) body.position.y = -box.min.y * body.scale.x;
  root.add(body);
  return { root, body, fx, height: size.y * body.scale.y };
}

export type Hull = ReturnType<typeof makeHull>;

/** Six physical lamps, either on the outer nacelle or on the refinery pad. */
export function lamps(hull:Hull, color:number, side:number) {
  const dark = new THREE.Color(0x15243b);
  const lit = new THREE.Color(color).multiplyScalar(3.3);
  const box = side ? new THREE.BoxGeometry(.052,.054,.022) : new THREE.BoxGeometry(.19,.065,.12);
  const lights = new THREE.InstancedMesh(box,new THREE.MeshBasicMaterial(),6);
  const light = new THREE.Object3D();
  for (let i=0;i<6;i++) {
    if (side) {
      const dx = (i-2.5)*.069;
      light.position.set(-.52+dx,.025,side*(.931-dx*.084));
      light.rotation.y = side*.084;
    } else {
      const a = .48+(i-2.5)*.21;
      light.position.set(1.47*Math.sin(a),.105,1.47*Math.cos(a));
      light.rotation.y = a;
    }
    light.updateMatrix();
    lights.setMatrixAt(i,light.matrix);
    lights.setColorAt(i,dark);
  }
  (side ? hull.body : hull.root).add(lights);
  let last = 0;
  return (n:number)=>{
    if (last===n) return;
    last=n;
    for (let i=0;i<6;i++) lights.setColorAt(i,i<n ? lit : dark);
    lights.instanceColor!.needsUpdate=true;
  };
}
