import { FormlyFieldConfig } from '@ngx-formly/core';
import {
  ballNoseWidth,
  Cut,
  FeedsAndSpeeds,
  feedsAndSpeeds,
  FluteType,
  machineOf,
  vBitWidth,
  cuttingMaterial,
  materialById,
} from '../../../cam/feeds-speeds';
import { numberIn, resolvedItem } from '../variables/field';
import { rootModel } from '../shapes/describe';
import { routingTool, type ToolType } from '../tools';
import { depthPerStep, totalDepth } from './depth-steps';

/** Flutes a tool has when it doesn't say. */
export const DEFAULT_FLUTES = 2;

/**
 * The cut an operation makes with its tool, for working out feeds and
 * speeds: its heaviest, usually the first pass of a step (a slot). Both
 * resolved; `operations` for what it borrows (an inlay plug its v-carve's
 * depth). Null when there's no telling.
 */
export function operationCut(
  op: any,
  tool: Partial<ToolType> | undefined,
  operations: readonly any[],
): Cut | null {
  if (tool?.bitType === 'tapered-ball-nose') {
    // What cuts is the ball at its tip: fed as a ball nose that wide (the
    // taper above it only makes it stiffer).
    tool = {
      ...tool,
      bitType: 'ball-nose',
      diameter: Math.min(
        tool.diameter ?? 0,
        2 * Math.max(0, tool.tipRadius ?? 0),
      ),
    };
  }
  // A tapered end mill cuts as the V-bit it is.
  tool = tool && routingTool(tool);
  const diameter = tool?.diameter ?? 0;
  if (!op || !(diameter > 0)) {
    return null;
  }
  const flutes = tool?.flutes ?? DEFAULT_FLUTES;
  const bit = tool?.bitType ?? 'end-mill';
  const borrowed = (id: string | undefined) =>
    operations.find((o) => o?.id === id);

  if (op.type === 'flip') {
    // Dowel holes, plunged straight down.
    return { kind: 'drill', diameter, depth: op.dowelDepth ?? 0 };
  }
  if (op.type === 'drill' || bit === 'drill') {
    const peck = op.peck ?? 0;
    return {
      kind: 'drill',
      diameter,
      depth: peck > 0 ? peck : (op.depth ?? 0),
    };
  }
  if (op.type === 'edge-profile') {
    // Its quarter circle takes the edge, at most a radius into it, the
    // depth each pass goes deeper.
    const radius = Math.min(tool?.edgeRadius ?? 0, diameter / 2);
    const total = +op.edgeDepth > 0 ? +op.edgeDepth : radius;
    return {
      kind: 'mill',
      diameter,
      flutes,
      depth: total / Math.max(1, op.passes ?? 1),
      width: Math.max(radius, 0.1),
    };
  }
  if (op.type === 'dovetail' || bit === 'dovetail') {
    // A slot as wide as its tip (a key's passes take as much).
    const depth = Math.min(op.depth ?? 0, tool?.dovetailHeight ?? Infinity);
    return {
      kind: 'mill',
      diameter,
      flutes,
      depth: depth / Math.max(1, op.passes ?? 1),
      width: diameter,
    };
  }
  if (bit === 'keyhole' || op.type === 'keyhole') {
    // The head cuts a slot as tall as it is.
    const depth = tool?.headHeight ?? diameter / 2;
    return { kind: 'mill', diameter, flutes, depth, width: diameter };
  }

  // How deep each pass goes, how much of the bit's width it takes and how
  // deep the bit goes in all (a V-bit or ball nose cuts its widest there).
  let depth: number;
  let reach = 0;
  let engagement = 1;
  switch (op.type) {
    case 'pocket':
    case 'flat':
    case 'rest':
      depth = depthPerStep(op);
      reach = totalDepth(op);
      engagement = op.toolEngagement ?? 1;
      break;
    case 'v-carve-clear':
    case 'image-engrave-clear':
    case 'relief-rough':
    case 'rotary-round':
      depth = op.depthPerStep ?? 0;
      engagement = op.toolEngagement ?? 1;
      break;
    case 'helix':
      depth = op.pitch ?? 0;
      reach = op.depth ?? 0;
      break;
    case 'v-carve':
      depth = vCarveDepth(op, tool);
      break;
    case 'inlay-plug':
      depth = vCarveDepth(borrowed(op.vcarveOperationId), tool);
      break;
    case 'relief':
      // Down a slope the bit cuts as deep as its tip goes into it: no
      // deeper than the relief, and a ball nose no more than its radius.
      depth = Math.min(op.reliefDepth ?? 0, diameter / 2);
      engagement = op.toolEngagement ?? 1;
      break;
    case 'image-engrave':
      // Its deepest, where the image is black (or white, inverted).
      depth = vCarveDepth(
        { maxDepth: Math.max(op.darkDepth ?? 0, op.lightDepth ?? 0) },
        tool,
      );
      break;
    case 'chamfer': {
      // One flank of the V cuts the bevel.
      const half = ((tool?.vAngle ?? 90) * Math.PI) / 360;
      const width = op.chamferWidth ?? 0;
      const total = width / Math.tan(half) + (op.extraDepth ?? 0);
      depth = total / Math.max(1, op.passes ?? 1);
      const cutting = widthAt(tool, total);
      return {
        kind: 'mill',
        diameter: cutting,
        flutes,
        depth,
        width: Math.min(cutting, width + (tool?.tipDiameter ?? 0) / 2),
        ...edgeOf(tool, cutting),
      };
    }
    default:
      // Profiles and flat plugs cut a slot each step.
      depth = depthPerStep(op);
      reach = totalDepth(op);
  }
  if (op.type === 'flat' && !(depth > 0)) {
    // Surfacing a skim: a light pass.
    depth = 0.5;
  }
  const cutting = widthAt(tool, Math.max(depth, reach));
  return {
    kind: 'mill',
    diameter: cutting,
    flutes,
    depth,
    width: Math.min(1, Math.max(0, engagement)) * cutting,
    // A pocket's first pass and corners take the whole width.
    loadWidth: cutting,
    ...edgeOf(tool, cutting),
    ...fluteOf(tool),
  };
}

