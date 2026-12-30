import {
  DEFAULT_MACHINE,
  machineById,
  machineSpecs,
  type MachineSpecs,
} from './feeds-speeds';
import { usableCurveTolerance } from './geometry';
import type { Rotary } from './rotary';

/** A corner, the middle of a side, or the middle of a box. */
export type BoxAnchor =
  `${'xmin' | 'xmax' | 'xcenter'}-${'ymin' | 'ymax' | 'ycenter'}`;

export type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** Where `anchor` is on `box`. */
export function anchorPoint(
  anchor: BoxAnchor,
  box: Box,
): { x: number; y: number } {
  const [ax, ay] = anchor.split('-').map((v) => v.substring(1));
  const at = (min: number, max: number, type: string) =>
    type === 'min' ? min : type === 'max' ? max : (min + max) / 2;
  return { x: at(box.minX, box.maxX, ax), y: at(box.minY, box.maxY, ay) };
}

export type ControllerId = 'generic' | 'fluidnc' | 'grbl' | 'linuxcnc';

/** What a controller takes of the G-code the app can write. */
export type Controller = {
  id: ControllerId;
  name: string;
  /** Runs canned drilling cycles (G81 / G82 / G83 / G73, G98, G80). */
  cannedCycles: boolean;
};

/**
 * The controllers the G-code can be written for. `generic` writes what's
 * asked for, as before there was a choice (a job check warns of canned
 * cycles).
 */
export const CONTROLLERS: readonly Controller[] = [
  { id: 'generic', name: 'other / not said', cannedCycles: true },
  // Neither parses G81–G83 (an unsupported command: the job stops).
  { id: 'fluidnc', name: 'FluidNC', cannedCycles: false },
  {
    id: 'grbl',
    name: 'grbl (and grblHAL without cycles)',
    cannedCycles: false,
  },
  { id: 'linuxcnc', name: 'LinuxCNC', cannedCycles: true },
];

/** The controller `options` are written for (`generic` when unknown). */
export function controllerOf(
  options: Pick<GcodeOptions, 'controller'> | null | undefined,
): Controller {
  return (
    CONTROLLERS.find((c) => c.id === options?.controller) ?? CONTROLLERS[0]
  );
}

