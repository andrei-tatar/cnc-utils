import { hasArcs } from '../../cam/arcs';
import { resolveGcodeOptions } from '../../cam/gcode-options';
import { CheckedOperation, checkJob, JobWarning } from '../../cam/job-checks';
import type {
  ClearanceReport,
  ClearanceSides,
  ClearanceTool,
} from '../../cam/clearance';
import { axisHolders } from '../../cam/rotary-clearance';
import {
  CUSTOM_MACHINE,
  DEFAULT_MACHINE,
  machineOf,
} from '../../cam/feeds-speeds';
import { SimulatedStock } from '../../cam/simulate';
import { simulationInput } from './simulation';
import { resolveStock } from '../../cam/stock';
import { CamPath, CamShape } from '../../cam/types';
import { ModelType } from '../model-editor/model';
import {
  borrowedShapeId,
  describeOperation,
} from '../model-editor/operations/describe';
import { depthPerStep } from '../model-editor/operations/depth-steps';
import { shapeLabel, shapesInLoops } from '../model-editor/shapes/describe';
import { numberedToolLabel } from '../model-editor/tools';
import type { Unresolved } from '../model-editor/variables/resolve';
import { failureList, type OperationFailure } from './failed-operations';
import { nestPolygons } from '../../cam/polygon-nesting';
import { rotaryOf } from '../../cam/rotary';
import {
  jobFlip,
  onBack,
  rotationMismatch,
} from '../model-editor/operations/rotation';
import { anglesLabel } from '../model-editor/operations/operation-rotary-repeat';
import {
  cutOperations,
  flatOperations,
} from '../model-editor/operations/flatten';

/** Round bits, which leave corners rounded. */
const ROUND = ['end-mill', 'ball-nose', 'bull-nose'];