/**
 * For a bit whose edge slopes in the cut, cutting `cutting` mm wide: its
 * diameter (the chip load goes with it) and how much the slope thins the
 * chip (`Cut.edge`). Nothing for an end mill's straight side.
 */
function edgeOf(
  tool: Partial<ToolType> | undefined,
  cutting: number,
): { toolDiameter: number; edge: number } | Record<string, never> {
  const diameter = tool?.diameter ?? 0;
  switch (tool?.bitType) {
    case 'v-bit':
      // The flank, V/2 off the axis, all the way up.
      return {
        toolDiameter: diameter,
        edge: Math.cos(((tool.vAngle ?? 90) * Math.PI) / 360),
      };
    case 'ball-nose':
      // Thickest at the top of the cut, where the ball is widest.
      return { toolDiameter: diameter, edge: cutting / diameter };
    default:
      return {};
  }
}

/** An end mill's flute type, when it says (and a compression bit's tip). */
function fluteOf(
  tool: Partial<ToolType> | undefined,
): { flute: FluteType; upcutLength?: number } | Record<string, never> {
  const bit = tool?.bitType ?? 'end-mill';
  if (bit !== 'end-mill' || !tool?.fluteType) {
    return {};
  }
  const upcut = tool.upcutLength ?? 0;
  return tool.fluteType === 'compression' && upcut > 0
    ? { flute: tool.fluteType, upcutLength: upcut }
    : { flute: tool.fluteType };
}

/** How wide the bit cuts `depth` deep. */
function widthAt(tool: Partial<ToolType> | undefined, depth: number): number {
  const diameter = tool?.diameter ?? 0;
  switch (tool?.bitType) {
    case 'v-bit':
      return vBitWidth(
        diameter,
        tool.vAngle ?? 90,
        tool.tipDiameter ?? 0,
        depth,
      );
    case 'ball-nose':
      return ballNoseWidth(diameter, depth);
    default:
      return diameter;
  }
}

/** How deep a v-carve goes: its max depth, never past the V. */
function vCarveDepth(op: any, tool: Partial<ToolType> | undefined): number {
  const half = ((tool?.vAngle ?? 90) * Math.PI) / 360;
  const cone =
    ((tool?.diameter ?? 0) - (tool?.tipDiameter ?? 0)) / 2 / Math.tan(half);
  if (!op || op.unlimitedDepth || !(op.maxDepth > 0)) {
    return cone;
  }
  return Math.min(op.maxDepth, cone);
}

