import type {
  ClearanceProblem,
  ClearanceReport,
  ClearanceTool,
} from './clearance';
import {
  distanceToAxis,
  operationPointOnBlank,
  Rotary,
  rotaryTop,
  wrappedPointOnBlank,
  wrapRadius,
} from './rotary';
import {
  blankHeightmap,
  Heightmap,
  SimulatedStock,
  sweep,
  toolProfile,
} from './simulate';
import {
  frameBlock,
  frameKey,
  materialField,
  sweepWrapped,
  unrolledBlock,
} from './simulate-rotary';
import type { StockOptions } from './stock';
import type { CamPath, CamPoint3 } from './types';

/**
 * What holds a blank on a rotary axis, as far as the bit can hit it: a
 * cylinder round the axis from `from` to `to` along it (either may be
 * infinite: the chuck's body and the axis' housing go on past it).
 */
export type AxisHolder = {
  kind: 'chuck' | 'tailstock';
  from: number;
  to: number;
  radius: number;
};

/** Material this little in front of the bit doesn't count (mm). */
const TOLERANCE = 0.1;
/** Moves are looked at about this often for the chuck (mm). */
const HOLDER_STEP = 1;
/** Directions round the bit's end that rapids are looked at in. */
const RING = 6;
/**
 * The shank and the collet nut are looked at about this often along a cut
 * (mm), and what's above them this finely (mm across, mm up).
 */
const BIT_STEP = 2;
const SHANK_SPACING = 1;
const NUT_SPACING = 2.5;
const SHANK_RISE = 0.5;
const NUT_RISE = 1;

/**
 * The chuck and tailstock a blank on a rotary axis is held by, where the
 * stock says (none it doesn't give a size for): the chuck at the end of the
 * stock along the axis that `chuckEnd` says, its jaws `chuckGrip` onto it,
 * and the tailstock at the other end.
 */
export function axisHolders(stock: StockOptions): AxisHolder[] {
  if (!stock.enabled || stock.mount !== 'rotary') return [];
  const alongX = stock.rotaryAlong !== 'y';
  const start = alongX ? stock.x : stock.y;
  const end = start + (alongX ? stock.width : stock.height);
  const atEnd = stock.chuckEnd === 'end';
  const grip = Math.max(0, stock.chuckGrip ?? 0);
  const holders: AxisHolder[] = [];
  if ((stock.chuckDiameter ?? 0) > 0) {
    holders.push({
      kind: 'chuck',
      ...(atEnd
        ? { from: end - grip, to: Infinity }
        : { from: -Infinity, to: start + grip }),
      radius: stock.chuckDiameter! / 2,
    });
  }
  if ((stock.tailstockDiameter ?? 0) > 0) {
    holders.push({
      kind: 'tailstock',
      ...(atEnd ? { from: -Infinity, to: start } : { from: end, to: Infinity }),
      radius: stock.tailstockDiameter! / 2,
    });
  }
  return holders;
}

/**
 * Runs a job cut from more than one side — the stock turned on a rotary
 * axis, or the board turned over (`rotary`: `flipAxis`) — in order over
 * the blank (`stock`, at 0°), cutting as it goes in each angle's frame
 * (see `rotaryHeightmap`), and finds rapids into material no cut has
 * cleared yet, whichever angle cut it, moves of the bit into what holds
 * the blank (`holders`), and, as it cuts, material left above its flutes
 * (the shank would rub) and under its collet nut (`holderDiameter` across,
 * the tool's `stickout` above the tip) — the bit standing in its own frame,
 * or pointing at the axis when wrapped. The bit's end is looked at at its
 * tip and round its edge; wrapped, at its tip.
 */