/** The job's checks (see `checkJob`), from the resolved model. */
export function jobChecks(
  model: ModelType,
  paths: CamPath[],
  shapes: CamShape[],
): JobWarning[] {
  const shapesOf = (id: string | undefined) =>
    shapes.filter((s) => s.sourceShapeId === id);
  // Inside rotary repeats too; borrowing ones look among all of them.
  const listed = model.operations ?? [];
  const operations = flatOperations(listed);

  const checked = cutOperations(listed).flatMap((op): CheckedOperation[] => {
    const tool = model.tools.find((t) => t.id === op.toolId);
    if (op.disabled || !tool) return [];
    const shapeId = borrowedShapeId(op, operations);
    const source = model.shapes.find((s) => s.id === shapeId);
    const bitType = tool.bitType ?? 'end-mill';
    const round = ROUND.includes(bitType);
    const stepped =
      op.type === 'pocket' ||
      op.type === 'rest' ||
      op.type === 'profile' ||
      op.type === 'flat' ||
      op.type === 'flat-plug';
    const engagement =
      op.type === 'pocket' ||
      op.type === 'rest' ||
      op.type === 'v-carve-clear' ||
      op.type === 'image-engrave-clear' ||
      op.type === 'relief-rough' ||
      op.type === 'rotary-round' ||
      op.type === 'relief' ||
      op.type === 'helix'
        ? (op.toolEngagement ?? null)
        : null;
    const outsideProfile =
      op.type === 'profile' && op.side === 'outside' && op.mode !== 'holes';
    return [
      {
        id: op.id,
        name:
          op.name ||
          describeOperation(op, model.shapes, model.tools, operations),
        type: op.type ?? '',
        bitType,
        toolDiameter: tool.diameter ?? 0,
        fluteLength: tool.fluteLength ?? 0,
        depthPerStep: stepped ? depthPerStep(op) : null,
        engagement,
        roundsCorners: !round
          ? null
          : op.type === 'pocket' ||
              (op.type === 'profile' && op.side === 'inside')
            ? 'convex'
            : outsideProfile
              ? 'concave'
              : null,
        shape: shapesOf(shapeId),
        cornersHandled: (source?.transforms ?? []).some(
          (t) => !t.disabled && (t.type === 'dogbone' || t.type === 'corners'),
        ),
        cutsOut: outsideProfile || op.type === 'flat-plug',
        onionSkin: op.type === 'profile' && (op.onionSkin ?? 0) > 0,
        intoSpoilboard: op.type === 'flip',
      },
    ];
  });

  // The parts cut out: their outer outlines (a corner on one of them, a
  // shape cut out of it, may matter; one in the waste doesn't).
  const parts = checked
    .filter((op) => op.cutsOut)
    .flatMap((op) =>
      nestPolygons(
        op.shape
          .flatMap((s) => s.polygons)
          .filter((p) => p.close && (p.vertices.length > 2 || hasArcs(p))),
      ).map(({ outer }) => outer),
    );

  // Clearings and rest machining cut where the operation they belong to
  // did: with the stock on a rotary axis, it must be turned the same.
  const stock = resolveStock(model.stock);
  const name = (op: any) =>
    op.name || describeOperation(op, model.shapes, model.tools, operations);
  // A board turned over: they must be cut on the same side.
  const flip = jobFlip(listed, stock);
  const side = (op: any) => (onBack(op, listed) ? 'back' : 'front');
  const turnedWrong: JobWarning[] =
    !rotaryOf(stock) && !flip
      ? []
      : cutOperations(listed).flatMap((op) => {
          const mismatch = rotationMismatch(op, listed);
          return mismatch
            ? [
                {
                  level: 'warning' as const,
                  text: flip
                    ? `${name(op)}: cut on the board’s ${side(op)}, but “${name(mismatch.other)}” on its ${side(mismatch.other)}: put it on the same side (between the same flip steps)`
                    : `${name(op)}: cut with the stock turned to ${anglesLabel(mismatch.angles) || 'no angle'}, but “${name(mismatch.other)}” at ${anglesLabel(mismatch.otherAngles) || 'no angle'}: put it where that one is (under the same rotate step, or in the same rotary repeat)`,
                  operationId: op.id,
                },
              ]
            : [];
        });

  // On a rotary axis, moves are checked against the chuck only once its
  // size is known.
  const holderNote: JobWarning[] =
    rotaryOf(stock) && !((stock.chuckDiameter ?? 0) > 0)
      ? [
          {
            level: 'note' as const,
            text: 'Set the chuck’s size in the stock settings to have moves checked against it',
          },
        ]
      : [];

  // Canned drilling cycles: the hobby controllers (GRBL, FluidNC — the
  // listed machines run them) don't take them. A controller picked that
  // doesn't gets them as moves; one that does runs them.
  const listedMachine =
    (model.gcode?.machine ?? DEFAULT_MACHINE) !== CUSTOM_MACHINE;
  const unknownController =
    resolveGcodeOptions(model.gcode).controller === 'generic';
  const cycles: JobWarning[] = (unknownController ? cutOperations(listed) : [])
    .filter(
      (op: any) =>
        !op.disabled && op.type === 'drill' && op.output === 'cycles',
    )
    .map((op) => ({
      level: listedMachine ? ('warning' as const) : ('note' as const),
      text: `${name(op)}: written as canned cycles (G81–G83), which GRBL and FluidNC don't run: pick your controller in the G-code settings (or plain moves)`,
      operationId: op.id,
    }));

  // Shapes made from themselves (through others): left empty.
  const loops: JobWarning[] = [...shapesInLoops(model.shapes ?? [])].map(
    (id) => ({
      level: 'warning' as const,
      text: `${shapeLabel(
        model.shapes.find((s) => s.id === id),
        model.shapes,
      )}: it's made from itself (through the shapes it uses), so it's left empty: pick another shape in it`,
    }),
  );

  return [
    ...loops,
    ...turnedWrong,
    ...holderNote,
    ...cycles,
    ...checkJob({
      stock,
      operations: checked,
      paths,
      parts,
      keepOuts: model.shapes
        .filter((s) => s.clamp)
        .map((s) => ({
          name: shapeLabel(s, model.shapes),
          polygons: shapesOf(s.id).flatMap((shape) => shape.polygons),
          ...(typeof s.clampHeight === 'number' && s.clampHeight > 0
            ? { height: s.clampHeight }
            : {}),
        })),
    }),
  ];
}

