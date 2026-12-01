import { FormlyFieldConfig } from '@ngx-formly/core';
import { axisEndLabel, DEFAULT_STOCK, StockOptions } from '../../../cam/stock';
import { MaterialGroup, MATERIALS } from '../../../cam/feeds-speeds';
import { EditorState } from '../editor-state';
import { numberIn } from '../variables/field';

const MATERIAL_GROUPS: Record<MaterialGroup, string> = {
  softwood: 'softwoods',
  hardwood: 'hardwoods',
  exotic: 'exotics',
  sheet: 'sheet goods',
  plastic: 'plastics',
  aluminium: 'aluminium',
};

export type ModelType = {
  stock: StockOptions;
};

const d = DEFAULT_STOCK;
const hideUnlessStock = (field: FormlyFieldConfig) => !field.model?.enabled;
const onRotary = (field: FormlyFieldConfig) => field.model?.mount === 'rotary';
const hideUnlessRotary = (field: FormlyFieldConfig) =>
  hideUnlessStock(field) || !onRotary(field);
/** A round blank: only on a rotary axis. */
const isCylinder = (field: FormlyFieldConfig) =>
  onRotary(field) && field.model?.shape === 'cylinder';
/** Whether a cylinder's diameter stands for its size along `axis`. */
const roundAcross = (field: FormlyFieldConfig, axis: 'x' | 'y' | 'z') =>
  isCylinder(field) &&
  (axis === 'z' || (field.model?.rotaryAlong === 'y' ? 'x' : 'y') === axis);

/**
 * Moving the stock onto a rotary axis puts X0 Y0 on the axis (at its lower
 * end: the chuck's, until said otherwise); back on the table, at the
 * design's origin if it was on the axis. Only when the mount is changed
 * here, not when a project is loaded.
 */
function zeroForMount(field: FormlyFieldConfig) {
  // Once the select's control has its new value.
  setTimeout(() => {
    const xyZero = field.parent?.formControl?.get('xyZero');
    if (!xyZero) return;
    const onAxis = ['axis-start', 'axis-end'].includes(xyZero.value);
    if (field.formControl?.value === 'rotary' && !onAxis) {
      xyZero.setValue('axis-start');
    } else if (field.formControl?.value !== 'rotary' && onAxis) {
      xyZero.setValue('design');
    }
  });
}

/**
 * Turning the rotary axis the other way: asks whether to turn the project
 * with it (only when changed here, not when a project is loaded).
 */
function offerToTurn(field: FormlyFieldConfig) {
  // Once the select's control has its new value.
  setTimeout(() => {
    const to = field.formControl?.value === 'y' ? 'y' : 'x';
    const from = to === 'x' ? 'y' : 'x';
    (field.options?.formState as Partial<EditorState>)?.turnProject?.(from, to);
  });
}

/** Turning the stock on sizes it round every operation's cuts. */
function fitStock(field: FormlyFieldConfig, event?: Event) {
  // The change event comes before the control takes the new value.
  if ((event?.target as HTMLInputElement | undefined)?.checked) {
    (field.options?.formState as Partial<EditorState>)?.fitStock?.();
  }
}

