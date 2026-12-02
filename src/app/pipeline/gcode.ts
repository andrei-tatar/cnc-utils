import {
  BehaviorSubject,
  catchError,
  combineLatest,
  distinctUntilChanged,
  map,
  Observable,
  of,
  race,
  scan,
  startWith,
  switchMap,
  tap,
} from 'rxjs';
import { errorMessage, reportError } from './errors';
import {
  operationFailed,
  operationSucceeded,
  retryOf,
} from './failed-operations';
import { GCodeBuilder, JobTime } from '../../cam/gcode-builder';
import { GcodeListing } from '../../cam/gcode-listing';
import { resolveStock, stockOffset } from '../../cam/stock';
import { GcodeOptions, resolveGcodeOptions } from '../../cam/gcode-options';
import { GeometrySettings } from '../../cam/geometry';
import { CamPath, CamShape, CamTab } from '../../cam/types';
import { Rotary, rotaryOf } from '../../cam/rotary';
import { carvedModel } from './vcarve-source';
import { ROTARY_ROUND } from '../model-editor/operations/operation-rotary-round';
import { CutBefore } from '../../cam/rotary-remaining';
import {
  flatOperations,
  NO_TOOL,
  ROTARY_REPEAT,
} from '../model-editor/operations/flatten';
import { repeatAngles } from '../model-editor/operations/operation-rotary-repeat';
import {
  jobFlip,
  onBack,
  operationFrame,
  operationRotation,
  operationWrap,
} from '../model-editor/operations/rotation';
import { FlipFrame, flipFrame, flipShapes } from './flip';
import { tabsNear, tabsOf } from '../../cam/tabs';
import worker, { StoppedError } from '../../worker';
import { deepEqual } from '../../util';
import { ModelType } from '../model-editor/model';
import { describeOperation } from '../model-editor/operations/describe';
import { geometrySettings } from './geometry-settings';
import { ShapeResults } from './shapes';
import { OperationInputs, operationInputs } from './operation-inputs';
import { distinctItems, distinctJson, shareLatest } from './operators';
import { routeOperation } from './route-operation';

/** What an operation's pipeline is fed on each model emission. */
type EntryInputs = OperationInputs & {
  /**
   * Which way up the stock is for its cuts (see `operationFrame`): it keeps
   * out of the tabs of shapes cut the same way up.
   */
  frame: string;
  /**
   * Cut on the back of a two-sided job: its shape mirrored for it (null on
   * the front, or without turning the board over).
   */
  flip: FlipFrame | null;
  /**
   * The 3D model shape it carves (see `carvedModel`): null when that isn't
   * there, undefined for anything that doesn't carve one.
   */
  modelShapeId: string | null | undefined;
  /** That model is carved within its own rectangle and this margin. */
  modelMargin: number | undefined;
  /**
   * That model turns with the stock on this rotary axis: the operation is
   * routed for each angle it's cut at. Null for everything else, routed
   * once whatever the angle.
   */
  turn: Rotary | null;
  /**
   * With `turn`: by the angle it's cut at (see `angleKey`), the cuts of
   * the same relief the program makes before that one (see `cutsBefore`).
   */
  before: Record<string, CutBefore[]> | null;
  /** Its model is carved all round as the stock turns (see `carvedModel`). */
  around: boolean;
  /** For rounding the stock: where the stock ends along the rotary axis. */
  ends: { from: number; to: number } | null;
  /**
   * For those too: the angles the relief is finished at, when each only
   * finishes what faces it, and how far round the relief any of its cuts
   * reaches (see `reliefAngles`).
   */
  angles: ReliefAngles | null;
};

/** A long-lived pipeline for one operation, kept across model emissions. */
type OperationEntry = {
  id: string;
  inputs$: BehaviorSubject<EntryInputs>;
  /** The shape it cuts. */
  shape$: Observable<CamShape[]>;
  frame$: Observable<string>;
  /**
   * Routed and tagged with its tool, to cut with the stock turned to
   * `rotation`; turning the stock comes later. The same whatever the
   * angle, but for what turns with the stock.
   */
  resultAt(rotation: number | null): Observable<GCodeBuilder>;
};

/**
 * One cut of the program: an operation, with the stock turned to
 * `rotation` (null: not on a rotary axis). An operation inside a rotary
 * repeat is cut once per angle.
 */
