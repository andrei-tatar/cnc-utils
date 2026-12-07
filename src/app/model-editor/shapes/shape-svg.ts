import { FormlyFieldConfig } from '@ngx-formly/core';
import { svgLayersField } from './shape-layers';

export interface ModelType {
  type: 'svg';
  svg: string;
  /** Name of the file the SVG was loaded from (display only). */
  fileName?: string;
  /**
   * The Inkscape layers to import (`src/cam/svg-layers.ts`); none: all but
   * those hidden in Inkscape.
   */
  svgLayers?: string[];
}

const field: FormlyFieldConfig = {
  fieldGroup: [
    {
      key: 'fileName',
      type: 'hidden',
    },
    {
      key: 'svg',
      type: 'file',
      props: {
        label: 'file',
        accept: '.svg,image/svg+xml',
        fileNameKey: 'fileName',
        required: true,
      },
    },
    svgLayersField(),
  ],
  expressions: {
    hide: (field: FormlyFieldConfig) => {
      return field.model?.type !== Definition.type;
    },
  },
};

export const Definition = {
  type: 'svg',
  label: 'svg',
  fieldGroup: field,
} as const;