export function checkRotaryClearances(
  paths: CamPath[],
  tools: Record<string, ClearanceTool>,
  rotary: Rotary,
  stock: SimulatedStock,
  holders: AxisHolder[],
  maxCells = 250_000,
  holderDiameter = 0,
): ClearanceReport {
  // A heightmap for each angle cut at, all blank to start with.
  const keys = [
    ...new Set(paths.filter((p) => p.type === 'carve').map(frameKey)),
  ];
  const perFrame = Math.max(
    20_000,
    Math.floor(maxCells / Math.max(1, keys.length)),
  );
  const maps = new Map<string, Heightmap>();
  const all: { angle: number; wrapped?: true; map: Heightmap }[] = [];
  for (const key of keys) {
    const path = paths.find((p) => p.type === 'carve' && frameKey(p) === key)!;
    const angle = path.rotation ?? 0;
    const map = blankHeightmap(
      path.wrapped
        ? unrolledBlock(rotary, stock)
        : frameBlock(rotary, stock, angle),
      perFrame,
    );
    maps.set(key, map);
    all.push({ angle, ...(path.wrapped ? { wrapped: true } : {}), map });
  }
  const { inside } = materialField(all, rotary, stock);
  const outermost = wrapRadius(rotary);
  const cell = Math.min(...all.map((m) => m.map.cell), 1);

  const found = new Map<string, ClearanceProblem>();
  const note = (
    operationId: string,
    kind: ClearanceProblem['kind'],
    depth: number,
    at: CamPoint3,
  ) => {
    const key = `${operationId}|${kind}`;
    const known = found.get(key);
    if (!known) {
      found.set(key, { operationId, kind, depth, at, count: 1 });
      return;
    }
    known.count++;
    if (depth > known.depth) {
      known.depth = depth;
      known.at = at;
    }
  };

  /** A point of `path` (its frame) on the blank. */
  const onBlank = (path: CamPath, p: CamPoint3) =>
    path.wrapped
      ? wrappedPointOnBlank(rotary, path.rotation ?? 0, p)
      : operationPointOnBlank(rotary, path.rotation ?? 0, p);

  /** How far into the material a point of `path` is (≤ 0: clear). */
  const depthAt = (path: CamPath, p: CamPoint3) => {
    const q = onBlank(path, p);
    if (distanceToAxis(rotary, q) > outermost + TOLERANCE) return -Infinity;
    return inside(q.x, q.y, q.z);
  };

  /**
   * How high material stands in a cylinder `radius` round the bit at `p`
   * (of `path`), from `start` above its tip up: how far above `start` it
   * reaches, at most (negative: none). Looked at down columns `spacing`
   * apart, `rise` at a time from where the cylinder leaves the circle the
   * blank turns in.
   */
  const materialAbove = (
    path: CamPath,
    p: CamPoint3,
    start: number,
    radius: number,
    spacing: number,
    rise: number,
  ) => {
    const bit = bitOnBlank(rotary, p, (q) => onBlank(path, q));
    // Where the bit's axis is from the rotary axis: `w` up it, `s` across.
    const { w, s } = bit;
    const side = Math.max(0, Math.abs(s) - radius);
    // Nowhere in the cylinder is within the blank's circle.
    if (side >= outermost) return -Infinity;
    const base = w + start;
    if (base >= 0 && Math.hypot(side, base) >= outermost - TOLERANCE) {
      return -Infinity;
    }
    const top = -w + Math.sqrt(outermost * outermost - side * side);
    let worst = -Infinity;
    for (const [a, b] of disc(radius, spacing)) {
      // From the top down: the first material met is the highest.
      // Only higher than found already in another column.
      const floor = start + Math.max(0, worst);
      for (let h = top; h > floor; h -= rise) {
        const q = bit.at(h, a, b);
        if (inside(q.x, q.y, q.z) > TOLERANCE) {
          // Narrowed down between this step and the one above it.
          let low = h;
          let high = h + rise;
          for (let k = 0; k < 4; k++) {
            const mid = (low + high) / 2;
            const m = bit.at(mid, a, b);
            if (inside(m.x, m.y, m.z) > TOLERANCE) low = mid;
            else high = mid;
          }
          worst = Math.max(worst, low - start);
          break;
        }
      }
    }
    return worst;
  };
  const shankChecked = new Set<string>();

  for (const path of paths) {
    const id = path.sourceOperationId ?? '';
    const tool = tools[id];
    const r = tool && tool.diameter > 0 ? tool.diameter / 2 : 0;
    const points = path.points;

    for (const holder of holders) {
      const hit = intoHolder(path, rotary, holder, r);
      if (hit) note(id, holder.kind, hit.depth, hit.at);
    }

    if (path.type === 'travel') {
      // Kept in from its edge: the walls it cut are there, and the
      // heightmaps are read between their cells (one more than cutting
      // measured).
      const reach = Math.max(0, r - 2.5 * cell);
      const shape = tool && r > 0 ? toolProfile(tool) : () => 0;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        const steps = Math.max(
          1,
          Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / cell),
        );
        let worst: { depth: number; at: CamPoint3 } | null = null;
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          const at = {
            x: a.x + (b.x - a.x) * t,
            y: a.y + (b.y - a.y) * t,
            z: a.z + (b.z - a.z) * t,
          };
          let depth = depthAt(path, at);
          if (!path.wrapped && reach > 0) {
            const up = shape(reach);
            for (let j = 0; j < RING; j++) {
              const angle = (2 * Math.PI * j) / RING;
              depth = Math.max(
                depth,
                depthAt(path, {
                  x: at.x + reach * Math.cos(angle),
                  y: at.y + reach * Math.sin(angle),
                  z: at.z + up,
                }),
              );
            }
          }
          if (depth > TOLERANCE && (!worst || depth > worst.depth)) {
            worst = { depth, at };
          }
        }
        if (worst) note(id, 'rapid', worst.depth, worst.at);
      }
      continue;
    }

    // Cutting: the material it takes away, in its own frame.
    const map = maps.get(frameKey(path));
    if (!map || !tool || !(r > 0)) continue;
    const profile = toolProfile(tool);
    const flutes =
      tool.fluteLength && tool.fluteLength > 0 ? tool.fluteLength : 0;
    const stickout =
      tool.stickout && tool.stickout > 0 && holderDiameter > 0
        ? tool.stickout
        : 0;
    if (flutes) shankChecked.add(id);
    let since = Infinity;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (i > 0) {
        const q = points[i - 1];
        since += Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
      }
      // Before this move cuts: what's there above the bit.
      if ((flutes || stickout) && since >= BIT_STEP) {
        since = 0;
        // Down a plunge the shank follows the flutes into what they cut.
        if (flutes && !plunged(points, i)) {
          const above = materialAbove(
            path,
            p,
            flutes,
            Math.max(0, r - 2.5 * cell),
            SHANK_SPACING,
            SHANK_RISE,
          );
          if (above > TOLERANCE) note(id, 'shank', above, p);
        }
        if (stickout) {
          const above = materialAbove(
            path,
            p,
            stickout,
            holderDiameter / 2,
            NUT_SPACING,
            NUT_RISE,
          );
          if (above > TOLERANCE) note(id, 'holder', above, p);
        }
      }
      if (i === 0) continue;
      if (path.wrapped) {
        sweepWrapped(map, points[i - 1], points[i], r, profile, rotary);
      } else {
        sweep(map, points[i - 1], points[i], r, profile);
      }
    }
  }
  return { problems: [...found.values()], shankChecked: [...shankChecked] };
}

