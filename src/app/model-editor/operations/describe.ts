import { reliefShapeId } from './operation-relief';
import { FormlyFieldConfig } from '@ngx-formly/core';
import { rootModel, shapeLabel } from '../shapes/describe';
import { numberedToolLabel, ToolType } from '../tools';
import { totalDepth } from './depth-steps';
import { flatOperations } from './flatten';
import { anglesLabel, repeatAngles } from './operation-rotary-repeat';

/**
 * All operations in the model, those inside rotary repeats too (after
 * theirs), from any field in the form.
 */
export function allOperations(field: FormlyFieldConfig | undefined): any[] {
  return flatOperations(rootModel(field)?.operations);
}

/** A readable name built from the operation's settings, shape and tool. */
export function describeOperation(
  operation: any,
  shapes: Array<{ id?: string; name?: string; type?: string }>,
  tools: ToolType[],
  operations: any[] = [],
): string {
  const mm = (value: number) => `${Math.round(value * 100) / 100} mm`;
  const total = (start: number, depth: number) =>
    mm((+start || 0) + (+depth || 0));
  // Operations that cut in steps (see depth-steps.ts).
  const stepped = (op: any) =>
    total(
      op.startDepth,
      totalDepth({
        depthMode: op.depthMode,
        depth: +op.depth || 0,
        steps: +op.steps || 0,
      }),
    );

  let what: string;
  switch (operation?.type) {
    case 'pocket':
      what = `pocket${operation.strategy === 'raster' ? ' raster' : ''} ${stepped(operation)}`;
      break;
    case 'profile':
      what = `profile${partLabel(operation.mode)} ${operation.side ?? ''} ${stepped(operation)}`;
      break;
    case 'flat':
      what = `flat ${stepped(operation)}`;
      break;
    case 'v-carve':
      what = `v-carve${partLabel(operation.mode)} ${
        operation.unlimitedDepth ? 'full V' : `≤${mm(operation.maxDepth ?? 0)}`
      }`;
      break;
    case 'v-carve-clear':
      what = 'v-carve roughing';
      break;
    case 'drill':
      what = `drill ${total(operation.startDepth, operation.depth)}${
        operation.peck > 0 ? ` peck ${mm(operation.peck)}` : ''
      }`;
      break;
    case 'helix':
      what = `helical bore ${total(operation.startDepth, operation.depth)}`;
      break;
    case 'keyhole':
      what = `keyhole ${total(operation.startDepth, operation.depth)} × ${mm(+operation.slotLength || 0)}`;
      break;
    case 'chamfer':
      what = `chamfer ${mm(operation.chamferWidth ?? 0)}`;
      break;
    case 'edge-profile':
      what = `${
        tools.find((t) => t.id === operation.toolId)?.bitType === 'cove'
          ? 'cove'
          : 'roundover'
      }${+operation.edgeDepth > 0 ? ` ${mm(+operation.edgeDepth)} deep` : ''}`;
      break;
    case 'dovetail':
      what = `dovetail ${operation.dovetailMode === 'key' ? 'key' : 'groove'} ${mm(+operation.depth || 0)}`;
      break;
    case 'inlay-plug':
      what = 'inlay plug';
      break;
    case 'rest':
      what = `rest machining ${stepped(operation)}`;
      break;
    case 'image-engrave':
      what = `image engraving ≤${mm(+operation.darkDepth || 0)}`;
      break;
    case 'image-engrave-clear':
      what = 'image engraving clearing';
      break;
    case 'relief':
      what = `3D relief ${mm(+operation.reliefDepth || 0)}`;
      break;
    case 'relief-rough':
      what = '3D relief roughing';
      break;
    case 'flat-plug':
      what = `flat inlay plug ${stepped(operation)}`;
      break;
    case 'flip': {
      const along = operation.flipAlong === 'y' ? 'Y' : 'X';
      if (!operation.dowels) {
        return `turn the board over along ${along}`;
      }
      what = `turn the board over along ${along}, dowel holes first`;
      break;
    }
    case 'rotary-round':
      what = `round the stock to Ø${Math.round((+operation.roundDiameter || 0) * 100) / 100}`;
      break;
    case 'rotate':
      return `rotate to ${Math.round((+operation.angle || 0) * 1000) / 1000}°`;
    case 'rotary-repeat': {
      const count = (operation.operations ?? []).length;
      return `rotary repeat: ${count} operation${count === 1 ? '' : 's'} at ${anglesLabel(
        repeatAngles(operation),
      )}`;
    }
    default:
      what = operation?.type ?? 'operation';
  }

  const shapeId = borrowedShapeId(operation, operations);
  const shape = shapes.find((s) => s.id === shapeId);
  const tool = tools.find((t) => t.id === operation?.toolId);
  return [
    what,
    shape && shapeLabel(shape, shapes),
    tool && numberedToolLabel(tool),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** " holes" / " outlines" for an operation limited to part of its shape. */
function partLabel(mode: 'both' | 'holes' | 'contours' | undefined) {
  return mode === 'holes' ? ' holes' : mode === 'contours' ? ' outlines' : '';
}

/**
 * The shape an operation cuts: its own, or (clearing, inlay plugs, rest
 * machining) that of the operation it belongs to.
 */
export function borrowedShapeId(
  operation: any,
  operations: any[],
  depth = 0,
): string | undefined {
  const from =
    operation?.type === 'v-carve-clear' || operation?.type === 'inlay-plug'
      ? operation.vcarveOperationId
      : operation?.type === 'rest' || operation?.type === 'flat-plug'
        ? operation.pocketOperationId
        : operation?.type === 'image-engrave-clear'
          ? operation.engraveOperationId
          : operation?.type === 'relief-rough'
            ? operation.reliefOperationId
            : null;
  if (!from) {
    // A relief of a 3D model needs no shape of its own to carve within.
    return operation?.type === 'relief'
      ? reliefShapeId(operation)
      : operation?.shapeId;
  }
  const other = operations.find((o) => o.id === from);
  // A clearing for an inlay plug borrows twice; never loop.
  return depth < 3 ? borrowedShapeId(other, operations, depth + 1) : undefined;
}
