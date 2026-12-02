import { FormlyFieldConfig } from '@ngx-formly/core';
import { AbstractControl } from '@angular/forms';
import { numberIn, resolvedItem, resolvedModelOf } from '../variables/field';
import { rootModel } from '../shapes/describe';
import { toolFeedsAndSpeeds } from './feeds-and-speeds';
import type {
  HeaderAction,
  ItemDialog,
} from '../components/array-type-component';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import type { FluteType } from '../../../cam/feeds-speeds';

export type BitType =
  | 'end-mill'
  | 'ball-nose'
  | 'tapered-ball-nose'
  | 'bull-nose'
  | 'v-bit'
  | 'drill'
  | 'keyhole'
  | 'roundover'
  | 'cove'
  | 'tapered-end-mill'
  | 'dovetail';

/** Bits that shape an edge as they run along it (see `edge-profile`). */
export const EDGE_BITS: readonly BitType[] = ['roundover', 'cove'];

/** Bits that cut sideways (everything but a drill). */
export const SIDE_CUTTING: readonly BitType[] = [
  'end-mill',
  'ball-nose',
  'bull-nose',
  'v-bit',
];
/** Bits with a round body that clear area (no V, no drill point). */
export const ROUND_CUTTERS: readonly BitType[] = [
  'end-mill',
  'ball-nose',
  'bull-nose',
];

export const FLUTE_TYPE_LABELS: Record<FluteType, string> = {
  upcut: 'upcut',
  downcut: 'downcut',
  compression: 'compression',
  straight: 'straight',
  roughing: 'roughing',
};

export const BIT_TYPE_LABELS: Record<BitType, string> = {
  'end-mill': 'end mill',
  'ball-nose': 'ball nose',
  'tapered-ball-nose': 'tapered ball nose',
  'bull-nose': 'bull nose',
  'v-bit': 'v-bit',
  drill: 'drill',
  keyhole: 'keyhole',
  roundover: 'roundover',
  cove: 'cove bit',
  'tapered-end-mill': 'tapered end mill',
  dovetail: 'dovetail bit',
};

const hideUnlessBit = (type: BitType) => (field: FormlyFieldConfig) =>
  field.model?.bitType !== type;
const hideUnlessVBit = hideUnlessBit('v-bit');

export type ToolType = {
  id: string;
  expanded: boolean;

  name?: string;
  /**
   * Its number in the G-code (`T<index>`), whatever its place in the list.
   * Unique among the project's tools.
   */
  index?: number;
  bitType?: BitType;
  diameter: number;
  vAngle: number;
  tipDiameter: number;
  /** Bull nose: the radius of its rounded corners (mm). */
  cornerRadius?: number;
  /** Drill: the angle of its point (degrees, 118 for most twist drills). */
  pointAngle?: number;
  /**
   * Tapered ball nose: the radius of the ball at its tip (mm). Its
   * `diameter` is where the taper is widest (usually the shank's).
   */
  tipRadius?: number;
  /**
   * Tapered ball nose and tapered end mill: how far its side leans off the
   * axis (degrees).
   */
  taperAngle?: number;
  /**
   * Roundover: the radius of the round it leaves; cove bit: of the hollow
   * (mm). Its tip is `diameter` less twice that across.
   */
  edgeRadius?: number;
  /** Dovetail bit: how far its side leans in from the tip (degrees). */
  dovetailAngle?: number;
  /** Dovetail bit: how tall its cutting head is (mm). */
  dovetailHeight?: number;
  /** How many cutting edges it has (2 when not set): for feeds and speeds. */
  flutes?: number;
  /**
   * End mill: upcut, downcut, compression, straight or roughing flutes (not set: cut as an
   * upcut): for feeds and speeds.
   */
  fluteType?: FluteType | null;
  /**
   * Compression end mill: how far up from the tip its flutes spiral
   * upwards (mm; not set: taken as its diameter). A first pass no deeper
   * than that is noted with the worked-out feeds.
   */
  upcutLength?: number | null;
  /** How long its cutting edge is (mm): deeper cuts are flagged. */
  fluteLength?: number | null;
  /**
   * How far it sticks out of the collet nut (mm): where the nut would come
   * down onto the material is flagged.
   */
  stickout?: number | null;
  /** Keyhole: the diameter of the neck above its head (mm). */
  neckDiameter?: number;
  /** Keyhole: how tall its head is (mm). */
  headHeight?: number;
  /** Optional; overrides the G-code section's carve feed rate. */
  feedRate?: number | null;
  /** Optional; overrides the G-code section's plunge feed rate. */
  plungeFeedRate?: number | null;
  /** Optional; overrides the G-code section's spindle speed. */
  spindleSpeed?: number | null;
  /**
   * Ramp down into cuts along the toolpath instead of plunging (pocket,
   * profile, v-carve and v-carve clearing).
   */
  ramp?: boolean;
  /** Degrees below horizontal. */
  rampAngle?: number;
};