export type ProgramStep = {
  id: string;
  rotation: number | null;
  /** Wrapped round the round stock, from `rotation` (see `rotate`). */
  wrap?: boolean;
  /**
   * In a two-sided job, which side is up: the back (see `onBack`), or the
   * front. Left out without turning the board over.
   */
  back?: boolean;
};

/**
 * What the program cuts, in order: each operation of the list, with the
 * angle the rotate steps above it turn the stock to; for a rotary repeat,
 * its operations at each of its angles (angle by angle, or operation by
 * operation). Without a rotary axis, a repeat's operations are cut once.
 */
export function programSteps(
  operations: ModelType['operations'],
  rotary: boolean,
  /** Operations can be wrapped round the stock (it's on a rotary axis). */
  canWrap = false,
  /** The board is turned over (a two-sided job, see `jobFlip`). */
  flipped = false,
): ProgramStep[] {
  const all = flatOperations(operations);
  const step = (op: any, rotation: number | null): ProgramStep =>
    canWrap && operationWrap(op, all)
      ? { id: op.id, rotation, wrap: true }
      : flipped
        ? { id: op.id, rotation, back: onBack(op, operations) }
        : { id: op.id, rotation };
  return (operations ?? []).flatMap((op: any): ProgramStep[] => {
    if (op.disabled || op.type === 'rotate') {
      return [];
    }
    if (op.type === ROTARY_REPEAT) {
      const inner: any[] = op.operations ?? [];
      if (!rotary) {
        return inner.map((o) => ({ id: o.id, rotation: null }));
      }
      const angles = repeatAngles(op);
      return op.order === 'operation'
        ? inner.flatMap((o) => angles.map((rotation) => step(o, rotation)))
        : angles.flatMap((rotation) => inner.map((o) => step(o, rotation)));
    }
    return [step(op, rotary ? operationRotation(op, operations) : null)];
  });
}

/** The routed operations, in order, and how to write them out. */
export type Program = {
  builders: GCodeBuilder[];
  options: GcodeOptions;
};

/**
 * Routes the model's operations, in order, into the program.
 *
 * Each operation keeps its pipeline across model emissions (its inputs are
 * pushed into it), so it is only re-routed when something it depends on
 * changes.
 */
