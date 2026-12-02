import { reliefShapeId } from '../model-editor/operations/operation-relief';
import {
  ModelType,
  OperationParameters,
  OperationType,
  ToolParameters,
} from '../model-editor/model';
import { routingTool, toolLabel, toolNumber } from '../model-editor/tools';
import { withOverrides } from '../model-editor/tools/feeds-and-speeds';
import {
  Clearing,
  clearingsBefore,
  FlatPlugSource,
  flatPlugSource,
  ImageEngraveSource,
  imageEngraveSource,
  PlugSource,
  plugSource,
  ReliefSource,
  reliefSource,
  RestSource,
  restSource,
  VCarveSource,
  vCarveSource,
} from './vcarve-source';
import { DowelHoles, dowelHoles } from './flip';
import { jobFlip } from '../model-editor/operations/rotation';
import { resolveStock } from '../../cam/stock';

/** How an operation's tool appears in the G-code. */
export type ToolInfo = {
  /** The tool's index (T1, T2, …), not its place in the list. */
  number: number;
  label: string;
  spindleSpeed?: number;
  /** Empty means the G-code section's defaults. */
  feedRate?: number;
  plungeFeedRate?: number;
};

/** An operation resolved against the rest of the model. */
export type OperationInputs = {
  operationParameters: OperationParameters;
  /**
   * The shape it cuts (a v-carve clearing's is its v-carve's, an inlay
   * plug's its pocket's, rest machining's its pocket's).
   */
  shapeId: string;
  /** Its tool's routing parameters, with the operation's overrides. */
  toolParameters: ToolParameters | null;
  source: VCarveSource | null;
  plug: PlugSource | null;
  rest: RestSource | null;
  flatPlug: FlatPlugSource | null;
  /** For an image engraving's clearing: the engraving. */
  imageEngrave: ImageEngraveSource | null;
  /** For a relief's roughing: the relief. */
  relief: ReliefSource | null;
  /** For a flip step: the dowel holes it drills first, if it does. */
  dowels: DowelHoles | null;
  /**
   * For a v-carve or inlay plug: the end mills clearing for it first (see
   * clearingsBefore).
   */
  clearings: Clearing[];
  toolInfo: ToolInfo | null;
  enabled: boolean;
};

export function operationInputs(
  {
    id,
    expanded: _,
    name: __,
    shapeId,
    toolId,
    disabled,
    feedRate,
    plungeFeedRate,
    spindleSpeed,
    rampMode,
    rampAngle,
    autoFeeds: ___,
    wrap: ____,
    ...operationParameters
  }: OperationType,
  {
    tools,
    operations,
    stock,
  }: Pick<ModelType, 'tools' | 'operations'> & {
    stock?: ModelType['stock'];
  },
): OperationInputs {
  // A tapered end mill cuts as the V-bit it is (a flat tip, the V twice
  // its taper), except in a relief, which carves with its own shape (and
  // steps over a share of its tip).
  const asVBits = tools.map(routingTool);
  const own = operationParameters.type === 'relief' ? tools : asVBits;
  // The operation's own feeds and speeds win over its tool's.
  const found = own.find((t) => t.id === toolId);
  const tool =
    found &&
    withOverrides(found, {
      feedRate,
      plungeFeedRate,
      spindleSpeed,
      rampMode,
      rampAngle,
    });
  // Spindle speed and feed rates only affect the G-code text, not the
  // routing.
  const toolParameters: ToolParameters | null = tool
    ? (({
        id: _,
        expanded: __,
        name: ___,
        index: _______,
        spindleSpeed: ____,
        feedRate: _____,
        plungeFeedRate: ______,
        fluteLength: ________,
        stickout: __________,
        flutes: _________,
        fluteType: ___________,
        upcutLength: ____________,
        ...parameters
      }) => parameters)(tool)
    : null;

  // V-carve clearing borrows its shape, bit and depths from the v-carve it
  // clears for, so it follows any change made there.
  const source = vCarveSource(operationParameters, operations, asVBits);
  const plug = plugSource(
    { ...operationParameters, toolId },
    operations,
    asVBits,
  );
  const rest = restSource(operationParameters, operations, asVBits);
  const flatPlug = flatPlugSource(operationParameters, operations, asVBits);
  const imageEngrave = imageEngraveSource(
    operationParameters,
    operations,
    asVBits,
  );
  const relief = reliefSource(operationParameters, operations);
  const dowels = flipDowels(operationParameters, operations, stock);

  const toolInfo: ToolInfo | null = tool
    ? {
        // (Its place in the list, when it has no index: the tool itself.)
        number: toolNumber(
          tools.find((t) => t.id === toolId)!,
          tools,
        ),
        label: toolLabel(tool),
        spindleSpeed: tool.spindleSpeed || undefined,
        feedRate: tool.feedRate || undefined,
        plungeFeedRate: tool.plungeFeedRate || undefined,
      }
    : null;

  return {
    operationParameters,
    shapeId:
      (source ?? plug ?? rest ?? flatPlug ?? imageEngrave ?? relief)?.shapeId ??
      (operationParameters.type === 'relief'
        ? (reliefShapeId({ ...operationParameters, shapeId }) ?? shapeId)
        : shapeId),
    toolParameters,
    source,
    plug,
    rest,
    flatPlug,
    imageEngrave,
    relief,
    dowels,
    clearings:
      operationParameters.type === 'v-carve' ||
      operationParameters.type === 'inlay-plug'
        ? clearingsBefore(id, operations, tools)
        : [],
    toolInfo,
    enabled: !disabled,
  };
}

/** A flip step's dowel holes (see `dowelHoles`): null when it drills none. */
function flipDowels(
  operation: OperationParameters,
  operations: ModelType['operations'],
  stock: ModelType['stock'] | undefined,
): DowelHoles | null {
  if (operation.type !== 'flip' || !operation.dowels || !stock) {
    return null;
  }
  const resolved = resolveStock(stock);
  const along = jobFlip(operations, resolved);
  return along
    ? dowelHoles(resolved, along, operation.dowelInset, operation.dowelDepth)
    : null;
}