export type ModelType = {
  tools: Array<ToolType>;
};

/** All tools in the model, from any field in the form. */
export function allTools(field: FormlyFieldConfig | undefined): ToolType[] {
  return rootModel(field)?.tools ?? [];
}

/** The tool's own name, or one built from its settings. */
export function toolLabel(tool: Partial<ToolType> | undefined): string {
  return tool?.name || describeTool(tool);
}

/**
 * The tool's number in the G-code: its index, or for a tool without one,
 * its position in the list (from 1).
 */
export function toolNumber(tool: ToolType, tools: readonly ToolType[]): number {
  return typeof tool.index === 'number' ? tool.index : tools.indexOf(tool) + 1;
}

/** The lowest index no tool in `tools` has, from 1. */
export function freeToolIndex(
  tools: readonly Partial<ToolType>[],
  index: (tool: Partial<ToolType>) => number | undefined = (tool) =>
    typeof tool?.index === 'number' ? tool.index : undefined,
): number {
  const taken = new Set(tools.map(index));
  let free = 1;
  while (taken.has(free)) free++;
  return free;
}

/**
 * The tool's name for the editor: its index then its label, e.g.
 * "T2 Ø6 mm end mill". `index` is the worked-out index, when the tool's
 * own may be an expression.
 */
export function numberedToolLabel(
  tool: Partial<ToolType> | undefined,
  index: unknown = tool?.index,
): string {
  const label = toolLabel(tool);
  return typeof index === 'number' && Number.isFinite(index)
    ? `T${index} ${label}`
    : label;
}

/**
 * The diameter a relief's stepover is a share of: the ball at the tip of a
 * tapered ball nose (that's what cuts the surface), else the bit's own.
 */
export function stepoverDiameter(
  tool: Pick<
    Partial<ToolType>,
    'bitType' | 'diameter' | 'tipRadius' | 'tipDiameter'
  >,
): number {
  const diameter = tool.diameter ?? 0;
  if (tool.bitType === 'tapered-end-mill') {
    // Its flat tip (a pointed one: the whole bit).
    const tip = Math.max(0, tool.tipDiameter ?? 0);
    return tip > 0 ? Math.min(diameter, tip) : diameter;
  }
  return tool.bitType === 'tapered-ball-nose'
    ? Math.min(diameter, 2 * Math.max(0, tool.tipRadius ?? 0))
    : diameter;
}

/**
 * The tool as routing takes it: a tapered end mill is a V-bit with a flat
 * tip, its V twice the taper (the same shape), so everything a V-bit cuts
 * it cuts; it keeps its own name for the G-code. Others as they are.
 */
export function routingTool<T extends Partial<ToolType>>(tool: T): T {
  if (tool?.bitType !== 'tapered-end-mill') return tool;
  return {
    ...tool,
    name: tool.name || describeTool(tool),
    bitType: 'v-bit',
    vAngle: 2 * Math.max(0, tool.taperAngle ?? 0),
    tipDiameter: Math.max(0, tool.tipDiameter ?? 0),
  };
}

/** The width of a dovetail bit's neck: its tip narrowed up its head. */
export function dovetailNeck(
  tool: Pick<
    Partial<ToolType>,
    'diameter' | 'dovetailAngle' | 'dovetailHeight'
  >,
): number {
  const lean = Math.tan(((tool.dovetailAngle ?? 0) * Math.PI) / 180);
  return Math.max(
    0,
    (tool.diameter ?? 0) - 2 * Math.max(0, tool.dovetailHeight ?? 0) * lean,
  );
}

/** The other tool with the same index as the one `field` belongs to. */
function sameIndexTool(field: FormlyFieldConfig): ToolType | undefined {
  const index = numberIn(field, field.formControl?.value);
  if (index === undefined) {
    return undefined;
  }
  return allTools(field).find(
    (tool) =>
      tool !== field.model &&
      tool?.id !== field.model?.id &&
      numberIn(field, tool?.index) === index,
  );
}

