import { BufferGeometry, Float32BufferAttribute } from 'three';

/** Two fixed pieces of the spinning Concourse mark. Each profile is clockwise,
 * in logo coordinates relative to its centre. The second ring is the baked
 * 0.2 bevel, so the app needs no general polygon extrusion or triangulation. */
const profiles = {
  hull: {
    depth: 1.2,
    face: [[-5.5, 4.5], [2, 4.5], [5.5, 0], [2, -4.5], [-5.5, -4.5], [-2, 0]],
    rim: [[-5.7540817, 4.6242676], [2.0978167, 4.7], [5.753372, 0],
      [2.0978167, -4.7], [-5.7540817, -4.6242676], [-2.2533724, 0]],
    triangles: [[5, 0, 1], [3, 4, 5], [1, 2, 3], [3, 5, 1]],
  },
  cut: {
    depth: 1.8,
    face: [[-2, 0], [-4.2, 2.8], [0.1, 2.8], [2.3, 0], [0.1, -2.8], [-4.2, -2.8]],
    // Retain even the tip's near-zero y to match the extrusion's Float32 normals.
    rim: [[-2.25435, 0], [-4.454387, 2.9236412], [0.19720705, 3],
      [2.55435, 8.881784e-17], [0.19720705, -3], [-4.454387, -2.9236412]],
    triangles: [[4, 5, 0], [2, 3, 4], [0, 1, 2], [2, 4, 0]],
  },
};

export function chevron(part: keyof typeof profiles): BufferGeometry {
  const { face, rim, depth, triangles } = profiles[part];
  const rings = [face, rim, rim, face];
  const z = [-0.25, 0, depth, depth + 0.25];
  const positions: number[] = [], uv: number[] = [];
  const vertex = (ring: number, corner: number, axis?: number) => {
    const point = rings[ring][corner];
    positions.push(point[0], point[1], z[ring]);
    if (axis === undefined) uv.push(point[0], point[1]);
    else uv.push(point[axis], 1 - z[ring]);
  };

  // The caps face opposite directions. Split edges keep each facet's normal flat.
  for (const [a, b, c] of triangles) { vertex(0, a); vertex(0, b); vertex(0, c); }
  for (const [a, b, c] of triangles) { vertex(3, c); vertex(3, b); vertex(3, a); }
  const caps = positions.length / 3;
  for (let a = face.length - 1; a >= 0; a--) {
    const b = (a + face.length - 1) % face.length;
    const axis = face[a][1] === face[b][1] ? 0 : 1;
    for (let r = 0; r < 3; r++) {
      vertex(r, a, axis); vertex(r, b, axis); vertex(r + 1, a, axis);
      vertex(r, b, axis); vertex(r + 1, b, axis); vertex(r + 1, a, axis);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.addGroup(0, caps, 0);
  geometry.addGroup(caps, positions.length / 3 - caps, 1);
  geometry.computeVertexNormals();
  return geometry;
}
