import { GCodeBuilder } from '../../cam/gcode-builder';
import { GeometrySettings, useGeometry } from '../../cam/geometry';
import { bulgeOf, reversePolygon } from '../../cam/arcs';
import { inflatePaths } from '../../cam/kernel';
import { travelOrder } from '../../cam/travel-order';
import { CamPoint, CamPolygon, CamShape } from '../../cam/types';
import { orientContours } from './regions';

export type DovetailOptions = {
  /** The bit's diameter at its tip, its widest (mm). */
  toolSize: number;
  /** How far its side leans in from the tip (degrees). */
  angle: number;
  /** How tall its cutting head is: it cuts no deeper (mm). */
  headHeight: number;
  /**
   * `groove`: the bit runs along the shape's lines, cutting a slot that
   * widens with depth. `key`: it runs either side of them, leaving a key
   * that fits a groove cut along the same line by the same bit, as deep.
   */
  mode: 'groove' | 'key';
  /** How deep the tip runs (mm). */
  depth: number;
  /** Key: how much narrower than the groove it is, in all (mm). */
  play?: number;
  /** Cut it in this many passes, shallow to deep. */
  passes: number;
  direction: 'climb' | 'conventional';
  geometry?: GeometrySettings;
  /** Cut the lines in the order that keeps travel short (default on). */
  optimizeTravel?: boolean;
};

/**
 * A dovetail groove along the shape's lines, or the key that slides into
 * one. The bit is widest at its tip, narrowing by `tan(angle)` a side per mm
 * up: a groove `depth` deep is the tip's width at the bottom and narrower
 * at the top. A key's sides are the groove's walls the other way up (the
 * keyed board laid face down on the grooved one): with the bit's axis `s`
 * from the line either side, the key is `2 (s − r + depth · tan)` across
 * its top, which the groove's bottom (the tip's width, less the play) sets.
 * The bit plunges where each line starts: clear most of a groove with a
 * straight bit first.
 */
export async function routeDovetail(
  input: CamShape[],
  options: DovetailOptions,
): Promise<GCodeBuilder> {
  useGeometry(options.geometry);
  const builder = new GCodeBuilder();
  builder.sourceShapeId(input?.[0]?.sourceShapeId);

  const r = options.toolSize / 2;
  const tan = Math.tan((options.angle * Math.PI) / 180);
  const deepest = Math.min(options.depth, Math.max(0, options.headHeight));
  const lines = (input ?? []).flatMap((shape) => shape.polygons);
  if (!(r > 0) || !(deepest > 0) || !lines.length) {
    return builder;
  }

  let paths: CamPolygon[];
  if (options.mode === 'key') {
    const play = Math.max(0, options.play ?? 0);
    const spacing = 2 * r - deepest * tan - play / 2;
    if (!(spacing > r - deepest * tan)) {
      // The key would have no width left at its top.
      return builder;
    }
    // Round the lines at that distance: open ones with round ends, loops
    // on both sides.
    const open = lines.filter((l) => !l.close && l.vertices.length > 1);
    const closed = lines.filter((l) => l.close && l.vertices.length > 2);
    const around = [
      ...(open.length
        ? await inflatePaths(open, spacing, 'round', 'round')
        : []),
      ...(closed.length
        ? await inflatePaths(closed, spacing, 'round', 'joined')
        : []),
    ];
    // The key is on the cutter's right when climb milling.
    paths = orientContours(around, options.direction === 'climb');
  } else {
    paths = lines.filter((l) => l.vertices.length > 1);
  }

  const passes = Math.max(1, Math.round(options.passes));
  let at: CamPoint = { x: 0, y: 0 };
  for (let k = 1; k <= passes; k++) {
    const depth = (deepest * k) / passes;
    for (const path of inTravelOrder(paths, at, options.optimizeTravel)) {
      const points = path.vertices;
      builder.goToSafeHeight();
      builder.travelTo(points[0].x, points[0].y);
      builder.plunge(-depth);
      for (let i = 1; i < points.length; i++) {
        builder.arcTo(points[i].x, points[i].y, bulgeOf(points[i - 1]), -depth);
      }
      if (path.close) {
        builder.arcTo(
          points[0].x,
          points[0].y,
          bulgeOf(points[points.length - 1]),
          -depth,
        );
        at = points[0];
      } else {
        at = points[points.length - 1];
      }
    }
  }
  builder.goToSafeHeight();
  return builder;
}

/**
 * The paths in the order that keeps travel short: a loop from its best
 * point, a line from whichever end is nearer.
 */
function inTravelOrder(
  paths: CamPolygon[],
  from: CamPoint,
  optimize = true,
): CamPolygon[] {
  if (!optimize) return paths;
  return travelOrder(
    paths.map((p) =>
      p.close
        ? { starts: p.vertices }
        : {
            starts: [p.vertices[0], p.vertices[p.vertices.length - 1]],
            end: (start: number) =>
              start ? p.vertices[0] : p.vertices[p.vertices.length - 1],
          },
    ),
    from,
  ).map(({ index, start }) => {
    const p = paths[index];
    if (p.close) {
      return {
        ...p,
        vertices: [...p.vertices.slice(start), ...p.vertices.slice(0, start)],
      };
    }
    return start ? reversePolygon(p) : p;
  });
}