export function generateGcodeFromOperations(
  model$: Observable<ModelType>,
  shapes: ShapeResults,
  working$: Observable<never>,
): Observable<Program> {
  const geometry$ = geometrySettings(model$);
  const optimizeTravel$ = model$.pipe(
    map(({ gcode }) => resolveGcodeOptions(gcode).optimizeTravel),
    distinctUntilChanged(),
    shareLatest(),
  );
  // One pipeline per operation that cuts (those inside rotary repeats too),
  // however many times it's cut.
  const entries$: Observable<OperationEntry[]> = model$.pipe(
    scan((ctx, model) => {
      const all = flatOperations(model.operations);
      const stock = resolveStock(model.stock);
      const rotary = rotaryOf(stock);
      const onRotary = !!rotary;
      const flip = jobFlip(model.operations, stock);
      const before = rotary
        ? cutsBefore(model, all)
        : new Map<string, Record<string, CutBefore[]>>();
      const angles = rotary
        ? reliefAngles(model, all)
        : new Map<string, ReliefAngles>();
      return all
        .filter((operation) => !NO_TOOL.has(operation.type!))
        .map((operation) => {
          const carves = carvedModel(operation, all, model.shapes ?? []);
          const inputs: EntryInputs = {
            ...operationInputs(operation, { ...model, operations: all }),
            frame:
              onRotary || flip
                ? operationFrame(operation, model.operations)
                : '',
            flip:
              flip && onBack(operation, model.operations)
                ? flipFrame(stock, flip)
                : null,
            modelShapeId: carves ? carves.shapeId : undefined,
            modelMargin: carves?.margin,
            turn:
              rotary &&
              (carves?.turns ||
                carves?.around ||
                operation.type === ROTARY_ROUND)
                ? rotary
                : null,
            // Rounding the stock: its ends along the axis.
            ends:
              rotary && operation.type === ROTARY_ROUND
                ? rotary.along === 'x'
                  ? { from: stock.x, to: stock.x + stock.width }
                  : { from: stock.y, to: stock.y + stock.height }
                : null,
            around: !!carves?.around,
            before: before.get(operation.id) ?? null,
            angles: angles.get(operation.id) ?? null,
          };
          const existing = ctx.find((e) => e.id === operation.id);
          if (existing) {
            existing.inputs$.next(inputs);
            return existing;
          }
          return createOperationEntry(
            operation.id,
            inputs,
            shapes,
            tabs$,
            geometry$,
            optimizeTravel$,
            working$,
          );
        });
    }, [] as OperationEntry[]),
    shareLatest(),
  );
  // The tabs on the shapes the operations cut, with which way up the stock
  // is for each: every operation keeps out of all of them cut the same way
  // up.
  const tabs$: Observable<FramedTabs[]> = entries$.pipe(
    switchMap((s) =>
      s.length
        ? combineLatest(
            s.map((i) => combineLatest({ shape: i.shape$, frame: i.frame$ })),
          )
        : of([]),
    ),
    map((cuts) =>
      cuts.map(({ shape, frame }) => ({ frame, tabs: tabsOf(shape) })),
    ),
    distinctJson(),
    shareLatest(),
  );
  const steps$ = model$.pipe(
    map((model) => {
      const stock = resolveStock(model.stock);
      const rotary = rotaryOf(stock);
      const flip = jobFlip(model.operations, stock);
      return {
        flip,
        steps: programSteps(model.operations, !!rotary, !!rotary, !!flip),
      };
    }),
    distinctJson(),
  );
  return combineLatest([entries$, steps$]).pipe(
    // Each step's operation, turned for it. Incomplete operations (no tool,
    // shape or type yet) emit an empty builder rather than nothing, so they
    // don't stall the whole G-code.
    switchMap(([entries, { flip, steps }]) => {
      const byId = new Map(entries.map((e) => [e.id, e]));
      const cuts = steps.flatMap(({ id, rotation, wrap, back }) => {
        const entry = byId.get(id);
        return entry
          ? [
              entry
                .resultAt(rotation)
                .pipe(
                  map((b) =>
                    flip && back !== undefined
                      ? sided(b, id, back, flip)
                      : turned(b, id, rotation, wrap),
                  ),
                ),
            ]
          : [];
      });
      return cuts.length ? combineLatest(cuts) : of([]);
    }),
    distinctItems(),
    // G-code options only affect how the program is written out: rebuild
    // the text when they change, without re-running any routing.
    (builders$) =>
      combineLatest({
        builders: builders$,
        options: model$.pipe(
          map((model) => ({
            ...resolveGcodeOptions(model.gcode),
            // The G-code's zero, on the stock.
            offset: stockOffset(resolveStock(model.stock)),
            rotary: rotaryOf(resolveStock(model.stock)),
          })),
          distinctJson(),
        ),
      }),
  );
}

/** An angle within a turn (degrees, 0 – 360). */
function angleKey(angle: number): number {
  return ((angle % 360) + 360) % 360;
}

/**
 * For each operation carving or roughing out a relief whose 3D model
 * turns with the stock: by the angle it's cut at, the cuts of that same
 * relief (its roughing's and its own) that come before in the program, at
 * whatever angle. Those have taken material away that the later ones then
 * needn't go over (see `materialTop`).
 */
export function cutsBefore(
  model: ModelType,
  all: readonly any[],
): Map<string, Record<string, CutBefore[]>> {
  const result = new Map<string, Record<string, CutBefore[]>>();
  // What's been cut so far of each relief (by the relief's id).
  const done = new Map<string, CutBefore[]>();
  const tools = model.tools ?? [];
  for (const step of programSteps(model.operations, true, true)) {
    const op = all.find((o) => o.id === step.id);
    if (!op || !carvedModel(op, all, model.shapes ?? [])?.turns) continue;
    const diameter = +(tools.find((t) => t.id === op.toolId)?.diameter ?? 0);
    if (!(diameter > 0)) continue;
    const rough = op.type === 'relief-rough';
    const relief: string = rough ? op.reliefOperationId : op.id;
    const cuts = done.get(relief) ?? [];
    done.set(relief, cuts);
    const angle = angleKey(step.rotation ?? 0);
    const byAngle = result.get(op.id) ?? {};
    result.set(op.id, byAngle);
    byAngle[angle] ??= [...cuts];
    cuts.push({
      angle,
      radius: diameter / 2,
      offset: rough ? Math.max(0, +op.leaveStock || 0) : 0,
      ...(rough && +op.depthPerStep > 0 ? { step: +op.depthPerStep } : {}),
    });
  }
  return result;
}