/** What `checkClearances` needs, or null when there's nothing it can check. */
export type ClearanceInput = {
  tools: Record<string, ClearanceTool>;
  stock: SimulatedStock;
  holderDiameter: number;
  /** Cut from more than one side (see `checkClearances`). */
  sides: ClearanceSides | null;
};

/**
 * What checking the moves against the material needs (see
 * `checkClearances`): each operation's bit with its flute length and how
 * far it sticks out, the block of material, and the machine's collet nut;
 * on a rotary axis or with the board turned over (cut from more than one
 * side), the axis it turns round and what holds it. Null with nothing to
 * cut.
 */
export function clearanceInput(
  paths: CamPath[],
  model: ModelType,
): ClearanceInput | null {
  const input = simulationInput(paths, model);
  if (!input) {
    return null;
  }
  const tools: Record<string, ClearanceTool> = {};
  for (const op of cutOperations(model.operations)) {
    const bit = input.tools[op.id];
    const tool = model.tools.find((t) => t.id === op.toolId);
    if (!bit || !tool) continue;
    tools[op.id] = {
      ...bit,
      fluteLength: tool.fluteLength ?? null,
      stickout: tool.stickout ?? null,
    };
  }
  return {
    tools,
    stock: input.stock,
    holderDiameter: machineOf(model.gcode).nutDiameter,
    sides: input.rotary
      ? {
          rotary: input.rotary,
          holders: axisHolders(resolveStock(model.stock)),
        }
      : null,
  };
}

/**
 * The job checks with what checking the moves against the material found
 * (`report`, null while it's not done): rapids into uncut material and the
 * collet nut on the material as warnings; a cut past the flutes kept as a
 * warning where uncut material rises above them, a note where earlier cuts
 * had cleared it.
 */
export function withClearances(
  warnings: JobWarning[],
  report: ClearanceReport | null,
  model: ModelType,
): JobWarning[] {
  if (!report) {
    return warnings;
  }
  const operations = flatOperations(model.operations);
  const name = (id: string) => {
    const op: any = operations.find((o: any) => o.id === id);
    return op
      ? op.name || describeOperation(op, model.shapes, model.tools, operations)
      : 'An operation';
  };
  const mm = (value: number) => `${Math.round(value * 10) / 10} mm`;
  const near = (p: { x: number; y: number }) =>
    `near X ${Math.round(p.x)} Y ${Math.round(p.y)}`;
  const shank = new Map(
    report.problems
      .filter((p) => p.kind === 'shank')
      .map((p) => [p.operationId, p]),
  );
  const checked = new Set(report.shankChecked);
  const refined = warnings.map((w) => {
    if (w.kind !== 'flutes' || !w.operationId || !checked.has(w.operationId)) {
      return w;
    }
    const problem = shank.get(w.operationId);
    return problem
      ? {
          ...w,
          text: `${w.text}: uncut material rises ${mm(problem.depth)} above them (${near(problem.at)})`,
        }
      : {
          ...w,
          level: 'note' as const,
          text: `${w.text}, only where earlier cuts cleared the way above them`,
        };
  });
  const found: JobWarning[] = report.problems.flatMap((p) => {
    const times = p.count > 1 ? ` (${p.count} times)` : '';
    switch (p.kind) {
      case 'rapid':
        return [
          {
            level: 'warning' as const,
            text: `${name(p.operationId)}: a rapid move goes ${mm(p.depth)} into material that isn’t cut yet${times}, ${near(p.at)}`,
            operationId: p.operationId,
          },
        ];
      case 'chuck':
      case 'tailstock':
        return [
          {
            level: 'warning' as const,
            text: `${name(p.operationId)}: the bit comes ${mm(p.depth)} into the ${p.kind}${times}, ${near(p.at)}: keep the cuts and moves clear of it (or check its size in the stock settings)`,
            operationId: p.operationId,
          },
        ];
      case 'holder':
        return [
          {
            level: 'warning' as const,
            text: `${name(p.operationId)}: the collet nut comes ${mm(p.depth)} down onto the material${times}, ${near(p.at)}: let the bit stick out further`,
            operationId: p.operationId,
          },
        ];
      default:
        return [];
    }
  });
  // Warnings first.
  return [...found, ...refined].sort(
    (a, b) => (a.level === 'warning' ? 0 : 1) - (b.level === 'warning' ? 0 : 1),
  );
}