/** A readable name built from the tool's settings, e.g. "Ø6 mm 60° v-bit". */
export function describeTool(tool: Partial<ToolType> | undefined): string {
  const parts: string[] = [];
  if (tool?.diameter) {
    parts.push(`Ø${tool.diameter} mm`);
  }
  switch (tool?.bitType) {
    case 'v-bit':
      if (tool.vAngle) {
        parts.push(`${tool.vAngle}°`);
      }
      parts.push('v-bit');
      if (tool.tipDiameter) {
        parts.push(`(${tool.tipDiameter} mm tip)`);
      }
      break;
    case 'bull-nose':
      parts.push('bull nose');
      if (tool.cornerRadius) {
        parts.push(`r${tool.cornerRadius}`);
      }
      break;
    case 'tapered-ball-nose':
      if (tool.tipRadius) {
        parts.push(`R${tool.tipRadius}`);
      }
      if (tool.taperAngle) {
        parts.push(`${tool.taperAngle}°`);
      }
      parts.push('tapered ball nose');
      break;
    case 'ball-nose':
    case 'drill':
      parts.push(BIT_TYPE_LABELS[tool.bitType]);
      break;
    case 'roundover':
    case 'cove':
      if (tool.edgeRadius) {
        parts.push(`R${tool.edgeRadius}`);
      }
      parts.push(BIT_TYPE_LABELS[tool.bitType]);
      break;
    case 'tapered-end-mill':
      if (tool.taperAngle) {
        parts.push(`${tool.taperAngle}°`);
      }
      parts.push('tapered end mill');
      if (tool.tipDiameter) {
        parts.push(`(${tool.tipDiameter} mm tip)`);
      }
      break;
    case 'dovetail':
      if (tool.dovetailAngle) {
        parts.push(`${tool.dovetailAngle}°`);
      }
      parts.push('dovetail bit');
      break;
    case 'keyhole':
      parts.push('keyhole');
      if (tool.neckDiameter) {
        parts.push(`(neck Ø${tool.neckDiameter})`);
      }
      break;
    default:
      if (tool?.fluteType && FLUTE_TYPE_LABELS[tool.fluteType]) {
        parts.push(FLUTE_TYPE_LABELS[tool.fluteType]);
      }
      parts.push('end mill');
  }
  return parts.join(' ');
}

