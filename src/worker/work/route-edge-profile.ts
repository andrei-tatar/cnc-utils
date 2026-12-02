import { GCodeBuilder } from '../../cam/gcode-builder';
import { GeometrySettings, useGeometry } from '../../cam/geometry';
import { enterCut } from '../../cam/ramp';
import { travelOrder } from '../../cam/travel-order';
import { CamPoint, CamPolygon, CamShape } from '../../cam/types';
import { bulgeOf } from '../../cam/arcs';
import { inflate, orientContours, shapeRegion } from './regions';

export type EdgeProfileOptions = {
  /** The bit's widest diameter (mm). */
  toolSize: number;
  /** The radius of its round (roundover) or hollow (cove bit), mm. */
  radius: number;
  /**
   * `part`: the shape is the material, shape its outline and holes.
   * `hole`: the shape is cut away (a pocket or hole), shape its rim.
   */
  edges: 'part' | 'hole';
  /**
   * How deep the tip runs below the top (mm): the radius for a whole
   * quarter circle (not set or 0), less for part of one.
   */
  depth?: number | null;
  /** Cut it in this many passes, shallow to deep. */
  passes: number;
  direction: 'climb' | 'conventional';
  rampAngle?: number | null;
  geometry?: GeometrySettings;
  /** Cut the loops in the order that keeps travel short (default on). */
  optimizeTravel?: boolean;
};

/**
 * A roundover or cove along the shape's edges. Both bits have a flat tip
 * (the diameter less twice the radius) with a quarter circle above it: run
 * with the tip's edge on the shape's edge and the tip the radius deep, a
 * roundover's quarter circle (its centre in the material) rounds the edge
 * over, a cove bit's (its centre outside) hollows it, meeting the top a
 * radius in. Each pass runs on that same line, deeper.
 */
export async function routeEdgeProfile(
  input: CamShape[],
  options: EdgeProfileOptions,
): Promise<GCodeBuilder> {
  useGeometry(options.geometry);
  const builder = new GCodeBuilder();
  builder.sourceShapeId(input?.[0]?.sourceShapeId);

  const r = options.toolSize / 2;
  const radius = Math.min(Math.max(0, options.radius), r);
  const deepest = options.depth && options.depth > 0 ? options.depth : radius;
  if (!(r > 0) || !(radius > 0) || !(deepest > 0)) {
    return builder;
  }
  const region = await shapeRegion(input);
  if (!region.length) {
    return builder;
  }
  // The tip's edge on the shape's edge: its axis the tip's radius away.
  const outward = options.edges === 'part' ? 1 : -1;
  const path = await inflate(region, outward * (r - radius));
  if (!path.length) {
    return builder;
  }
  // The material is on the cutter's right when climb milling.
  const materialOnRight = options.direction === 'climb';
  const loops = orientContours(path, materialOnRight === (outward === 1));
  const passes = Math.max(1, Math.round(options.passes));

  let at: CamPoint = { x: 0, y: 0 };
  for (let k = 1; k <= passes; k++) {
    const depth = (deepest * k) / passes;
    const ordered =
      options.optimizeTravel === false
        ? loops.map((l) => l.vertices)
        : loopsInTravelOrder(loops, at);
    for (const loop of ordered) {
      builder.goToSafeHeight();
      const points = enterCut(
        builder,
        loop,
        true,
        0,
        -depth,
        options.rampAngle ?? null,
        options.toolSize,
      );
      for (let i = 1; i < points.length; i++) {
        builder.arcTo(points[i].x, points[i].y, bulgeOf(points[i - 1]), -depth);
      }
      builder.arcTo(
        points[0].x,
        points[0].y,
        bulgeOf(points[points.length - 1]),
        -depth,
      );
      at = points[0];
    }
  }
  builder.goToSafeHeight();
  return builder;
}

/** The loops in the order that keeps travel short, each from its best start. */
function loopsInTravelOrder(loops: CamPolygon[], from: CamPoint) {
  return travelOrder(
    loops.map(({ vertices }) => ({ starts: vertices })),
    from,
  ).map(({ index, start }) => [
    ...loops[index].vertices.slice(start),
    ...loops[index].vertices.slice(0, start),
  ]);
}
