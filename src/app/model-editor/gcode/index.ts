import { FormlyFieldConfig } from '@ngx-formly/core';
import {
  CONTROLLERS,
  DEFAULT_GCODE_OPTIONS,
  GcodeOptions,
} from '../../../cam/gcode-options';
import { CURVE_TOLERANCE } from '../../../cam/geometry';
import {
  CUSTOM_MACHINE,
  machineById,
  MACHINES,
  MachineSpecs,
} from '../../../cam/feeds-speeds';
import { onRotary } from '../operations/rotation';
import { rootModel } from '../shapes/describe';

export type ModelType = {
  gcode: GcodeOptions;
};

const d = DEFAULT_GCODE_OPTIONS;

const hideUnlessSpindle = (field: FormlyFieldConfig) => !field.model?.spindle;

/** Whether the machine is described by hand, from any field in the form. */
const customMachine = (field: FormlyFieldConfig) =>
  rootModel(field)?.gcode?.machine === CUSTOM_MACHINE;

/**
 * A machine spec's input: set by hand for a custom machine, else read-only
 * and holding the picked machine's value (kept when switching to custom, to
 * start from).
 */
function specField(
  key: keyof MachineSpecs,
  label: string,
  description: string,
  min: number,
): FormlyFieldConfig {
  return {
    key,
    type: 'number',
    defaultValue: d.machineSpecs?.[key],
    props: { label, description, min, required: true },
    expressions: {
      'props.readonly': (field: FormlyFieldConfig) => !customMachine(field),
      [`model.${key}`]: (field: FormlyFieldConfig) =>
        customMachine(field)
          ? field.model?.[key]
          : machineById(rootModel(field)?.gcode?.machine)[key],
    },
  };
}

