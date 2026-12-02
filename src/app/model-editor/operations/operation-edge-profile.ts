import { FormlyFieldConfig } from '@ngx-formly/core';

/** A roundover or cove along the shape's edges (see `routeEdgeProfile`). */
export interface ModelType {
  type?: 'edge-profile';
  /** The shape is a part (shape its outline and holes) or a hole (its rim). */
  profileEdges: 'part' | 'hole';
  /** How deep the tip runs (mm); not set: the bit's radius. */
  edgeDepth?: number | null;
  passes: number;
  direction: 'climb' | 'conventional';
}

const field: FormlyFieldConfig = {
  fieldGroup: [
    {
      key: 'profileEdges',
      type: 'enum',
      defaultValue: 'part',
      props: {
        label: 'the shape is',
        required: true,
        options: [
          { value: 'part', label: 'a part: shape its outline and holes' },
          { value: 'hole', label: 'a hole or pocket: shape its rim' },
        ],
      },
    },
    {
      key: 'edgeDepth',
      type: 'number',
      props: {
        label: 'depth',
        min: 0,
        description:
          'how deep the tip runs (blank: the bit’s radius, a whole quarter circle); less shapes part of the edge, more leaves a step above it',
      },
    },
    {
      key: 'passes',
      type: 'number',
      defaultValue: 1,
      props: { label: 'passes', min: 1, required: true },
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
    },
  ],
  expressions: {
    hide: (field: FormlyFieldConfig) => field.model?.type !== Definition.type,
  },
};

export const Definition = {
  type: 'edge-profile',
  label: 'roundover / cove edge',
  fieldGroup: field,
} as const;
