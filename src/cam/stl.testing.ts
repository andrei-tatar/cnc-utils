/**
 * STLs for specs (shared by several: kept out of the spec files, as a spec
 * imported by another would be loaded once for both and lose its tests).
 */

/** A binary STL of `triangles` (nine numbers each). */
export function binaryStl(triangles: number[]): ArrayBuffer {
  const count = triangles.length / 9;
  const buffer = new ArrayBuffer(84 + count * 50);
  const view = new DataView(buffer);
  view.setUint32(80, count, true);
  for (let t = 0; t < count; t++) {
    for (let k = 0; k < 9; k++) {
      view.setFloat32(84 + t * 50 + 12 + k * 4, triangles[t * 9 + k], true);
    }
  }
  return buffer;
}

/** A square pyramid 20 × 20, 10 high, its base on Z 0 (sides only). */
export const PYRAMID = [
  [0, 0, 0, 20, 0, 0],
  [20, 0, 0, 20, 20, 0],
  [20, 20, 0, 0, 20, 0],
  [0, 20, 0, 0, 0, 0],
].flatMap((edge) => [...edge, 10, 10, 10]);