/**
 * Number fields whose expressions can't be worked out (a variable renamed
 * or deleted, a typo): the pipelines take them as empty, which can quietly
 * change a cut (a tool's diameter as 0, the stock's thickness as its
 * default). One warning for each item they're in.
 */
export function unresolvedWarnings(
  found: Unresolved[],
  model: ModelType,
): JobWarning[] {
  const operations = flatOperations(model.operations ?? []);
  const byItem = new Map<unknown, Unresolved[]>();
  for (const u of found) {
    const key = u.item?.['id'] ?? u.section;
    byItem.set(key, [...(byItem.get(key) ?? []), u]);
  }
  return [...byItem.values()].map((list) => {
    const { section, item } = list[0];
    const id = item?.['id'];
    const where = (() => {
      switch (section) {
        case 'tools':
          return `Tool “${numberedToolLabel(model.tools.find((t) => t.id === id))}”`;
        case 'shapes':
          return `Shape “${shapeLabel(
            model.shapes.find((s) => s.id === id),
            model.shapes,
          )}”`;
        case 'operations': {
          const op = operations.find((o) => o.id === id) as any;
          return `Operation “${
            op?.name ||
            describeOperation(op, model.shapes, model.tools, operations)
          }”`;
        }
        case 'textStyles':
          return `Text style “${String(item?.['name'] ?? '')}”`;
        case 'stock':
          return 'The stock';
        case 'gcode':
          return 'The G-code settings';
        default:
          return section;
      }
    })();
    const expressions = list
      .map((u) => `“${u.expression}” (${u.error})`)
      .join(', ');
    return {
      level: 'warning' as const,
      text: `${where}: ${expressions} can't be worked out, so it's taken as empty: fix it before cutting`,
      ...(section === 'operations' && typeof id === 'string'
        ? { operationId: id }
        : {}),
    };
  });
}

/**
 * Operations whose routing failed (they cut nothing) or whose cuts
 * couldn't be kept out of the tabs: the G-code isn't what the job asks for.
 */
export function failureWarnings(
  all: ReadonlyMap<string, ReadonlyMap<string, OperationFailure>>,
  model: ModelType,
): JobWarning[] {
  const operations = flatOperations(model.operations ?? []);
  const enabled = new Set(
    cutOperations(model.operations ?? [])
      .filter((op) => !op.disabled)
      .map((op) => op.id),
  );
  return failureList(all, enabled).map(({ operationId, failure }) => {
    const op = operations.find((o) => o.id === operationId) as any;
    const name =
      op?.name || describeOperation(op, model.shapes, model.tools, operations);
    return {
      level: 'warning' as const,
      text:
        failure.message === 'stopped'
          ? `${name}: stopped before it was worked out, so the G-code leaves it out (“Work it out” in the toolbar)`
          : failure.kind === 'routing'
            ? `${name}: couldn't be worked out (${failure.message}), so the G-code leaves it out`
            : `${name}: its cuts couldn't be kept out of the tabs (${failure.message}), so it cuts through them and parts may come loose`,
      operationId,
    };
  });
}
