import { FormlyFieldConfig } from '@ngx-formly/core';
import type {
  HeaderAction,
  ItemAction,
} from '../components/array-type-component';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { ShapeExporter } from './shape-export';
import { resolvedModelOf } from '../variables/field';
import { allShapes, describeShape } from './describe';
import { oneShapePerLayer, shapeLayers } from './shape-layers';
import {
  field as transformsField,
  ModelType as TransformsModelType,
} from '../transforms';

import {
  Definition as CircleDefinition,
  ModelType as CircleModelType,
} from './shape-circle';
import {
  Definition as RectangleDefinition,
  ModelType as RectangleModelType,
} from './shape-rectangle';
import {
  Definition as SvgDefinition,
  ModelType as SvgModelType,
} from './shape-svg';
import {
  Definition as LineDefinition,
  ModelType as LineModelType,
} from './shape-line';
import {
  Definition as PathDataDefinition,
  ModelType as PathDataModelType,
} from './shape-pathdata';
import {
  Definition as BooleanDefinition,
  ModelType as BooleanModelType,
} from './shape-boolean';
import {
  Definition as CopyDefinition,
  ModelType as CopyModelType,
} from './shape-copy';
import {
  Definition as TextDefinition,
  ModelType as TextModelType,
} from './shape-text';
import {
  Definition as PointsDefinition,
  ModelType as PointsModelType,
} from './shape-points';
import {
  Definition as SlotDefinition,
  ModelType as SlotModelType,
} from './shape-slot';
import {
  Definition as PolylineDefinition,
  ModelType as PolylineModelType,
} from './shape-polyline';
import {
  Definition as MortisesDefinition,
  ModelType as MortisesModelType,
} from './shape-mortises';
import {
  Definition as DadoDefinition,
  ModelType as DadoModelType,
} from './shape-dado';
import {
  Definition as BoxPanelDefinition,
  ModelType as BoxPanelModelType,
} from './shape-box-panel';
import {
  Definition as TraceDefinition,
  ModelType as TraceModelType,
} from './shape-trace';
import {
  Definition as HingeCupDefinition,
  ModelType as HingeCupModelType,
} from './shape-hinge-cup';
import {
  Definition as BowtieDefinition,
  ModelType as BowtieModelType,
} from './shape-bowtie';
import {
  Definition as NestDefinition,
  ModelType as NestModelType,
} from './shape-nest';
import {
  Definition as NestLayerDefinition,
  ModelType as NestLayerModelType,
} from './shape-nest-layer';
import {
  Definition as Model3dDefinition,
  ModelType as Model3dModelType,
} from './shape-model';

type CommonShape = {
  id: string;
  name?: string;
  expanded: boolean;
  /** Not drawn in the preview (still usable by operations and booleans). */
  hidden?: boolean;
  /**
   * A clamp or other zone to keep the bit away from: drawn in red, and
   * cuts that come within reach of it are flagged.
   */
  clamp?: boolean;
  /**
   * How high a clamp stands above the stock's top (mm): rapid moves lower
   * than that over it are flagged too. Unset: only cuts are checked.
   */
  clampHeight?: number | null;
} & TransformsModelType;

type ShapeType =
  | CircleModelType
  | RectangleModelType
  | SvgModelType
  | LineModelType
  | PathDataModelType
  | BooleanModelType
  | CopyModelType
  | TextModelType
  | PointsModelType
  | SlotModelType
  | PolylineModelType
  | BoxPanelModelType
  | MortisesModelType
  | DadoModelType
  | TraceModelType
  | HingeCupModelType
  | BowtieModelType
  | NestModelType
  | NestLayerModelType
  | Model3dModelType;

export type ModelType = {
  shapes: Array<ShapeType & CommonShape>;
};

