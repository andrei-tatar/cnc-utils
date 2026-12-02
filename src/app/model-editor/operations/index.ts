import { AbstractControl } from '@angular/forms';
import { FormlyFieldConfig } from '@ngx-formly/core';
import { numberIn, resolvedModelOf } from '../variables/field';
import { allShapes, rootModel, shapeLabel } from '../shapes/describe';
import {
  allTools,
  BitType,
  EDGE_BITS,
  ROUND_CUTTERS,
  numberedToolLabel,
  SIDE_CUTTING,
} from '../tools';
import { allOperations, describeOperation } from './describe';
import {
  operationFeedsAndSpeeds,
  ToolOverrides,
} from '../tools/feeds-and-speeds';
import { autoFeedsField, calculatedFeedExpressions } from './feeds-calculator';
import {
  belongsToAnother,
  onBack,
  onRotary,
  onTable,
  operationRotation,
} from './rotation';
import { isTurned } from '../../../cam/rotary';

import {
  Definition as PocketDefinition,
  ModelType as PocketModelType,
} from './operation-pocket';

import {
  Definition as FlatDefinition,
  ModelType as FlatModelType,
} from './operation-flat';

import {
  Definition as ProfileDefinition,
  ModelType as ProfileModelType,
} from './operation-profile';

import {
  Definition as VCarveDefinition,
  ModelType as VCarveModelType,
} from './operation-vcarve';

import {
  Definition as VCarveClearDefinition,
  ModelType as VCarveClearModelType,
} from './operation-vcarve-clear';

import {
  Definition as DrillDefinition,
  ModelType as DrillModelType,
} from './operation-drill';

import {
  Definition as HelixDefinition,
  ModelType as HelixModelType,
} from './operation-helix';

import {
  Definition as ChamferDefinition,
  ModelType as ChamferModelType,
} from './operation-chamfer';
import {
  Definition as EdgeProfileDefinition,
  ModelType as EdgeProfileModelType,
} from './operation-edge-profile';
import {
  Definition as DovetailDefinition,
  ModelType as DovetailModelType,
} from './operation-dovetail';

import {
  Definition as InlayDefinition,
  ModelType as InlayModelType,
} from './operation-inlay';

import {
  Definition as RestDefinition,
  ModelType as RestModelType,
} from './operation-rest';

import {
  Definition as FlatPlugDefinition,
  ModelType as FlatPlugModelType,
} from './operation-flat-plug';

import {
  Definition as KeyholeDefinition,
  ModelType as KeyholeModelType,
} from './operation-keyhole';

import {
  Definition as ImageEngraveDefinition,
  ModelType as ImageEngraveModelType,
} from './operation-image-engrave';

import {
  Definition as ImageEngraveClearDefinition,
  ModelType as ImageEngraveClearModelType,
} from './operation-image-engrave-clear';

import {
  Definition as ReliefDefinition,
  ModelType as ReliefModelType,
} from './operation-relief';

import {
  Definition as ReliefRoughDefinition,
  ModelType as ReliefRoughModelType,
} from './operation-relief-rough';

import {
  Definition as RotateDefinition,
  ModelType as RotateModelType,
} from './operation-rotate';

import {
  Definition as RotaryRoundDefinition,
  ModelType as RotaryRoundModelType,
} from './operation-rotary-round';

import {
  Definition as FlipDefinition,
  ModelType as FlipModelType,
} from './operation-flip';

import {
  ModelType as RotaryRepeatModelType,
  repeatAngles,
  rotaryRepeatDefinition,
} from './operation-rotary-repeat';
import { NO_TOOL, ROTARY_REPEAT } from './flatten';

const operations = [
  PocketDefinition,
  ProfileDefinition,
  RestDefinition,
  FlatPlugDefinition,
  FlatDefinition,
  DrillDefinition,
  HelixDefinition,
  KeyholeDefinition,
  ChamferDefinition,
  EdgeProfileDefinition,
  DovetailDefinition,
  VCarveDefinition,
  VCarveClearDefinition,
  InlayDefinition,
  ImageEngraveDefinition,
  ImageEngraveClearDefinition,
  ReliefDefinition,
  ReliefRoughDefinition,
  RotaryRoundDefinition,
  RotateDefinition,
  FlipDefinition,
];

/** Rotate steps and rotary repeats: no tool, no shape, nothing cut. */
/** A relief that carves a 3D model shape. */
const modelRelief = (field: FormlyFieldConfig) =>
  field.model?.type === 'relief' && field.model?.reliefSource === 'model';

const cutsNothing = (field: FormlyFieldConfig) =>
  NO_TOOL.has(field.model?.type);

/** Rounding the stock cuts the stock itself: no shape. */
const roundsStock = (field: FormlyFieldConfig) =>
  field.model?.type === RotaryRoundDefinition.type;