/**
 * The bit standing at `p` (a path's point; `toBlank` takes its frame to
 * the blank): where its axis is from the rotary axis — `w` up the bit (from
 * level with the axis), `s` across both — and `at(h, a, b)`, the point `h`
 * up the bit from its tip, `a` along the rotary axis and `b` across both.
 * The bit's up is square to the rotary axis whatever the frame (an angle
 * turned to, or wrapped: pointing at the axis).
 */
export function bitOnBlank(
  rotary: Rotary,
  p: CamPoint3,
  toBlank: (q: CamPoint3) => CamPoint3,
) {
  const tip = toBlank(p);
  const above = toBlank({ ...p, z: p.z + 1 });
  const alongX = rotary.along === 'x';
  // In the plane across the axis: (across, Z) from the axis.
  const u = [
    (alongX ? tip.y : tip.x) - rotary.across,
    tip.z + rotary.halfThickness,
  ];
  let up = [
    (alongX ? above.y : above.x) - (alongX ? tip.y : tip.x),
    above.z - tip.z,
  ];
  const length = Math.hypot(up[0], up[1]) || 1;
  up = [up[0] / length, up[1] / length];
  // Square to it, in that plane.
  const cross = [-up[1], up[0]];
  const w = u[0] * up[0] + u[1] * up[1];
  const s = u[0] * cross[0] + u[1] * cross[1];
  return {
    w,
    s,
    at(h: number, a: number, b: number): CamPoint3 {
      const acrossBy = up[0] * h + cross[0] * b;
      const zBy = up[1] * h + cross[1] * b;
      return alongX
        ? { x: tip.x + a, y: tip.y + acrossBy, z: tip.z + zBy }
        : { x: tip.x + acrossBy, y: tip.y + a, z: tip.z + zBy };
    },
  };
}