/** The list (`repeat`) field `field` is in, and the item's field in it. */
function listItem(field: FormlyFieldConfig) {
  let item: FormlyFieldConfig | undefined = field;
  while (item?.parent && item.parent.type !== 'repeat') {
    item = item.parent;
  }
  return item?.parent ? { list: item.parent, item } : undefined;
}

/** A top-level list of the form (`tools`, `operations`). */
function topList(field: FormlyFieldConfig, key: string) {
  let root = field;
  while (root.parent) root = root.parent;
  return root.fieldGroup?.find((f) => f.key === key);
}

/** What the stock is, from any field in the form. */
function stockMaterial(field: FormlyFieldConfig) {
  return materialById(rootModel(field)?.stock?.material);
}

/** The machine the G-code section names, from any field in the form. */
function gcodeMachine(field: FormlyFieldConfig) {
  const gcode = rootModel(field)?.gcode;
  const specs = Object.fromEntries(
    Object.entries(gcode?.machineSpecs ?? {}).map(([key, value]) => [
      key,
      numberIn(field, value as any),
    ]),
  );
  return machineOf({ machine: gcode?.machine, machineSpecs: specs });
}

/** The feeds and speeds the operation `field` belongs to would cut at. */
function suggestion(field: FormlyFieldConfig): FeedsAndSpeeds | null {
  const found = listItem(field);
  const toolsList = topList(field, 'tools');
  if (!found || !toolsList) {
    return null;
  }
  const { list, item } = found;
  const op = resolvedItem(list, item.model);
  const tool = (toolsList.model ?? []).find((t: any) => t?.id === op?.toolId);
  if (!tool) {
    return null;
  }
  const operations = (list.model ?? []).map((o: any) => resolvedItem(list, o));
  const cut = operationCut(op, resolvedItem(toolsList, tool), operations);
  return (
    cut &&
    feedsAndSpeeds(
      cut,
      gcodeMachine(field),
      cuttingMaterial(stockMaterial(field)),
    )
  );
}

/** How the worked-out values come about, in a line. */
function describe(result: FeedsAndSpeeds | null): string {
  if (!result) {
    return 'needs a tool with a diameter';
  }
  const chip = Math.round(result.chipLoad * 1000) / 1000;
  const per = result.feedRate === undefined ? 'per turn' : 'per tooth';
  return [`${chip} mm chip ${per}`, ...result.notes].join('; ');
}

/** The overrides the calculation fills in. */
export type CalculatedKey = 'feedRate' | 'plungeFeedRate' | 'spindleSpeed';

/**
 * A checkbox (`autoFeeds`): while it's on, the operation's feed rate, plunge
 * rate and spindle speed are worked out for its tool, how it cuts, the
 * stock's material and the G-code section's machine, and kept up to date as any
 * of them changes (see `calculatedFeedExpressions`).
 */
export const autoFeedsField: FormlyFieldConfig = {
  key: 'autoFeeds',
  type: 'boolean',
  defaultValue: true,
  expressions: {
    'props.label': (field: FormlyFieldConfig) =>
      `calculate for ${stockMaterial(field).name}`,
    'props.description': (field: FormlyFieldConfig) =>
      field.model?.autoFeeds
        ? `${gcodeMachine(field).name}: ${describe(suggestion(field))}`
        : 'from the tool (diameter, flutes), the cut (depth per step, engagement), the material (stock section) and the machine (G-code section)',
  },
};

/**
 * For the input of `key`: while `autoFeeds` is on, read-only and holding
 * the worked-out value (empty where there's none, a drill's feed rate).
 */
export function calculatedFeedExpressions(
  key: CalculatedKey,
): NonNullable<FormlyFieldConfig['expressions']> {
  return {
    'props.readonly': (field: FormlyFieldConfig) => !!field.model?.autoFeeds,
    [`model.${key}`]: (field: FormlyFieldConfig) => {
      const own = field.model?.[key];
      if (!field.model?.autoFeeds) {
        return own;
      }
      const result = suggestion(field);
      return result ? (result[key] ?? null) : own;
    },
  };
}
