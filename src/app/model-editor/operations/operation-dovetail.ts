import { FormlyFieldConfig } from '@ngx-formly/core';

/** A dovetail groove, or the key that fits it (see `routeDovetail`). */
export interface ModelType {
  type?: 'dovetail';
  dovetailMode: 'groove' | 'key';
  /** How deep the tip runs (mm): no deeper than the bit's head. */
  depth: number;
  /** Key: how much narrower than the groove (mm, in all). */
  dovetailPlay: number;
  passes: number;
  direction: 'climb' | 'conventional';
}

const field: FormlyFieldConfig = {
  fieldGroup: [
    {
      key: 'dovetailMode',
      type: 'enum',
      defaultValue: 'groove',
      props: {
        label: 'cut',
        required: true,
        options: [
          {
            value: 'groove',
            label: 'a groove along the shape’s lines',
          },
          {
            value: 'key',
            label: 'a key along them, to slide into that groove',
          },
        ],
      },
    },
    {
      key: 'depth',
      type: 'number',
      defaultValue: 6,
      props: {
        label: 'depth',
        min: 0,
        description:
          'how deep the tip runs, no deeper than the bit’s head; a key fits a groove cut as deep, its board laid face down on the other',
        required: true,
      },
    },
    {
      key: 'dovetailPlay',
      type: 'number',
      defaultValue: 0.2,
      props: {
        label: 'play',
        min: 0,
        description: 'how much narrower than the groove the key is, in all',
        required: true,
      },
      expressions: {
        hide: (field: FormlyFieldConfig) => field.model?.dovetailMode !== 'key',
      },
    },
    {
      key: 'passes',
      type: 'number',
      defaultValue: 1,
      props: {
        label: 'passes',
        min: 1,
        description:
          'the bit plunges where each line starts: clear most of a groove with a straight bit first',
        required: true,
      },
      validators: { validation: ['whole-number'] },
    },
    {
      key: 'direction',
      type: 'enum',
      defaultValue: 'climb',
      props: {
        label: 'direction',
        required: true,
        options: [
          { value: 'climb', label: 'climb' },
          { value: 'conventional', label: 'conventional' },
        ],
      },
      expressions: {
        hide: (field: FormlyFieldConfig) => field.model?.dovetailMode !== 'key',
      },
    },
  ],
  expressions: {
    hide: (field: FormlyFieldConfig) => field.model?.type !== Definition.type,
  },
};

export const Definition = {
  type: 'dovetail',
  label: 'dovetail groove / key',
  fieldGroup: field,
} as const;
