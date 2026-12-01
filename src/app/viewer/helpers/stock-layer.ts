import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  EdgesGeometry,
  Group,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Vector3,
  type Color,
} from 'three';
import { rotaryOf } from '../../../cam/rotary';
import { axisHolders } from '../../../cam/rotary-clearance';
import type { StockOptions } from '../../../cam/stock';

/**
 * The stock in the preview: a box from its top (Z0 of the design) down, or
 * on a rotary axis the blank round it (a cylinder see-through, with its
 * surface unrolled flat on Z0), the axis, and the chuck and tailstock
 * holding it. `update` draws it again; `setColors` follows the theme.
 */
export class StockLayer {
  readonly group = new Group();

  private readonly stockEdges = new LineBasicMaterial({
    transparent: true,
    opacity: 0.7,
  });
  private readonly stockTop = new MeshBasicMaterial({
    transparent: true,
    opacity: 0.06,
    depthWrite: false,
  });
  private readonly stockSkin = new MeshBasicMaterial({
    transparent: true,
    opacity: 0.06,
    depthWrite: false,
    side: DoubleSide,
  });
  private readonly rotaryAxis = new LineDashedMaterial({
    dashSize: 4,
    gapSize: 3,
  });
  // The chuck and tailstock holding a blank on a rotary axis (what moves
  // are checked against): see-through, in the clamps' colour.
  private readonly holderEdges = new LineBasicMaterial({
    transparent: true,
    opacity: 0.8,
  });
  private readonly holderFaces = new MeshBasicMaterial({
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
    side: DoubleSide,
  });

  /** Draws `stock` (nothing without one, or with it turned off). */
  update(stock: StockOptions | null) {
    this.group.children.forEach((child) => {
      (child as Mesh).geometry.dispose();
    });
    this.group.clear();
    if (stock?.enabled) {
      const { width, height, thickness, x, y } = stock;
      const rotary = rotaryOf(stock);
      if (rotary?.round) {
        // A round blank: its ends and four lines along it, see-through.
        const length = rotary.along === 'x' ? width : height;
        const r = rotary.halfThickness;
        const outline = cylinderOutline(r, length);
        const skin = new CylinderGeometry(r, r, length, 64, 1, true);
        for (const geometry of [outline, skin]) {
          if (rotary.along === 'x') geometry.rotateZ(-Math.PI / 2);
          geometry.translate(x + width / 2, y + height / 2, -thickness / 2);
        }
        this.group.add(
          new LineSegments(outline, this.stockEdges),
          new Mesh(skin, this.stockSkin),
        );
        // Its surface unrolled, flat on Z0: where wrapped operations'
        // shapes are drawn (the axis line down its middle).
        const half = Math.PI * r;
        const [a0, a1] = [rotary.across - half, rotary.across + half];
        const corners =
          rotary.along === 'x'
            ? [
                [x, a0],
                [x + width, a0],
                [x + width, a1],
                [x, a1],
              ]
            : [
                [a0, y],
                [a1, y],
                [a1, y + height],
                [a0, y + height],
              ];
        const unrolled = new Line(
          new BufferGeometry().setFromPoints(
            [...corners, corners[0]].map(([px, py]) => new Vector3(px, py, 0)),
          ),
          this.rotaryAxis,
        );
        unrolled.computeLineDistances();
        this.group.add(unrolled);
      } else {
        const box = new BoxGeometry(width, height, thickness);
        box.translate(x + width / 2, y + height / 2, -thickness / 2);
        const edges = new LineSegments(new EdgesGeometry(box), this.stockEdges);
        box.dispose();
        const top = new PlaneGeometry(width, height);
        top.translate(x + width / 2, y + height / 2, 0);
        this.group.add(edges, new Mesh(top, this.stockTop));
      }
      // The rotary axis it's held on, a little past either end.
      if (rotary) {
        const z = -rotary.halfThickness;
        const reach = 10;
        const ends =
          rotary.along === 'x'
            ? [
                new Vector3(x - reach, rotary.across, z),
                new Vector3(x + width + reach, rotary.across, z),
              ]
            : [
                new Vector3(rotary.across, y - reach, z),
                new Vector3(rotary.across, y + height + reach, z),
              ];
        const axis = new Line(
          new BufferGeometry().setFromPoints(ends),
          this.rotaryAxis,
        );
        axis.computeLineDistances();
        this.group.add(axis);
        // What holds it, drawn as the checks see it: a cylinder round
        // the axis (one that goes on forever drawn `HOLDER_SHOWN` long).
        const start = rotary.along === 'x' ? x : y;
        const end = start + (rotary.along === 'x' ? width : height);
        for (const holder of axisHolders(stock)) {
          const from = Number.isFinite(holder.from)
            ? holder.from
            : start - HOLDER_SHOWN;
          const to = Number.isFinite(holder.to)
            ? holder.to
            : end + HOLDER_SHOWN;
          const length = to - from;
          if (!(length > 0)) continue;
          const outline = cylinderOutline(holder.radius, length);
          const skin = new CylinderGeometry(
            holder.radius,
            holder.radius,
            length,
            48,
          );
          const middle = (from + to) / 2;
          for (const geometry of [outline, skin]) {
            if (rotary.along === 'x') {
              geometry.rotateZ(-Math.PI / 2);
              geometry.translate(middle, rotary.across, z);
            } else {
              geometry.translate(rotary.across, middle, z);
            }
          }
          this.group.add(
            new LineSegments(outline, this.holderEdges),
            new Mesh(skin, this.holderFaces),
          );
        }
      }
    }
  }

  /** The stock's colour, and the clamps' for what holds it. */
  setColors(stock: Color, clamp: Color) {
    for (const material of [
      this.stockEdges,
      this.stockTop,
      this.stockSkin,
      this.rotaryAxis,
    ]) {
      material.color.copy(stock);
    }
    this.holderEdges.color.copy(clamp);
    this.holderFaces.color.copy(clamp);
  }

  dispose() {
    this.update(null);
    for (const material of [
      this.stockEdges,
      this.stockTop,
      this.stockSkin,
      this.rotaryAxis,
      this.holderEdges,
      this.holderFaces,
    ]) {
      material.dispose();
    }
  }
}

/** How far past the stock a chuck or tailstock is drawn (mm). */
const HOLDER_SHOWN = 40;

function cylinderOutline(radius: number, length: number): BufferGeometry {
  const points: Vector3[] = [];
  const segments = 64;
  for (const y of [-length / 2, length / 2]) {
    for (let k = 0; k < segments; k++) {
      const a = (k / segments) * 2 * Math.PI;
      const b = ((k + 1) / segments) * 2 * Math.PI;
      points.push(
        new Vector3(radius * Math.cos(a), y, radius * Math.sin(a)),
        new Vector3(radius * Math.cos(b), y, radius * Math.sin(b)),
      );
    }
  }
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * 2 * Math.PI;
    const [cx, cz] = [radius * Math.cos(a), radius * Math.sin(a)];
    points.push(
      new Vector3(cx, -length / 2, cz),
      new Vector3(cx, length / 2, cz),
    );
  }
  return new BufferGeometry().setFromPoints(points);
}