export const field: FormlyFieldConfig = {
  key: 'tools',
  type: 'repeat',
  defaultValue: [],
  props: {
    label: 'tools',
    itemLabel: 'tool',
    describeItem: describeTool,
    // Tools are known by their index: T2 in the G-code.
    itemPrefix: (tool: Partial<ToolType>) =>
      typeof tool?.index === 'number' ? `T${tool.index}` : '',
    accent: '#ea580c',
    collapsible: true,
    // Edited in a dialog, beside a drawing of the bit.
    itemDialog: {
      aside: () =>
        import('./tool-preview.component').then((m) => m.ToolPreviewComponent),
    } satisfies ItemDialog,
    headerActions: [
      {
        label: 'Library',
        title: 'Tool library: tools kept for every project',
        async run({ injector, field, items, add }) {
          const { ToolLibraryDialogComponent } =
            await import('../components/tool-library-dialog.component');
          const ref = injector.get(NgbModal).open(ToolLibraryDialogComponent, {
            centered: true,
            scrollable: true,
            ariaLabelledBy: 'library-title',
          });
          Object.assign(ref.componentInstance, {
            // As they are now: the live list fills in an added tool later.
            // Expressions are worked out: the library has no variables.
            projectTools: structuredClone(
              items.map((tool) => resolvedItem(field, tool)),
            ),
            // A library tool keeps its index unless a tool here has it;
            // then it gets a free one.
            addToProject: ({ index, ...tool }: Partial<ToolType>) => {
              const free =
                index !== undefined &&
                !items.some((t) => numberIn(field, t?.index) === index);
              return add(free ? { ...tool, index } : tool);
            },
          });
          ref.result.catch(() => {});
        },
      } satisfies HeaderAction,
    ],
  },
  fieldArray: {
    fieldGroup: [
      {
        key: 'id',
        type: 'hidden',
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
            describeTool(resolvedModelOf(field)),
        },
      },
      {
        key: 'index',
        type: 'number',
        props: {
          label: 'tool index',
          description: 'its number in the G-code: T1, T2, …',
          min: 1,
          required: true,
        },
        validators: {
          validation: ['whole-number'],
          uniqueIndex: {
            expression: (_: AbstractControl, field: FormlyFieldConfig) =>
              !sameIndexTool(field),
            message: (_: unknown, field: FormlyFieldConfig) =>
              `“${toolLabel(sameIndexTool(field))}” has this index too`,
          },
        },
        hooks: {
          // A new tool gets the lowest index no other tool has.
          onInit: (field: FormlyFieldConfig) => {
            const value = field.formControl?.value;
            if (value === undefined || value === null || value === '') {
              field.formControl?.setValue(
                freeToolIndex(
                  allTools(field).filter((tool) => tool !== field.model),
                  (tool) => numberIn(field, tool?.index),
                ),
              );
            }
          },
        },
      },
      {
        key: 'bitType',
        type: 'enum',
        defaultValue: 'end-mill',
        props: {
          label: 'bit type',
          required: true,
          options: [
            { value: 'end-mill', label: 'end mill (flat)' },
            { value: 'ball-nose', label: 'ball nose' },
            { value: 'tapered-ball-nose', label: 'tapered ball nose' },
            { value: 'bull-nose', label: 'bull nose (rounded corners)' },
            { value: 'v-bit', label: 'v-bit / chamfer / engraving' },
            { value: 'drill', label: 'drill' },
            { value: 'keyhole', label: 'keyhole (T-slot) cutter' },
            { value: 'roundover', label: 'roundover (corner rounding)' },
            { value: 'cove', label: 'cove bit' },
            { value: 'tapered-end-mill', label: 'tapered end mill' },
            { value: 'dovetail', label: 'dovetail bit' },
          ],
        },
      },
      {
        key: 'diameter',
        type: 'number',
        defaultValue: 3,
        props: {
          label: 'diameter',
          required: true,
        },
        expressions: {
          'props.description': (field: FormlyFieldConfig) =>
            ({
              'tapered-ball-nose':
                'mm, where the taper is widest (usually the shank’s)',
              'tapered-end-mill':
                'mm, where the taper is widest (usually the shank’s)',
              keyhole: 'mm, across the head',
              roundover: 'mm, its widest: across the top of the round',
              cove: 'mm, its widest: across the top of the hollow',
              dovetail: 'mm, at its tip (its widest)',
            })[field.model?.bitType as string],
        },
      },
      {
        key: 'tipRadius',
        type: 'number',
        defaultValue: 0.5,
        props: {
          min: 0,
          label: 'tip radius',
          description: 'the ball at the tip: R0.5 is a 1 mm ball',
          required: true,
        },
        validators: {
          withinDiameter: {
            expression: (
              control: AbstractControl,
              field: FormlyFieldConfig,
            ) => {
              const radius = numberIn(field, control.value);
              const diameter = numberIn(field, field.model?.diameter);
              return (
                radius === undefined ||
                diameter === undefined ||
                radius <= diameter / 2 + 1e-9
              );
            },
            message: 'No more than half the diameter',
          },
        },
        expressions: { hide: hideUnlessBit('tapered-ball-nose') },
      },
      {
        key: 'taperAngle',
        type: 'number',
        defaultValue: 5,
        props: {
          min: 0,
          max: 89,
          label: 'taper angle',
          description:
            'per side, between the bit’s side and its axis (half the included angle)',
          required: true,
        },
        expressions: {
          hide: (field: FormlyFieldConfig) =>
            hideUnlessBit('tapered-ball-nose')(field) &&
            hideUnlessBit('tapered-end-mill')(field),
        },
      },
      {
        key: 'vAngle',
        type: 'number',
        defaultValue: 60,
        props: {
          min: 1,
          max: 179,
          label: 'v angle',
          required: true,
        },
        expressions: { hide: hideUnlessVBit },
      },
      {
        key: 'tipDiameter',
        type: 'number',
        defaultValue: 0,
        props: {
          min: 0,
          label: 'tip diameter',
          required: true,
        },
        expressions: {
          hide: (field: FormlyFieldConfig) =>
            hideUnlessVBit(field) && hideUnlessBit('tapered-end-mill')(field),
          'props.description': (field: FormlyFieldConfig) =>
            field.model?.bitType === 'tapered-end-mill'
              ? 'its flat end (0: pointed)'
              : undefined,
        },
      },
      {
        key: 'edgeRadius',
        type: 'number',
        defaultValue: 3,
        props: {
          min: 0,
          label: 'radius',
          required: true,
        },
        validators: {
          withinDiameter: {
            expression: (
              control: AbstractControl,
              field: FormlyFieldConfig,
            ) => {
              const radius = numberIn(field, control.value);
              const diameter = numberIn(field, field.model?.diameter);
              return (
                radius === undefined ||
                diameter === undefined ||
                radius <= diameter / 2 + 1e-9
              );
            },
            message: 'No more than half the diameter',
          },
        },
        expressions: {
          hide: (field: FormlyFieldConfig) =>
            !EDGE_BITS.includes(field.model?.bitType),
          'props.description': (field: FormlyFieldConfig) =>
            field.model?.bitType === 'cove'
              ? 'of the hollow it cuts; its tip is the diameter less twice this'
              : 'of the round it leaves on the edge; its tip is the diameter less twice this',
        },
      },
      {
        key: 'dovetailAngle',
        type: 'number',
        defaultValue: 14,
        props: {
          min: 1,
          max: 45,
          label: 'dovetail angle',
          description:
            'per side, how far its side leans in from the tip (14° for most)',
          required: true,
        },
        expressions: { hide: hideUnlessBit('dovetail') },
      },
      {
        key: 'dovetailHeight',
        type: 'number',
        defaultValue: 12,
        props: {
          min: 0,
          label: 'cutting height',
          description: 'how tall its head is: the deepest it cuts',
          required: true,
        },
        expressions: { hide: hideUnlessBit('dovetail') },
      },
      {
        key: 'cornerRadius',
        type: 'number',
        defaultValue: 0.5,
        props: {
          min: 0,
          label: 'corner radius',
          required: true,
        },
        expressions: { hide: hideUnlessBit('bull-nose') },
      },
      {
        key: 'pointAngle',
        type: 'number',
        defaultValue: 118,
        props: {
          min: 1,
          max: 180,
          label: 'point angle',
          description: '118 for most twist drills, 180 for a flat bottom',
          required: true,
        },
        expressions: { hide: hideUnlessBit('drill') },
      },
      {
        key: 'neckDiameter',
        type: 'number',
        defaultValue: 4.8,
        props: {
          min: 0,
          label: 'neck diameter',
          description: 'the narrow part above the head: the slot’s width',
          required: true,
        },
        expressions: { hide: hideUnlessBit('keyhole') },
      },
      {
        key: 'headHeight',
        type: 'number',
        defaultValue: 3.2,
        props: {
          min: 0,
          label: 'head height',
          description: 'how tall the cutting head is',
          required: true,
        },
        expressions: { hide: hideUnlessBit('keyhole') },
      },
      {
        key: 'flutes',
        type: 'number',
        defaultValue: 2,
        props: {
          min: 1,
          label: 'flutes',
          description: 'cutting edges, for working out feeds and speeds',
          required: true,
        },
        validators: { validation: ['whole-number'] },
      },
      {
        key: 'fluteType',
        type: 'enum',
        props: {
          label: 'flute type',
          placeholder: 'not set',
          description:
            'for feeds and speeds: downcut, compression and (less so) straight are fed slower in slots and deep passes (the chips pack in), roughing takes heavier cuts (less force)',
          options: [
            { value: 'upcut', label: 'upcut' },
            { value: 'downcut', label: 'downcut' },
            {
              value: 'compression',
              label: 'compression (up at the tip, down above)',
            },
            { value: 'straight', label: 'straight (no spiral)' },
            { value: 'roughing', label: 'roughing (chipbreaker)' },
          ],
        },
        expressions: { hide: hideUnlessBit('end-mill') },
      },
      {
        key: 'upcutLength',
        type: 'number',
        props: {
          min: 0,
          label: 'upcut length',
          description:
            'of flute from the tip that spiral upwards; the first pass has to go deeper for a clean top edge (blank: the bit’s diameter)',
        },
        expressions: {
          hide: (field: FormlyFieldConfig) =>
            hideUnlessBit('end-mill')(field) ||
            field.model?.fluteType !== 'compression',
        },
      },
      {
        key: 'fluteLength',
        type: 'number',
        props: {
          min: 0,
          label: 'flute length',
          description:
            'the cutting edge’s length; deeper cuts are flagged (blank: not checked)',
        },
      },
      {
        key: 'stickout',
        type: 'number',
        props: {
          min: 0,
          label: 'sticks out',
          description:
            'from the collet nut to the tip; where the nut would meet the material is flagged (blank: not checked)',
        },
      },
      toolFeedsAndSpeeds,
    ],
  },
};