/** How a relief whose 3D model turns with the stock is cut, all told. */
export type ReliefAngles = {
  /**
   * The angles it's finished at, when each of them only finishes what
   * faces it (the relief's `modelSectors`); none for its roughing.
   */
  shared: number[];
  /** The widest bit cutting it: its radius (mm). */
  reach: number;
};

/**
 * For each operation carving or roughing out a relief whose 3D model
 * turns with the stock (by operation id): the angles that relief is
 * finished at and the widest bit cutting it.
 */
export function reliefAngles(
  model: ModelType,
  all: readonly any[],
): Map<string, ReliefAngles> {
  const tools = model.tools ?? [];
  // By the relief's id: its cuts' operations, and the above.
  const reliefs = new Map<string, { ops: Set<string>; angles: ReliefAngles }>();
  for (const step of programSteps(model.operations, true, true)) {
    const op = all.find((o) => o.id === step.id);
    if (!op || !carvedModel(op, all, model.shapes ?? [])?.turns) continue;
    const rough = op.type === 'relief-rough';
    const id: string = rough ? op.reliefOperationId : op.id;
    const relief = reliefs.get(id) ?? {
      ops: new Set<string>(),
      angles: { shared: [], reach: 0 },
    };
    reliefs.set(id, relief);
    relief.ops.add(op.id);
    const diameter = +(tools.find((t) => t.id === op.toolId)?.diameter ?? 0);
    relief.angles.reach = Math.max(relief.angles.reach, diameter / 2 || 0);
    const angle = angleKey(step.rotation ?? 0);
    if (
      !rough &&
      op.modelSectors !== false &&
      !relief.angles.shared.includes(angle)
    ) {
      relief.angles.shared.push(angle);
    }
  }
  const result = new Map<string, ReliefAngles>();
  for (const [id, { ops, angles }] of reliefs) {
    for (const op of ops) {
      result.set(op, op === id ? angles : { shared: [], reach: angles.reach });
    }
  }
  return result;
}

/** The tabs on what an operation cuts, and which way up the stock is. */
type FramedTabs = { frame: string; tabs: CamTab[] };

/** Builders with the stock turned first, by builder and angle. */
const turnedBuilders = new WeakMap<GCodeBuilder, Map<string, GCodeBuilder>>();

/**
 * `builder` (operation `id`'s) with the stock turned to `rotation` first;
 * as it is without a rotary axis or anything cut. The same builder for the
 * same angle each time, so unchanged steps stay unchanged.
 */
function turned(
  builder: GCodeBuilder,
  id: string,
  rotation: number | null,
  wrap = false,
): GCodeBuilder {
  if (rotation === null || !builder.cutBounds()) {
    return builder;
  }
  let byAngle = turnedBuilders.get(builder);
  if (!byAngle) {
    turnedBuilders.set(builder, (byAngle = new Map()));
  }
  const key = `${rotation}${wrap ? ' wrapped' : ''}`;
  let result = byAngle.get(key);
  if (!result) {
    result = new GCodeBuilder()
      .sourceOperationId(id)
      .rotate(rotation, wrap)
      .concat(builder);
    byAngle.set(key, result);
  }
  return result;
}

/** Builders with the side of the board said first, by builder and side. */
const sidedBuilders = new WeakMap<GCodeBuilder, Map<string, GCodeBuilder>>();

/**
 * `builder` (operation `id`'s) on the back or the front of the board turned
 * over along `along`; as it is with nothing cut. The same builder for the
 * same side each time, so unchanged steps stay unchanged.
 */
function sided(
  builder: GCodeBuilder,
  id: string,
  back: boolean,
  along: 'x' | 'y',
): GCodeBuilder {
  if (!builder.cutBounds()) {
    return builder;
  }
  let bySide = sidedBuilders.get(builder);
  if (!bySide) {
    sidedBuilders.set(builder, (bySide = new Map()));
  }
  const key = `${back ? 'back' : 'front'} ${along}`;
  let result = bySide.get(key);
  if (!result) {
    result = new GCodeBuilder()
      .sourceOperationId(id)
      .side(back, along)
      .concat(builder);
    bySide.set(key, result);
  }
  return result;
}