export const field: FormlyFieldConfig = {
  key: 'gcode',
  type: 'section',
  defaultValue: {},
  props: {
    label: 'g-code',
    accent: '#475569',
  },
  fieldGroup: [
    {
      key: 'machine',
      type: 'enum',
      defaultValue: d.machine,
      props: {
        label: 'machine',
        description: 'what operations’ feeds & speeds are worked out for',
        required: true,
        options: [
          ...MACHINES.map((machine) => ({
            value: machine.id,
            label: machine.name,
          })),
          { value: CUSTOM_MACHINE, label: 'custom (set its specs below)' },
        ],
      },
    },
    {
      wrappers: ['group'],
      props: {
        label: 'machine specs',
        collapsible: true,
        startOpen: (model: any) => model?.machine === CUSTOM_MACHINE,
      },
      expressions: {
        'props.description': (field: FormlyFieldConfig) =>
          customMachine(field) ? 'set by hand' : 'the machine’s, read-only',
      },
      fieldGroup: [
        {
          key: 'machineSpecs',
          defaultValue: d.machineSpecs,
          fieldGroup: [
            specField('minRpm', 'min spindle speed', 'RPM', 1),
            specField('maxRpm', 'max spindle speed', 'RPM', 1),
            specField(
              'maxFeed',
              'max feed rate',
              'mm/min: the fastest it cuts without losing steps or chattering',
              1,
            ),
            specField('maxPlunge', 'max plunge rate', 'mm/min', 1),
            specField(
              'slotDepth',
              'full-load slot',
              '× the bit’s diameter: the deepest slot it cuts at the full chip load; heavier cuts take a thinner chip',
              0.01,
            ),
            specField(
              'maxSlotDepth',
              'max slot depth',
              'mm: the full-load slot’s depth at most',
              0.1,
            ),
            specField(
              'nutDiameter',
              'collet nut Ø',
              'mm across: checked against the material (with each tool’s stickout)',
              1,
            ),
          ],
        },
      ],
    },
    {
      key: 'controller',
      type: 'enum',
      defaultValue: d.controller,
      props: {
        label: 'controller',
        description:
          'what runs the G-code: what it doesn’t take is written another way (FluidNC and grbl get drilling cycles as plain moves)',
        required: true,
        options: CONTROLLERS.map((c) => ({ value: c.id, label: c.name })),
      },
    },
    {
      wrappers: ['group'],
      props: {
        label: 'feeds & speeds',
        collapsible: true,
        startOpen: () => true,
      },
      fieldGroup: [
        {
          key: 'carveFeedRate',
          type: 'number',
          defaultValue: d.carveFeedRate,
          props: {
            label: 'feed rate',
            description: 'for tools without their own',
            min: 1,
            required: true,
          },
        },
        {
          key: 'plungeFeedRate',
          type: 'number',
          defaultValue: d.plungeFeedRate,
          props: {
            label: 'plunge fr',
            description: 'for tools without their own',
            min: 1,
            required: true,
          },
        },
        {
          key: 'rapidRate',
          type: 'number',
          defaultValue: d.rapidRate,
          props: {
            label: 'rapid speed',
            description:
              'how fast your machine moves with G0; only for the time estimate',
            min: 1,
            required: true,
          },
        },
        {
          key: 'spindle',
          type: 'boolean',
          defaultValue: d.spindle,
          props: {
            label: 'control the spindle (M3 / M5)',
          },
        },
        {
          key: 'spindleSpeed',
          type: 'number',
          defaultValue: d.spindleSpeed,
          props: {
            label: 'spindle speed',
            min: 0,
            required: true,
          },
          expressions: { hide: hideUnlessSpindle },
        },
        {
          key: 'spindleDelay',
          type: 'number',
          defaultValue: d.spindleDelay,
          props: {
            label: 'spin-up wait',
            description: 'to wait after starting the spindle (G4)',
            min: 0,
            required: true,
          },
          expressions: { hide: hideUnlessSpindle },
        },
      ],
    },
    {
      wrappers: ['group'],
      props: {
        label: 'moves',
        collapsible: true,
      },
      fieldGroup: [
        {
          key: 'safetyHeight',
          type: 'number',
          defaultValue: d.safetyHeight,
          props: {
            label: 'safe height',
            description: 'for rapid moves and tool changes, mm above the stock',
            min: 0.1,
            required: true,
          },
        },
        {
          key: 'optimizeTravel',
          type: 'boolean',
          defaultValue: d.optimizeTravel,
          props: {
            label: 'shorten travel between cuts',
            description:
              "cut each operation's shapes nearest first (holes before the outline around them) instead of in the order they come",
          },
        },
      ],
    },
    {
      wrappers: ['group'],
      props: {
        label: 'rotary axis',
        description:
          'how the controller names and turns it; safe height is raised to clear the stock’s corners as it turns',
        collapsible: true,
      },
      expressions: { hide: (field: FormlyFieldConfig) => !onRotary(field) },
      fieldGroup: [
        {
          key: 'rotaryAxis',
          type: 'enum',
          defaultValue: d.rotaryAxis,
          props: {
            label: 'letter',
            description: 'the axis’ name in the G-code (in degrees)',
            required: true,
            options: [
              { value: 'A', label: 'A' },
              { value: 'B', label: 'B' },
              { value: 'C', label: 'C' },
            ],
          },
        },
        {
          key: 'rotaryFeed',
          type: 'enum',
          defaultValue: d.rotaryFeed,
          props: {
            label: 'wrapped feeds',
            description:
              'how cuts that turn the axis as they go are given their speed',
            required: true,
            options: [
              {
                value: 'compensated',
                label: 'F worked out per move (any controller)',
              },
              { value: 'inverse-time', label: 'inverse time (G93)' },
            ],
          },
        },
        {
          key: 'rotaryReversed',
          type: 'boolean',
          defaultValue: d.rotaryReversed,
          props: {
            label: 'turns the other way',
            description:
              'tick if a positive angle turns the top of the stock towards +Y (axis along X) or −X (along Y)',
          },
        },
      ],
    },
    {
      wrappers: ['group'],
      props: {
        label: 'program',
        description: 'start, tool changes, end',
        collapsible: true,
      },
      fieldGroup: [
        {
          key: 'header',
          type: 'boolean',
          defaultValue: d.header,
          props: {
            label:
              'start with G90 G21 G17 G94 G40 G80 (absolute, mm, XY plane, feed per minute, no cutter offset or cycle)',
          },
        },
        {
          key: 'toolChange',
          type: 'enum',
          defaultValue: d.toolChange,
          props: {
            label: 'tool changes',
            required: true,
            options: [
              { value: 'pause', label: 'pause (M0) to change by hand' },
              {
                value: 'm6',
                label:
                  'T<n> M6 (a tool changer, or the controller set up for it)',
              },
              { value: 'none', label: 'none' },
            ],
          },
        },
        {
          key: 'skipSingleToolChange',
          type: 'boolean',
          defaultValue: d.skipSingleToolChange,
          props: {
            label: 'skip tool changes when only one tool is used',
          },
          expressions: {
            hide: (field: FormlyFieldConfig) =>
              field.model?.toolChange === 'none',
          },
        },
        {
          key: 'operationComments',
          type: 'boolean',
          defaultValue: d.operationComments,
          props: {
            label: 'describe each operation in a comment',
            description:
              'e.g. ; Operation 2: pocket 5 mm · circle Ø20 · T1 Ø6 mm end mill',
          },
        },
        {
          key: 'returnHome',
          type: 'boolean',
          defaultValue: d.returnHome,
          props: {
            label: 'return to X0 Y0 at the end',
          },
        },
      ],
    },
    {
      wrappers: ['group'],
      props: {
        label: 'precision',
        collapsible: true,
      },
      fieldGroup: [
        {
          key: 'curveTolerance',
          type: 'number',
          defaultValue: d.curveTolerance,
          props: {
            label: 'curve precision',
            description:
              'how closely SVG and text curves (fitted with arcs) and anything stretched into an ellipse are followed; circles and arcs are exact; smaller is smoother but slower',
            min: CURVE_TOLERANCE.min,
            max: CURVE_TOLERANCE.max,
            required: true,
          },
        },
        {
          key: 'geometryDecimals',
          type: 'enum',
          defaultValue: d.geometryDecimals,
          props: {
            label: 'geometry precision',
            description:
              'the smallest distance told apart: where cuts are split, edges found and points merged; finer is slower',
            required: true,
            options: [
              { value: 1, label: '0.1 mm' },
              { value: 2, label: '0.01 mm' },
              { value: 3, label: '0.001 mm' },
              { value: 4, label: '0.0001 mm' },
            ],
          },
        },
        {
          key: 'decimals',
          type: 'number',
          defaultValue: d.decimals,
          props: {
            label: 'decimal places',
            min: 0,
            max: 6,
            required: true,
          },
          validators: { validation: ['whole-number'] },
        },
        {
          key: 'arcs',
          type: 'boolean',
          defaultValue: d.arcs,
          props: {
            label: 'write curves as arcs (G2 / G3)',
            description:
              'much shorter files and smoother motion; turn off for controllers without arc support',
          },
        },
      ],
    },
  ],
};