/** A flip step only uses a tool for its dowel holes, and never a shape. */
const isFlip = (field: FormlyFieldConfig) =>
  field.model?.type === FlipDefinition.type;
const noTool = (field: FormlyFieldConfig) =>
  cutsNothing(field) || (isFlip(field) && !field.model?.dowels);

/** What an operation of `type` is called in the editor. */
export function operationLabel(type: string | undefined): string {
  return (
    typesIn(false).find((o) => o.type === type)?.label ?? type ?? 'operation'
  );
}

// The bits each operation works with (and how to say so when it doesn't).
const allowedBits: Record<
  string,
  { bits: readonly BitType[]; needs: string } | undefined
> = {
  [PocketDefinition.type]: {
    bits: SIDE_CUTTING,
    needs: 'a cutter, not a drill',
  },
  [ProfileDefinition.type]: {
    bits: SIDE_CUTTING,
    needs: 'a cutter, not a drill',
  },
  [FlatDefinition.type]: { bits: SIDE_CUTTING, needs: 'a cutter, not a drill' },
  [RestDefinition.type]: { bits: ROUND_CUTTERS, needs: 'an end mill' },
  [HelixDefinition.type]: { bits: ROUND_CUTTERS, needs: 'an end mill' },
  [VCarveDefinition.type]: {
    bits: ['v-bit', 'tapered-end-mill'],
    needs: 'a V-bit (or a tapered end mill)',
  },
  [InlayDefinition.type]: { bits: ['v-bit'], needs: 'a V-bit' },
  [ChamferDefinition.type]: { bits: ['v-bit'], needs: 'a V-bit' },
  [EdgeProfileDefinition.type]: {
    bits: EDGE_BITS,
    needs: 'a roundover or cove bit',
  },
  [DovetailDefinition.type]: { bits: ['dovetail'], needs: 'a dovetail bit' },
  [VCarveClearDefinition.type]: { bits: ROUND_CUTTERS, needs: 'an end mill' },
  [FlatPlugDefinition.type]: { bits: ROUND_CUTTERS, needs: 'an end mill' },
  [KeyholeDefinition.type]: { bits: ['keyhole'], needs: 'a keyhole bit' },
  [ImageEngraveDefinition.type]: {
    bits: ['v-bit', 'tapered-end-mill'],
    needs: 'a V-bit (or a tapered end mill)',
  },
  [ImageEngraveClearDefinition.type]: {
    bits: ROUND_CUTTERS,
    needs: 'an end mill',
  },
  [ReliefDefinition.type]: {
    bits: [...SIDE_CUTTING, 'tapered-ball-nose', 'tapered-end-mill'],
    needs: 'a ball nose (or another cutter, not a drill)',
  },
  [ReliefRoughDefinition.type]: { bits: ROUND_CUTTERS, needs: 'an end mill' },
  [RotaryRoundDefinition.type]: { bits: ROUND_CUTTERS, needs: 'an end mill' },
  [FlipDefinition.type]: {
    bits: [...ROUND_CUTTERS, 'drill'],
    needs: 'a drill or an end mill for the dowel holes',
  },
};

/** What an operation of `type` needs for a tool, e.g. "a V-bit". */
export function operationNeeds(type: string): string | undefined {
  return allowedBits[type]?.needs;
}

function allowsBit(type: string, bit: BitType) {
  return allowedBits[type]?.bits.includes(bit) ?? true;
}

// Operations that take their shape from another operation.
const borrowsShape = new Set<string>([
  VCarveClearDefinition.type,
  InlayDefinition.type,
  RestDefinition.type,
  FlatPlugDefinition.type,
  ImageEngraveClearDefinition.type,
  ReliefRoughDefinition.type,
]);

export type ModelType = {
  operations: Array<
    {
      id: string;
      expanded: boolean;
      name?: string;
      /** Left out of the G-code (and so the preview). */
      disabled?: boolean;
      toolId: string;
      shapeId: string;
      /**
       * Wrapped round a round stock: drawn unrolled, across the axis is
       * round it (see `rotate` in gcode-builder.ts). Not a routing input.
       */
      wrap?: boolean;
    } & ToolOverrides &
      (
        | PocketModelType
        | FlatModelType
        | ProfileModelType
        | VCarveModelType
        | VCarveClearModelType
        | DrillModelType
        | HelixModelType
        | ChamferModelType
        | EdgeProfileModelType
        | DovetailModelType
        | InlayModelType
        | RestModelType
        | KeyholeModelType
        | FlatPlugModelType
        | ImageEngraveModelType
        | ImageEngraveClearModelType
        | ReliefModelType
        | ReliefRoughModelType
        | RotaryRoundModelType
        | FlipModelType
        | RotateModelType
        | RotaryRepeatModelType
      )
  >;
};