export const field: FormlyFieldConfig = {
  key: 'stock',
  type: 'section',
  defaultValue: {},
  props: {
    label: 'stock',
    accent: '#a16207',
  },
  fieldGroup: [
    {
      key: 'enabled',
      type: 'boolean',
      defaultValue: d.enabled,
      props: {
        label: 'set the stock size (shown, and cuts checked against it)',
        description: 'turning it on fits the stock round every operation',
        change: fitStock,
      },
    },
    {
      key: 'mount',
      type: 'enum',
      defaultValue: d.mount,
      props: {
        label: 'held',
        required: true,
        options: [
          { value: 'table', label: 'on the table' },
          { value: 'rotary', label: 'on a rotary axis (4th axis)' },
        ],
        change: zeroForMount,
      },
      expressions: {
        hide: hideUnlessStock,
        'props.description': (field: FormlyFieldConfig) =>
          onRotary(field)
            ? 'centred on the axis; each operation can turn it first'
            : '',
      },
    },
    {
      key: 'rotaryAlong',
      type: 'enum',
      defaultValue: d.rotaryAlong,
      props: {
        label: 'axis along',
        description: 'the machine axis the rotary axis is parallel to',
        required: true,
        options: [
          { value: 'x', label: 'X' },
          { value: 'y', label: 'Y' },
        ],
        change: offerToTurn,
      },
      expressions: {
        hide: (field: FormlyFieldConfig) =>
          hideUnlessStock(field) || !onRotary(field),
      },
    },
    {
      key: 'shape',
      type: 'enum',
      defaultValue: d.shape,
      props: {
        label: 'shape',
        required: true,
        options: [
          { value: 'box', label: 'a box (square or rectangular)' },
          { value: 'cylinder', label: 'a cylinder (round)' },
        ],
      },
      expressions: {
        hide: (field: FormlyFieldConfig) =>
          hideUnlessStock(field) || !onRotary(field),
      },
    },
    {
      key: 'diameter',
      type: 'number',
      defaultValue: d.diameter,
      props: {
        label: 'diameter',
        description: 'mm; its length is set along the axis',
        min: 0,
        required: true,
      },
      expressions: {
        hide: (field: FormlyFieldConfig) =>
          hideUnlessStock(field) || !isCylinder(field),
      },
    },
    {
      key: 'width',
      type: 'number',
      defaultValue: d.width,
      props: {
        label: 'width',
        description: 'mm, along X',
        min: 0,
        required: true,
      },
      expressions: {
        hide: (field: FormlyFieldConfig) =>
          hideUnlessStock(field) || roundAcross(field, 'x'),
        // A cylinder's only other size is along the axis.
        'props.label': (field: FormlyFieldConfig) =>
          isCylinder(field) ? 'length' : 'width',
      },
    },
    {
      key: 'height',
      type: 'number',
      defaultValue: d.height,
      props: {
        label: 'height',
        description: 'mm, along Y',
        min: 0,
        required: true,
      },
      expressions: {
        hide: (field: FormlyFieldConfig) =>
          hideUnlessStock(field) || roundAcross(field, 'y'),
        // A cylinder's only other size is along the axis.
        'props.label': (field: FormlyFieldConfig) =>
          isCylinder(field) ? 'length' : 'height',
      },
    },
    {
      key: 'thickness',
      type: 'number',
      defaultValue: d.thickness,
      props: { label: 'thickness', description: 'mm', min: 0, required: true },
      expressions: {
        hide: (field: FormlyFieldConfig) =>
          hideUnlessStock(field) || roundAcross(field, 'z'),
      },
    },
    {
      key: 'x',
      type: 'number',
      defaultValue: d.x,
      props: {
        label: 'corner x',
        description: 'where the stock’s bottom-left corner is',
        required: true,
      },
      expressions: { hide: hideUnlessStock },
    },
    {
      key: 'y',
      type: 'number',
      defaultValue: d.y,
      props: { label: 'corner y', required: true },
      expressions: { hide: hideUnlessStock },
    },
    {
      key: 'zZero',
      type: 'enum',
      defaultValue: d.zZero,
      props: {
        label: 'Z0 at',
        required: true,
      },
      expressions: {
        hide: hideUnlessStock,
        // The bottom on a rotary axis, or the axis on the table, read as
        // the other (see `stockOffset`).
        'props.options': (field: FormlyFieldConfig) => [
          { value: 'top', label: 'the top of the stock' },
          onRotary(field)
            ? { value: 'axis', label: 'the rotary axis' }
            : { value: 'bottom', label: 'the bottom (spoilboard)' },
        ],
      },
    },
    {
      key: 'xyZero',
      type: 'enum',
      defaultValue: d.xyZero,
      props: {
        label: 'X0 Y0 at',
        required: true,
      },
      expressions: {
        hide: hideUnlessStock,
        // On a rotary axis: on the axis, at the chuck's end of the stock.
        'props.options': (field: FormlyFieldConfig) => {
          const along = field.model?.rotaryAlong === 'y' ? 'y' : 'x';
          return [
            { value: 'design', label: 'the design’s origin' },
            ...(onRotary(field)
              ? (['axis-start', 'axis-end'] as const).map((end) => ({
                  value: end,
                  label: `on the axis, at ${axisEndLabel(along, end)} (the chuck’s)`,
                }))
              : []),
            { value: 'xmin-ymin', label: 'the stock’s bottom-left corner' },
            { value: 'xcenter-ycenter', label: 'the middle of the stock' },
            { value: 'xmax-ymin', label: 'the stock’s bottom-right corner' },
            { value: 'xmin-ymax', label: 'the stock’s top-left corner' },
            { value: 'xmax-ymax', label: 'the stock’s top-right corner' },
          ];
        },
      },
    },
    {
      key: 'chuckDiameter',
      type: 'number',
      props: {
        label: 'chuck diameter',
        description:
          'mm: its jaws, or its body if that’s wider; moves are checked against it (blank: not checked)',
        min: 0,
      },
      expressions: { hide: hideUnlessRotary },
    },
    {
      key: 'chuckEnd',
      type: 'enum',
      defaultValue: 'start',
      props: { label: 'chuck at', required: true },
      expressions: {
        hide: (field: FormlyFieldConfig) =>
          hideUnlessRotary(field) ||
          !((numberIn(field, field.model?.chuckDiameter) ?? 0) > 0),
        'props.options': (field: FormlyFieldConfig) => {
          const along = field.model?.rotaryAlong === 'y' ? 'y' : 'x';
          return (['start', 'end'] as const).map((end) => ({
            value: end,
            label: axisEndLabel(along, `axis-${end}`),
          }));
        },
      },
    },
    {
      key: 'chuckGrip',
      type: 'number',
      props: {
        label: 'jaws on the stock',
        description: 'mm: how far the chuck’s jaws reach along the stock',
        min: 0,
      },
      expressions: {
        hide: (field: FormlyFieldConfig) =>
          hideUnlessRotary(field) ||
          !((numberIn(field, field.model?.chuckDiameter) ?? 0) > 0),
      },
    },
    {
      key: 'tailstockDiameter',
      type: 'number',
      props: {
        label: 'tailstock diameter',
        description:
          'mm: its centre and quill, at the other end (blank: none, or not checked)',
        min: 0,
      },
      expressions: { hide: hideUnlessRotary },
    },
    {
      key: 'material',
      type: 'enum',
      defaultValue: d.material,
      props: {
        label: 'material',
        description: 'what the feeds & speeds calculator cuts',
        required: true,
        options: MATERIALS.map((material) => ({
          value: material.id,
          label: material.name,
          group: MATERIAL_GROUPS[material.group],
        })),
      },
    },
  ],
};