const shapes = [
  CircleDefinition,
  RectangleDefinition,
  SlotDefinition,
  PointsDefinition,
  LineDefinition,
  PolylineDefinition,
  PathDataDefinition,
  SvgDefinition,
  TraceDefinition,
  Model3dDefinition,
  TextDefinition,
  BoxPanelDefinition,
  MortisesDefinition,
  DadoDefinition,
  HingeCupDefinition,
  BowtieDefinition,
  BooleanDefinition,
  CopyDefinition,
  NestDefinition,
  NestLayerDefinition,
];

export const field: FormlyFieldConfig = {
  key: 'shapes',
  type: 'repeat',
  defaultValue: [],
  props: {
    label: 'shapes',
    itemLabel: 'shape',
    describeItem: (shape: any, field: FormlyFieldConfig) =>
      describeShape(shape, allShapes(field)),
    accent: '#2563eb',
    collapsible: true,
    clonable: true,
    toggle: {
      key: 'hidden',
      icon: 'eye',
      onTitle: 'Hide in the preview',
      offTitle: 'Hidden in the preview — click to show',
    },
    headerActions: [
      {
        label: 'Import',
        title:
          'Import shapes from a saved project (in this browser or in Firebase), with the operations that cut them',
        icon: 'M8 2.5v7M5 6.5 8 9.5l3-3M2.5 10.5v3h11v-3',
        async run({ injector }) {
          const { ImportPartsDialogComponent } =
            await import('../components/import-parts-dialog.component');
          injector.get(NgbModal).open(ImportPartsDialogComponent, {
            centered: true,
            scrollable: true,
            ariaLabelledBy: 'import-parts-title',
          });
        },
      } satisfies HeaderAction,
    ],
    itemActions: [
      {
        title: 'One shape per layer: a copy for each of the drawing’s layers',
        icon: 'M8 2 14 5 8 8 2 5zM2 8l6 3 6-3M2 11l6 3 6-3',
        shown: (item: any, field: FormlyFieldConfig) =>
          item?.type === 'svg' &&
          shapeLayers(item.id, allShapes(field)).length > 1,
        async run({ injector, item }) {
          // Lazily, as the import dialog's: the configs don't load the app.
          const [{ ModelStore }, { generateId }] = await Promise.all([
            import('../../services/model-store.service'),
            import('../../../util'),
          ]);
          const store = injector.get(ModelStore);
          const model = store.value;
          store.set({
            ...model,
            shapes: await oneShapePerLayer(model.shapes, item.id, generateId),
          });
        },
      } satisfies ItemAction,
      {
        title: 'Export as SVG (mm), e.g. for a laser cutter',
        icon: 'M8 2.5v7.5M4.8 6.8 8 10l3.2-3.2M2.5 11v2.5h11V11',
        run({ injector, item, name }) {
          injector.get(ShapeExporter).exportShapeSvg(item.id, name);
        },
      } satisfies ItemAction,
    ],
  },
  fieldArray: {
    fieldGroup: [
      {
        key: 'id',
        type: 'hidden',
      },
      {
        key: 'hidden',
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
            describeShape(resolvedModelOf(field), allShapes(field)),
        },
      },
      {
        key: 'expanded',
        type: 'hidden',
        defaultValue: false,
      },
      {
        key: 'type',
        type: 'enum',
        props: {
          label: 'type',
          required: true,
          options: shapes.map((t) => ({ value: t.type, label: t.label })),
        },
      },
      ...shapes.map((t) => t.fieldGroup),
      {
        key: 'clamp',
        type: 'boolean',
        defaultValue: false,
        props: {
          label: 'clamp / keep-out zone: flag cuts that come within reach',
        },
      },
      {
        key: 'clampHeight',
        type: 'number',
        props: {
          label: 'clamp height',
          description:
            'above the stock’s top: rapid moves lower than that over it are flagged too (blank: only cuts)',
          min: 0,
        },
        expressions: {
          hide: (field: FormlyFieldConfig) => !field.model?.clamp,
        },
      },
      transformsField,
    ],
  },
};