/** The operations list's settings (the outer list, or a repeat's own). */
function listProps(inner: boolean): FormlyFieldConfig['props'] {
  return {
    label: 'operations',
    itemLabel: 'operation',
    describeItem: (operation: any, field: FormlyFieldConfig) =>
      describeOperation(
        operation,
        allShapes(field),
        allTools(field),
        allOperations(field),
      ),
    accent: '#059669',
    // With the stock on a rotary axis, how far it's turned for each
    // operation (by the rotate steps above it), or how many angles a
    // rotary repeat cuts at.
    itemTag: (operation: any, field: FormlyFieldConfig) => {
      // A two-sided job: what's cut on the back.
      if (onTable(field) && !inner) {
        return operation?.type !== FlipDefinition.type &&
          onBack(operation, rootModel(field)?.operations ?? [])
          ? 'back'
          : null;
      }
      if (!onRotary(field) || inner || operation?.type === 'rotate') {
        return null;
      }
      if (operation?.type === ROTARY_REPEAT) {
        return `×${repeatAngles(operation).length}`;
      }
      const angle = operationRotation(
        operation,
        rootModel(field)?.operations ?? [],
        (value) => numberIn(field, value as any),
      );
      return isTurned(angle) ? `A${Math.round(angle * 1000) / 1000}` : null;
    },
    // A repeat's list isn't a section: nothing to fold away.
    collapsible: !inner,
    clonable: true,
    toggle: {
      key: 'disabled',
      icon: 'switch',
      onTitle: 'Disable: leave out of the G-code and preview',
      offTitle: 'Disabled — click to include in the G-code again',
    },
  };
}

/** Types of operation that can go in a list (a repeat's: no rotating). */
function typesIn(inner: boolean) {
  return inner ? operations : [...operations, rotaryRepeat];
}

