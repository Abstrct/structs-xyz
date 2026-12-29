/* Struct hulls (src/gfx/hull): every struct type has a recipe and a footprint, every hull builds
 * clean geometry (finite, unit normals, swatch UVs) inside the triangle budget, a ship's water is
 * scenery the boards can leave out, and the slugs chat reactions use still name real types. */
import { STRUCT_TYPES, STRUCT_SLUG, typeBySlug } from '../src/data/catalogue';
import { RECIPES, FOOTPRINT, hullGeometry, prepareHull } from '../src/gfx/hull/recipes';
import { SW, swatchAt, type Bearing } from '../src/gfx/hull/kit';
import { shadeParts } from '../src/gfx/hull/occlusion';
import { STRUCT_ART } from '../src/chat/format';
import type { HullModel } from '../src/gfx/hull/model';
import * as THREE from 'three';

let fails = 0;
const ok = (cond: unknown, msg: string) => { if (!cond) { fails++; console.error('FAIL', msg); } };

/** Up to 16 hulls stand on a board beside the scene's own ~35k: each stays well inside 1,500. */
const BUDGET = 1500;
// One tiny triangle per occupied cell at unit grid scale. Compare a probe
// offset from its cell centre against every blocker, including both ends
// of a row. A normal perpendicular to the row must still see its side.
{
  const cells = [[-1, 0, -2], [0, 0, 0], [0, 0, 2], [1, 1, 0]];
  const points = cells.flatMap(([x,y,z]) => [x,y,z+.25, x+.1,y,z+.25, x,y+.1,z+.25]);
  const mesh = new THREE.BufferGeometry();
  const colors = new THREE.BufferAttribute(new Float32Array(points.length), 3);
  const normals = new THREE.BufferAttribute(new Float32Array(points.length), 3);
  mesh.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  mesh.setAttribute('normal', normals);
  mesh.setAttribute('color', colors);
  mesh.boundingBox = new THREE.Box3(new THREE.Vector3(-17,-17,-17), new THREE.Vector3(18,18,18));
  const probe = 3; // First vertex of the triangle in cell (0,0,0).
  for (const [x,y,z] of [[0,0,1], [0,0,-1], [1,0,0], [.6,0,-.8]]) {
    normals.setXYZ(probe,x,y,z);
    colors.array.fill(1);
    const pass = shadeParts(mesh);
    while (!pass.next().done) { /* finish lighting */ }
    const n = new THREE.Vector3().fromBufferAttribute(normals,probe);
    let covered = 0;
    for (const [a,b,d] of cells) {
      const delta = new THREE.Vector3(a,b,d-.25);
      covered += Math.max(0, delta.dot(n)-.74) / delta.lengthSq();
    }
    const light = (.4 + .6 / (1 + covered*.48)) * (.79 + .21*17/35);
    ok(colors.getX(probe) === Math.fround(light), 'occupancy cone facing '+n.toArray());
  }
}
// Light two different models in alternating frames, then let a pilot open
// the surface mid-pass. The shield and jammer have no scenery, so their
// separately built inspection meshes give us an exact lighting reference.
ok(prepareHull(999), 'an unknown type never blocks the queue');
const shield=RECIPES[16];
let assemblies=0;
try {
  RECIPES[16]=h=>{assemblies++;shield(h);};
  for (let pass=0; pass<3; pass++) for (const id of [16,17])
    ok(!prepareHull(id), id+': no unfinished mesh escapes');
  ok(!!hullGeometry(16,false) && assemblies===1,'an early tap finishes the shield without rebuilding');
} finally {
  RECIPES[16]=shield;
}
let ready=false;
for (let frame=0; frame<20 && !ready; frame++) ready=prepareHull(17);
ok(ready,'jammer completes in the background');
for (const id of [16,17]) {
  const mesh=hullGeometry(id,false);
  ok(!!mesh && prepareHull(id) && mesh===hullGeometry(id,false),id+': reuse completed board mesh');
  const reference=hullGeometry(id)!;
  for (const key of Object.keys(reference.attributes)) {
    const attr=mesh?.getAttribute(key);
    ok(!!attr && Buffer.from(attr.array.buffer).equals(Buffer.from(reference.getAttribute(key).array.buffer)),
      id+': interleaved preparation preserves '+key);
  }
}
let worst = 0, worstId = 0;
for (const t of STRUCT_TYPES) {
  ok(RECIPES[t.id], `${t.id} ${t.type}: has a recipe`);
  ok(FOOTPRINT[t.id]?.every((n) => n > 20 && n <= 128), `${t.id} ${t.type}: has a footprint inside the old 128 px frame`);
  for (const scenery of [true, false]) {
    const g = hullGeometry(t.id, scenery);
    if (!g) { ok(false, `${t.id}: builds`); continue; }
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), uv = g.getAttribute('uv'), col = g.getAttribute('color');
    const tris = pos.count / 3;
    const panel = g.getAttribute('panel');
    ok(panel?.count === pos.count && panel.itemSize === 4 && panel.normalized, t.type + ': local panel distances');
    const joints: Bearing[] = g.userData.joints;
    let end = 0;
    for (const part of joints) {
      ok(part.from >= end && part.from < part.to && part.to <= pos.count && !(part.from%3 || part.to%3),
        t.type + ': whole faces on distinct pivots');
      ok([part.x, part.y, part.z].every(Number.isFinite), t.type + ': finite joint centre');
      end = part.to;
    }
    const moves = scenery && [2,4,8,9,10,11,12,14,16,17,19,20,22].includes(t.id);
    ok(joints.some(j => j.motion !== 'burn') === moves, t.type + ': moving assemblies only in the inspection rig');
    ok(joints.some(j => j.motion === 'burn') === (scenery && [1,2,3,4,5,7].includes(t.id)), t.type + ': drive lamps');
    let sea = 0;
    if (tris > worst) { worst = tris; worstId = t.id; }
    ok(tris > 40 && tris <= BUDGET, `${t.id} ${t.type}: ${tris} triangles (budget ${BUDGET})`);
    ok(!g.getAttribute('skinIndex'), `${t.id}: no skinning attributes (structs never bend)`);
    let bad = 0;
    for (let i = 0; i < pos.count; i++) {
      if (swatchAt(uv.getX(i)) === SW.sea) sea++;
      const v = [pos.getX(i), pos.getY(i), pos.getZ(i), nor.getX(i), nor.getY(i), nor.getZ(i), uv.getX(i), uv.getY(i), col.getX(i), col.getY(i), col.getZ(i)];
      if (!v.every(Number.isFinite)) { bad++; continue; }
      if (Math.abs(Math.hypot(v[3], v[4], v[5]) - 1) > 1e-3) bad++;
      if (v[6] < 0 || v[6] > 1 || v[7] < 0 || v[7] > 1) bad++;
      if (v[8] < 0 || v[9] < 0 || v[10] < 0 || v[8] > 1.01 || v[9] > 1.01 || v[10] > 1.01) bad++;
    }
    ok(!!sea === (scenery && t.possibleAmbit === 2), t.type + ': foam and water use the sea finish');
    ok(!bad, `${t.id} ${t.type}${scenery ? '' : ' (board)'}: ${bad} bad vertices`);
    const bb = g.boundingBox!;
    ok(bb.max.x - bb.min.x > 0.5 && bb.max.x - bb.min.x < 4 && bb.max.y > 0.1, `${t.id} ${t.type}: a sensible size`);
  }
  // Water is scenery: a ship without it has fewer triangles; nothing else changes.
  const withWater = hullGeometry(t.id, true)!.getAttribute('position').count, without = hullGeometry(t.id, false)!.getAttribute('position').count;
  const ship = t.possibleAmbit === 2;
  ok(ship ? without < withWater : without === withWater, `${t.id} ${t.type}: water is scenery only on ships (${withWater} → ${without})`);
}
ok(hullGeometry(1) === hullGeometry(1), 'hulls are built once and shared');
ok(hullGeometry(999) === null, 'an unknown type has no hull');