/** Project-wide settings for the generated G-code. */
export type GcodeOptions = {
  /**
   * The machine the job runs on (an id in `MACHINES`, or `CUSTOM_MACHINE`):
   * what feeds and speeds are worked out for, and whose collet nut is
   * checked against the material. Read it with `machineOf`.
   */
  machine: string;
  /**
   * What the machine can do: set by hand for `CUSTOM_MACHINE`, else the
   * picked machine's (the editor shows them, read-only).
   */
  machineSpecs?: Partial<MachineSpecs>;
  /**
   * The controller running the G-code (an id in `CONTROLLERS`): what it
   * doesn't take is written another way (canned cycles as plain moves).
   * Not a routing input: only the writing out follows it.
   */
  controller: ControllerId;
  /** Height for rapid moves and tool changes, in mm above the stock. */
  safetyHeight: number;
  /** Default cutting feed rate (mm/min), for tools without their own. */
  carveFeedRate: number;
  /** Default plunge feed rate (mm/min), for tools without their own. */
  plungeFeedRate: number;
  /**
   * Start with G90 G21 G17 G94 G40 G80 (absolute, millimetres, XY plane,
   * feed per minute, no cutter offset, no canned cycle). The tool length
   * offset is left as it is: G49 would drop the one a tool changer set.
   */
  header: boolean;
  /**
   * How to change tools between operations:
   * - `m6`: `T<n> M6` (automatic or controller-guided tool change)
   * - `pause`: `M0` with a comment, to swap the tool by hand (plain GRBL
   *   doesn't support M6)
   * - `none`: no tool change commands at all
   */
  toolChange: 'm6' | 'pause' | 'none';
  /** Skip tool change commands when every operation uses the same tool. */
  skipSingleToolChange: boolean;
  /** Start the spindle (M3) before cutting and stop it (M5) when done. */
  spindle: boolean;
  /** Spindle speed, in RPM. */
  spindleSpeed: number;
  /** Wait after starting the spindle, in seconds (G4). */
  spindleDelay: number;
  /** Rapid back to X0 Y0 at the end of the program. */
  returnHome: boolean;
  /**
   * A comment before each operation saying what it cuts, with which tool
   * (the descriptions are given when the program is written out).
   */
  operationComments: boolean;
  /** Decimal places for coordinates. */
  decimals: number;
  /** Write cuts that follow a circle as arcs (G2 / G3) instead of many lines. */
  arcs: boolean;
  /**
   * Within each operation, cut the shapes in the order (and from the
   * points) that keeps the travel between them short, instead of as they
   * come. Feeds routing, not the writing out.
   */
  optimizeTravel: boolean;
  /**
   * Max distance (mm) between a curve and what stands in for it: arcs
   * fitted to SVG and text curves (Béziers, ellipses), lines for arcs where
   * only points will do (the preview, a non-uniform scale).
   */
  curveTolerance: number;
  /**
   * Decimal places of the geometry's precision: the smallest distance told
   * apart (see `precision()` in geometry.ts).
   */
  geometryDecimals: number;
  /** Rapid (G0) speed, mm/min: only for estimating how long a job takes. */
  rapidRate: number;
  /** The rotary axis' letter in the G-code (when the stock is on one). */
  rotaryAxis: 'A' | 'B' | 'C';
  /**
   * Write the rotary axis' angles negated: for a machine that turns the
   * other way round than the right-hand rule (see `rotary.ts`).
   */
  rotaryReversed: boolean;
  /**
   * How cuts wrapped round a round stock (turning the axis as they go) are
   * given their speed: `compensated`, an F worked out per move so the
   * controller (which takes degrees as millimetres) cuts at the feed rate
   * along the surface; `inverse-time`, G93 with each move's F the
   * number of times a minute it's done (G94 after).
   */
  rotaryFeed: 'compensated' | 'inverse-time';
  /**
   * Added to every coordinate written (not to the preview): moves the
   * G-code's zero onto the stock. Set from the stock settings.
   */
  offset?: { x: number; y: number; z: number };
  /**
   * The rotary axis the stock is held on, if it is: operations' `rotate`
   * instructions turn it (ignored without). Set from the stock settings.
   */
  rotary?: Rotary | null;
};

export const DEFAULT_GCODE_OPTIONS: GcodeOptions = {
  machine: DEFAULT_MACHINE,
  machineSpecs: machineSpecs(machineById(DEFAULT_MACHINE)),
  controller: 'generic',
  safetyHeight: 5,
  carveFeedRate: 1200,
  plungeFeedRate: 300,
  header: true,
  // Most hobby machines have no tool changer, and a controller without one
  // (FluidNC, grbl) takes M6 without stopping: pause for it.
  toolChange: 'pause',
  skipSingleToolChange: false,
  spindle: true,
  spindleSpeed: 12000,
  spindleDelay: 3,
  returnHome: false,
  operationComments: true,
  decimals: 3,
  arcs: true,
  optimizeTravel: true,
  curveTolerance: 0.01,
  geometryDecimals: 2,
  rapidRate: 3000,
  rotaryAxis: 'A',
  rotaryReversed: false,
  rotaryFeed: 'compensated',
};

/** Complete options from a (possibly partial) stored value. */
export function resolveGcodeOptions(
  stored: Partial<GcodeOptions> | null | undefined,
): GcodeOptions {
  const merged = { ...DEFAULT_GCODE_OPTIONS };
  // Stored values come from user input and old files: check them loosely.
  for (const [key, value] of Object.entries(stored ?? {}) as Array<
    [string, unknown]
  >) {
    // Keep defaults for cleared fields (null / empty) instead of breaking.
    if (value !== null && value !== undefined && value !== '') {
      (merged as any)[key] = value;
    }
  }
  // A field left out of range (0, say) is still stored: never use it so.
  merged.curveTolerance = usableCurveTolerance(merged.curveTolerance);
  return merged;
}