function createOperationEntry(
  id: string,
  inputs: EntryInputs,
  shapes: ShapeResults,
  framedTabs$: Observable<FramedTabs[]>,
  geometry$: Observable<GeometrySettings>,
  optimizeTravel$: Observable<boolean>,
  working$: Observable<never>,
): OperationEntry {
  const inputs$ = new BehaviorSubject(inputs);
  const input = <K extends keyof EntryInputs>(key: K) =>
    inputs$.pipe(map((i) => i[key]));

  // Only this operation's shape: other shapes changing don't wake it. On
  // the back of a two-sided job, mirrored as it is with the back up.
  const shape$ = combineLatest([
    input('shapeId').pipe(
      distinctUntilChanged(),
      switchMap((shapeId) => shapes.byId(shapeId)),
      distinctItems(),
    ),
    input('flip').pipe(distinctJson()),
  ]).pipe(
    map(([shape, flip]) => (flip ? flipShapes(shape, flip) : shape)),
    shareLatest(),
  );

  const frame$ = input('frame').pipe(distinctUntilChanged());
  const turn$ = input('turn').pipe(distinctJson(), shareLatest());
  // The mesh of the 3D model shape it carves, when it carves one.
  const model$ = combineLatest([
    input('modelShapeId').pipe(distinctUntilChanged()),
    input('modelMargin').pipe(distinctUntilChanged()),
  ]).pipe(
    switchMap(([modelShapeId, margin]) =>
      modelShapeId
        ? shapes.meshById(modelShapeId).pipe(map((mesh) => ({ mesh, margin })))
        : of(modelShapeId === null ? { mesh: null, margin } : undefined),
    ),
    shareLatest(),
  );
  /**
   * An input as it changes: compared by value (`deepEqual`), not as JSON —
   * an image engraving's or a relief's picture is megabytes of data URL,
   * the same string while it's unchanged, which compares at once.
   */
  const sameInputs = <T>() => distinctUntilChanged<T>(deepEqual);
  // Routed for the stock turned to `angle`: only what turns with the stock
  // is told the angle (anything else is the same routing at every one).
  const routedAt = (angle: number) => {
    const routed$ = combineLatest({
      shape: shape$,
      model: model$,
      turned: combineLatest([
        turn$,
        input('before').pipe(
          map((before) => before?.[angleKey(angle)] ?? []),
          distinctJson(),
        ),
        input('angles').pipe(distinctJson()),
        input('around').pipe(distinctUntilChanged()),
        input('ends').pipe(distinctJson()),
      ]).pipe(
        map(([rotary, before, angles, around, ends]) =>
          rotary
            ? {
                rotary,
                angle,
                ...(around ? { around } : {}),
                ...(ends ? { ends } : {}),
                before,
                // Finished at one angle only, there's nothing to share out.
                shared: (angles?.shared.length ?? 0) > 1 ? angles!.shared : [],
                reach: angles?.reach ?? 0,
              }
            : null,
        ),
      ),
      op: input('operationParameters').pipe(sameInputs()),
      tool: input('toolParameters').pipe(sameInputs()),
      source: input('source').pipe(sameInputs()),
      plug: input('plug').pipe(sameInputs()),
      rest: input('rest').pipe(sameInputs()),
      flatPlug: input('flatPlug').pipe(sameInputs()),
      imageEngrave: input('imageEngrave').pipe(sameInputs()),
      relief: input('relief').pipe(sameInputs()),
      dowels: input('dowels').pipe(sameInputs()),
      clearings: input('clearings').pipe(sameInputs()),
      geometry: geometry$,
      optimizeTravel: optimizeTravel$,
    }).pipe(
      // Again when asked to after failing (or being stopped).
      switchMap((routing) =>
        retryOf(id).pipe(
          startWith(undefined),
          switchMap(() =>
            routeOperation(id, routing, working$, String(angleKey(angle))),
          ),
        ),
      ),
    );

    const tabs$ = combineLatest([framedTabs$, frame$]).pipe(
      map(([all, frame]) =>
        all.filter((t) => t.frame === frame).flatMap((t) => t.tabs),
      ),
      distinctJson(),
    );

    // Then over the tabs the tool would cut into: changing tabs doesn't
    // re-route.
    const radius$ = input('toolParameters').pipe(
      map((tool) => (tool?.diameter ?? 0) / 2),
      distinctUntilChanged(),
    );
    const kept$ = combineLatest([routed$, tabs$, radius$]).pipe(
      map(([builder, tabs, radius]) => ({
        builder,
        radius,
        tabs: tabsNear(tabs, builder.cutBounds(), radius),
      })),
      distinctUntilChanged(
        (a, b) =>
          a.builder === b.builder &&
          a.radius === b.radius &&
          JSON.stringify(a.tabs) === JSON.stringify(b.tabs),
      ),
      switchMap(({ builder, tabs, radius }) =>
        tabs.length
          ? race(
              worker.keepTabs(builder, tabs, radius).pipe(
                tap(() =>
                  operationSucceeded(id, String(angleKey(angle)), 'tabs'),
                ),
                // Cutting through the tabs beats not cutting at all; the
                // user is told, and the job checks say so.
                catchError((error) => {
                  const stopped = error instanceof StoppedError;
                  operationFailed(id, String(angleKey(angle)), {
                    kind: 'tabs',
                    message: stopped ? 'stopped' : errorMessage(error),
                  });
                  if (!stopped) {
                    reportError('keeping the cuts out of the tabs', error);
                  }
                  return of(builder);
                }),
              ),
              working$,
            )
          : of(builder),
      ),
    );

    // Tag the routed G-code with its tool afterwards, so renumbering tools
    // (reordering the list) doesn't re-run the routing (nor does turning the
    // stock: see `turned`).
    const tagged$ = combineLatest([
      kept$,
      input('toolInfo').pipe(distinctJson()),
    ]).pipe(
      map(([builder, info]) =>
        info
          ? new GCodeBuilder()
              .useTool(info.number, info.label, info.spindleSpeed)
              .carveFeedrate(info.feedRate)
              .plungeFeedRate(info.plungeFeedRate)
              .concat(builder)
          : builder,
      ),
      shareLatest(),
    );

    // A disabled operation contributes nothing, and isn't routed at all while
    // it stays disabled.
    const result$ = input('enabled').pipe(
      distinctUntilChanged(),
      switchMap((enabled) => (enabled ? tagged$ : of(new GCodeBuilder()))),
      shareLatest(),
    );

    return result$;
  };

  const result$ = routedAt(0);
  // One more pipeline per other angle it's cut at, while it turns with
  // the stock.
  const turnedResults = new Map<number, Observable<GCodeBuilder>>();
  const resultAt = (rotation: number | null) => {
    const angle = angleKey(rotation ?? 0);
    if (!angle) {
      return result$;
    }
    return turn$.pipe(
      map((rotary) => !!rotary),
      distinctUntilChanged(),
      switchMap((turns) => {
        if (!turns) {
          return result$;
        }
        let turned$ = turnedResults.get(angle);
        if (!turned$) {
          turnedResults.set(angle, (turned$ = routedAt(angle)));
        }
        return turned$;
      }),
    );
  };

  return { id, inputs$, shape$, frame$, resultAt };
}