/**
 * Points of a disc `radius` round its centre, about `spacing` apart:
 * the centre, then rings out to its edge.
 */
function disc(radius: number, spacing: number): [number, number][] {
  const points: [number, number][] = [[0, 0]];
  const rings = Math.ceil(radius / spacing);
  for (let k = 1; k <= rings; k++) {
    const ring = (radius * k) / rings;
    const count = Math.max(6, Math.ceil((2 * Math.PI * ring) / spacing));
    for (let j = 0; j < count; j++) {
      const angle = (2 * Math.PI * j) / count;
      points.push([ring * Math.cos(angle), ring * Math.sin(angle)]);
    }
  }
  return points;
}

/**
 * How far the bit (`r` its radius; up from its tip as it stands in the
 * path's frame, or pointing at the axis when wrapped) goes into `holder`
 * along `path`, at worst, and where; null when it stays clear.
 */
function intoHolder(
  path: CamPath,
  rotary: Rotary,
  holder: AxisHolder,
  r: number,
): { depth: number; at: CamPoint3 } | null {
  const alongX = rotary.along === 'x';
  // The axis, in the path's frame: Z from the top as turned is that far
  // above it (for a turn, drawn on the blank at 0°, its top then).
  const axisZ = path.wrapped ? 0 : -rotaryTop(rotary, path.rotation ?? 0);
  const radius = wrapRadius(rotary);
  let worst: { depth: number; at: CamPoint3 } | null = null;
  const look = (p: CamPoint3) => {
    const along = alongX ? p.x : p.y;
    if (along < holder.from - r || along > holder.to + r) return;
    let distance: number;
    if (path.wrapped) {
      // Over the axis, Z below the wrap circle.
      distance = radius + p.z;
    } else {
      const side = Math.abs((alongX ? p.y : p.x) - rotary.across);
      // The bit stands up from its tip: nearest the axis level with it, or
      // at its tip when that's above it.
      const out = Math.max(0, side - r);
      distance = p.z <= axisZ ? out : Math.hypot(out, p.z - axisZ);
    }
    const depth = holder.radius - distance;
    if (depth > TOLERANCE && (!worst || depth > worst.depth)) {
      worst = { depth, at: p };
    }
  };
  const points = path.points;
  if (points.length === 1) look(points[0]);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const steps = Math.max(
      1,
      Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / HOLDER_STEP),
    );
    for (let k = i === 1 ? 0 : 1; k <= steps; k++) {
      const t = k / steps;
      look({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
      });
    }
  }
  return worst;
}

/**
 * Whether `points[i]` is reached going down more than sideways (a plunge,
 * a steep ramp): the flutes went ahead of the shank all the way.
 */
export function plunged(points: CamPoint3[], i: number): boolean {
  if (i === 0) return false;
  const a = points[i - 1];
  const b = points[i];
  return a.z - b.z > Math.hypot(b.x - a.x, b.y - a.y);
}