/** An operation's fields (in the outer list, or inside a rotary repeat). */
function operationFields(inner: boolean): FormlyFieldConfig[] {
  const types = typesIn(inner);
  return [
    {
      key: 'id',
      type: 'hidden',
    },
    {
      key: 'disabled',
      type: 'hidden',
      defaultValue: false,
    },
    {
      key: 'expanded',
      type: 'hidden',
      defaultValue: false,
    },
    {
      key: 'name',
      type: 'input',
      props: {
        label: 'name',
      },
      expressions: {
        'props.placeholder': (field: FormlyFieldConfig) =>
          describeOperation(
            resolvedModelOf(field),
            allShapes(field),
            allTools(field),
            allOperations(field),
          ),
      },
    },
    {
      key: 'toolId',
      type: 'enum',
      props: {
        label: 'tool',
        required: true,
      },
      validators: {
        toolExists: {
          expression: (control: AbstractControl, field: FormlyFieldConfig) =>
            !control.value ||
            allTools(field).some((t) => t.id === control.value),
          message: 'This tool was deleted — pick another one',
        },
      },
      expressions: {
        hide: noTool,
        'props.options': (field: FormlyFieldConfig) =>
          allTools(field).map((tool) => ({
            value: tool.id,
            label: numberedToolLabel(tool, numberIn(field, tool.index)),
          })),
      },
    },
    {
      key: 'shapeId',
      type: 'enum',
      props: {
        label: 'shape',
        required: true,
      },
      validators: {
        shapeExists: {
          expression: (control: AbstractControl, field: FormlyFieldConfig) =>
            !control.value ||
            allShapes(field).some((s) => s.id === control.value),
          message: 'This shape was deleted — pick another one',
        },
      },
      expressions: {
        // Clearing, inlay plugs and rest machining use the shape of the
        // operation they belong to.
        hide: (field: FormlyFieldConfig) =>
          borrowsShape.has(field.model?.type) ||
          cutsNothing(field) ||
          roundsStock(field) ||
          isFlip(field),
        // A relief of a 3D model carves round the model unless it's given
        // a shape to carve within.
        'props.required': (field: FormlyFieldConfig) => !modelRelief(field),
        'props.label': (field: FormlyFieldConfig) =>
          modelRelief(field) ? 'carve within' : 'shape',
        'props.options': (field: FormlyFieldConfig) => {
          const shapes = allShapes(field);
          return [
            ...(modelRelief(field)
              ? [{ value: null, label: 'the model’s rectangle, and a margin' }]
              : []),
            ...shapes.map((shape) => ({
              value: shape.id,
              label: shapeLabel(shape, shapes),
            })),
          ];
        },
      },
    },
    {
      key: 'type',
      type: 'enum',
      props: {
        label: 'type',
        required: true,
        // Every type, until the expression below narrows them to the ones
        // the operation's tool and the stock allow.
        options: types.map((t) => ({ value: t.type, label: t.label })),
      },
      validators: {
        bitType: {
          expression: (control: AbstractControl, field: FormlyFieldConfig) => {
            const tool = allTools(field).find(
              (t) => t.id === field.model?.toolId,
            );
            return (
              !tool ||
              noTool(field) ||
              allowsBit(control.value, tool.bitType ?? 'end-mill')
            );
          },
          message: (_: unknown, field: FormlyFieldConfig) => {
            const type = field.formControl?.value;
            const label = types.find((o) => o.type === type)?.label;
            return `${label ?? type} needs ${allowedBits[type]?.needs ?? 'another tool'}`;
          },
        },
      },
      expressions: {
        'props.options': (field: FormlyFieldConfig) => {
          const tool = allTools(field).find(
            (t) => t.id === field.model?.toolId,
          );
          const bitType = tool?.bitType ?? 'end-mill';
          return types
            .filter(
              (t) =>
                t.type === field.model?.type ||
                // Rotating only with the stock on a rotary axis, and not
                // inside a rotary repeat; turning the board over only with
                // it on the table.
                (NO_TOOL.has(t.type)
                  ? !inner && onRotary(field)
                  : t.type === RotaryRoundDefinition.type
                    ? !inner && onRotary(field) && allowsBit(t.type, bitType)
                    : t.type === FlipDefinition.type
                      ? !inner && onTable(field)
                      : allowsBit(t.type, bitType)),
            )
            .map((t) => ({ value: t.type, label: t.label }));
        },
      },
    },
    {
      key: 'wrap',
      type: 'boolean',
      defaultValue: false,
      props: {
        label: 'wrap round the stock',
      },
      expressions: {
        // A clearing (or rest machining) is wrapped as what it clears for.
        hide: (field: FormlyFieldConfig) =>
          cutsNothing(field) ||
          roundsStock(field) ||
          !onRotary(field) ||
          belongsToAnother(field.model?.type),
        'props.description': (field: FormlyFieldConfig) => {
          const stock = rootModel(field)?.stock;
          const alongY = stock?.rotaryAlong === 'y';
          const n = (value: unknown) => numberIn(field, value as any) ?? 0;
          // On a cylinder, its surface; on a box, the circle its corners
          // turn in, depth below that.
          const round = stock?.shape === 'cylinder';
          const r = round
            ? n(stock?.diameter) / 2
            : Math.hypot(
                n(alongY ? stock?.width : stock?.height) / 2,
                n(stock?.thickness) / 2,
              );
          const half = Math.round(Math.PI * r * 10) / 10;
          return `draw it unrolled: ${alongY ? 'X' : 'Y'} runs round the stock, the axis line on top, ±${half} mm either side to go all round${
            round
              ? ''
              : `; on the circle its corners turn in (Ø${Math.round(r * 20) / 10}), depth below that`
          }`;
        },
      },
    },
    ...types.map((t) => t.fieldGroup),
    // Only these ramp into their cuts.
    withHide(
      noTool,
      operationFeedsAndSpeeds(
        { field: autoFeedsField, expressions: calculatedFeedExpressions },
        [
          PocketDefinition.type,
          ProfileDefinition.type,
          VCarveDefinition.type,
          VCarveClearDefinition.type,
          RestDefinition.type,
          ChamferDefinition.type,
          EdgeProfileDefinition.type,
          InlayDefinition.type,
          FlatPlugDefinition.type,
          ImageEngraveClearDefinition.type,
          ReliefRoughDefinition.type,
          RotaryRoundDefinition.type,
        ],
      ),
    ),
  ];
}

/** What a rotary repeat cuts at each angle: a list of its own. */
const innerList: FormlyFieldConfig = {
  key: 'operations',
  type: 'repeat',
  defaultValue: [],
  props: {
    ...listProps(true),
    label: 'cut at each angle',
  },
  fieldArray: { fieldGroup: operationFields(true) },
};

const rotaryRepeat = rotaryRepeatDefinition(innerList);

export const field: FormlyFieldConfig = {
  key: 'operations',
  type: 'repeat',
  defaultValue: [],
  props: listProps(false),
  fieldArray: { fieldGroup: operationFields(false) },
};

/** `field`, also hidden when `hide` says so. */
function withHide(
  hide: (field: FormlyFieldConfig) => boolean,
  field: FormlyFieldConfig,
): FormlyFieldConfig {
  const own = field.expressions?.['hide'];
  return {
    ...field,
    expressions: {
      ...field.expressions,
      hide: (f: FormlyFieldConfig) =>
        hide(f) || (typeof own === 'function' ? !!own(f) : !!own),
    },
  };
}