/**
 * What to say about each operation in the G-code (by operation id), with
 * the `operationComments` option.
 */
export type OperationDescriptions = Record<string, string>;

/**
 * Each operation as the G-code describes it: its place in the list, its
 * name if it has one, what it cuts and with which tool, e.g. "Operation 2:
 * pocket 5 mm · circle Ø20 · T1 Ø6 mm end mill".
 */
export function operationDescriptions(model: ModelType): OperationDescriptions {
  const operations = flatOperations(model.operations);
  const describe = (op: any, number: string) => {
    const what = describeOperation(
      op,
      model.shapes ?? [],
      model.tools ?? [],
      operations,
    );
    return [
      op.id,
      `Operation ${number}: ${op.name ? `${op.name} (${what})` : what}`,
    ];
  };
  // Inside a rotary repeat: its number, then theirs (3.1, 3.2, …).
  return Object.fromEntries(
    (model.operations ?? []).flatMap((op: any, i) => [
      describe(op, `${i + 1}`),
      ...(op.type === ROTARY_REPEAT ? (op.operations ?? []) : []).map(
        (inner: any, j: number) => describe(inner, `${i + 1}.${j + 1}`),
      ),
    ]),
  );
}

/**
 * The program's G-code: the embedded project (when given, as from
 * `getModelMetadata`), then each operation's G-code, after a comment saying
 * what it is (when described and the option is on).
 */
