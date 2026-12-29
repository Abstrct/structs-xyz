import type { BufferAttribute, InstancedMesh } from 'three';

/** Upload a fully rewritten interval of vertices or instances. A culled
 * mesh can miss a render, so replace any pending range before queuing it. */
export function uploadRange(attribute:BufferAttribute,from:number,to:number) {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(from*attribute.itemSize,(to-from)*attribute.itemSize);
  attribute.needsUpdate=true;
}

/** Each effect rebuilds its active prefix. Unused capacity never draws. */
export function uploadInstances(mesh:InstancedMesh) {
  if (mesh.count) {
    uploadRange(mesh.instanceMatrix,0,mesh.count);
    uploadRange(mesh.instanceColor!,0,mesh.count);
  }
}
