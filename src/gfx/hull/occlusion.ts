import type { BufferGeometry } from 'three';

// Splat the skin into a small occupancy grid once, in recipe space. A short
// cone just outside each vertex sees how much nearby machinery hides the
// sky. Stored in the paint, so the effect stays attached to a turning ship.
// Each unfinished hull owns its scratch grid. A foreground build can
// finish between two lighting passes without changing the shadows.
const N = 42, plane = N * N;
export function* shadeParts(g: BufferGeometry) {
  const grid = new Uint8Array(plane * N);
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), c = g.getAttribute('color');
  const { min, max } = g.boundingBox!;
  const k = (N - 7) / Math.max(max.x-min.x, max.y-min.y, max.z-min.z);
  const x0 = 3.5 - min.x*k, y0 = 3.5 - min.y*k, z0 = 3.5 - min.z*k;
  for (let i = 0; i < p.count; i += 3) {
    const x = p.getX(i)*k, y = p.getY(i)*k, z = p.getZ(i)*k;
    const ax = p.getX(i+1)*k-x, ay = p.getY(i+1)*k-y, az = p.getZ(i+1)*k-z;
    const bx = p.getX(i+2)*k-x, by = p.getY(i+2)*k-y, bz = p.getZ(i+2)*k-z;
    const steps = Math.ceil(Math.sqrt(Math.max(ax*ax+ay*ay+az*az,bx*bx+by*by+bz*bz))*1.4);
    for (let j = 0; j <= steps; j++) for (let l = 0; l <= steps-j; l++) {
      const u = j/steps, v = l/steps;
      grid[Math.floor(x+x0+ax*u+bx*v) + N*Math.floor(y+y0+ay*u+by*v) + plane*Math.floor(z+z0+az*u+bz*v)] = 1;
    }
  }
  for (let i = 0; i < p.count; i++) {
    if (i%384 === 0) yield;
    const x = p.getX(i)*k+x0, y = p.getY(i)*k+y0, z = p.getZ(i)*k+z0;
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
    let covered = 0;
    for (let a=ix-2; a<=ix+2; a++) for (let b=iy-2; b<=iy+2; b++) for (let d=iz-2; d<=iz+2; d++) {
      if (!grid[a + N*b + plane*d]) continue;
      const vx=a+.5-x, vy=b+.5-y, vz=d+.5-z;
      const h = vx*nx + vy*ny + vz*nz;
      if (h > .74) covered += (h-.74) / (vx*vx+vy*vy+vz*vz);
    }
    const ao = .4 + .6 / (1 + covered*.48);
    const light = ao * (.79+.21*(p.getY(i)-min.y)/(max.y-min.y));
    c.setXYZ(i, c.getX(i)*light, c.getY(i)*light, c.getZ(i)*(.12+.88*light));
  }
  return g;
}