export function buildProgram(
  program: Program,
  modelMetadata?: string,
  descriptions?: OperationDescriptions,
): string {
  return wholeProgram(program, modelMetadata, descriptions).build(
    program.options,
  );
}

/**
 * The program's G-code line by line, each with the move it makes in the
 * preview (see `GCodeBuilder.toListing`): what `buildProgram` writes,
 * without the embedded project.
 */
export function programListing(
  program: Program,
  descriptions?: OperationDescriptions,
): GcodeListing {
  return wholeProgram(program, undefined, descriptions).toListing(
    program.options,
  );
}

/** One file of a program split by tool (see `buildProgramPerTool`). */
export type ToolFile = {
  /** The tool's number (T2), null for moves before any tool. */
  toolNumber: number | null;
  label: string;
  gcode: string;
};

/**
 * The program as one file per tool, for machines without a tool changer:
 * a new file wherever the tool changes (operations keep their order, so a
 * tool used again later gets another file). Every file starts and ends at
 * safe height, has the project embedded, and keeps the same X / Y zero; Z
 * is set again for each tool.
 */
export function buildProgramPerTool(
  program: Program,
  modelMetadata?: string,
  descriptions?: OperationDescriptions,
): ToolFile[] {
  type Run = {
    toolNumber: number | null;
    label: string;
    builders: GCodeBuilder[];
  };
  const runs: Run[] = [];
  for (const builder of program.builders) {
    if (!builder.cutBounds()) continue;
    const tool = builder.instructions.find((i) => i.type === 'tool');
    const toolNumber = tool?.type === 'tool' ? tool.toolNumber : null;
    const label = tool?.type === 'tool' ? tool.label : '';
    const last = runs[runs.length - 1];
    if (last && last.toolNumber === toolNumber) {
      last.builders.push(builder);
    } else {
      runs.push({ toolNumber, label, builders: [builder] });
    }
  }
  return runs.map((run, i) => {
    const name =
      run.toolNumber === null ? 'no tool' : `T${run.toolNumber} ${run.label}`;
    const note = new GCodeBuilder()
      .comment(`File ${i + 1} of ${runs.length}: ${name}`)
      .comment(
        'Fit this tool and set Z zero (probe) before running; keep X / Y zero as it was.',
      );
    return {
      toolNumber: run.toolNumber,
      label: run.label,
      gcode:
        wholeProgram(
          { ...program, builders: [note, ...run.builders] },
          modelMetadata,
          descriptions,
        ).build(program.options) + '\n',
    };
  });
}

/**
 * The program's moves as paths for the preview, without writing G-code (in
 * design coordinates, like the shapes).
 */
export function programPaths(program: Program): CamPath[] {
  return wholeProgram(program).toPaths({
    ...program.options,
    offset: undefined,
  });
}

/** How long the program takes to run (see `GCodeBuilder.estimateTime`). */
export function programTime(program: Program): JobTime {
  return wholeProgram(program).estimateTime({
    ...program.options,
    offset: undefined,
  });
}

function wholeProgram(
  { builders, options }: Program,
  modelMetadata?: string,
  descriptions?: OperationDescriptions,
): GCodeBuilder {
  const meta = new GCodeBuilder();
  if (modelMetadata !== undefined) {
    meta.addModelMetadata(modelMetadata);
  }
  if (descriptions && options.operationComments) {
    builders = builders.flatMap((builder) => {
      const id = builder.instructions.find(
        (i) => i.type === 'source-operation',
      );
      const text = id?.type === 'source-operation' && descriptions[id.id];
      return text ? [new GCodeBuilder().comment(text), builder] : [builder];
    });
  }
  // One copy of every instruction, rather than one per operation.
  const result = GCodeBuilder.concatAll([meta, ...builders]);
  // The final retract belongs to no operation.
  return result.sourceOperationId('').goToSafeHeight().stopProgram();
}