// Chat reactions: every :struct/<slug>: still names a type with a hull.
for (const slug of STRUCT_ART) ok(typeBySlug(slug) && RECIPES[typeBySlug(slug)], `:struct/${slug}: names a struct type`);
ok(Object.values(STRUCT_SLUG).length === new Set(Object.values(STRUCT_SLUG)).size, 'slugs are unique');

// Shatter draws only the cubes in flight (12 triangles each; the boards' ring of 7000 is 84k, which
// once blew the cert's triangle budget whenever a blast was in the air).
{
  // fx.ts sits on the engine, which reads the window at load: a bare stand-in is enough here.
  const g = globalThis as Record<string, unknown>;
  const noop = () => {};
  g.window ??= { addEventListener: noop, removeEventListener: noop, devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720, matchMedia: () => ({ matches: false, addEventListener: noop }) };
  const { Debris } = await import('../src/gfx/fx');
  const d = new Debris(7000);
  const pixels = Array.from({ length: 1500 }, (_, i) => ({ x: (i % 50) / 16, y: Math.floor(i / 50) / 16, z: 0, r: 200, g: 200, b: 200 }));
  const model = { pixels, depth: 1 } as unknown as HullModel;
  const blast = () => d.shatter(model, new THREE.Matrix4(), new THREE.Vector3(), 6, -10);
  const run = (s: number) => { for (let t = 0; t < s * 20; t++) d.update(0.05); };
  blast();
  ok(d.mesh.count > 500 && d.mesh.count < 1200, `one blast draws its own cubes, about one for two pixels (${d.mesh.count})`);
  run(1.5);
  ok(d.mesh.count <= 1200, `mid-flight it never grows (${d.mesh.count})`);
  run(4);
  ok(d.mesh.count === 0, `nothing flying, nothing drawn (${d.mesh.count})`);
  for (let k = 0; k < 10; k++) blast();
  ok(d.mesh.count === 7000, `blasts that wrap the ring draw it all while they fly (${d.mesh.count})`);
  run(5);
  blast();
  ok(d.mesh.count < 1200, `after the ring empties, the next blast starts short again (${d.mesh.count})`);
}

if (fails) { console.error(`hull: ${fails} failure(s)`); process.exit(1); }
console.log(`hull: all checks passed (${STRUCT_TYPES.length} types, worst ${worst} triangles: type ${worstId})`);
