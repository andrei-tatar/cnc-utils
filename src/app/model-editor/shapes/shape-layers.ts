import { FormlyFieldConfig } from '@ngx-formly/core';
import { AbstractControl } from '@angular/forms';
import { svgLayers } from '../../../cam/svg-layers';
import { allShapes, shapeLabel } from './describe';

/**
 * Picking an SVG's Inkscape layers: on the `svg` shape itself (`svgLayers`)
 * and on a copy of one (`copyLayers`), so one drawing can be placed once
 * and its layers cut by different operations.
 */

type AnyShape = { id?: string; type?: string; [key: string]: any };

/**
 * The layers shape `id` gives out: an SVG's layers picked, or those shown
 * in Inkscape; a copy's picked, or its source's.
 */
export function shapeLayers(
  id: string | undefined,
  shapes: AnyShape[],
  seen = new Set<string>(),
): string[] {
  if (!id || seen.has(id)) return [];
  seen.add(id);
  const shape = shapes.find((s) => s.id === id);
  switch (shape?.type) {
    case 'svg': {
      const picked = pickedOf(shape['svgLayers']);
      return picked.length
        ? picked
        : svgLayers(shape['svg'])
            .filter((l) => !l.hidden)
            .map((l) => l.name);
    }
    case 'copy': {
      const picked = pickedOf(shape['copyLayers']);
      return picked.length
        ? picked
        : shapeLayers(shape['copyOfId'], shapes, seen);
    }
    default:
      return [];
  }
}

function pickedOf(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string')
    : [];
}

type LayerOption = { value: string; label: string };

/** A picker's options: what's there, then what's picked but gone. */
function options(
  available: { name: string; hidden?: boolean }[],
  picked: string[],
): LayerOption[] {
  const names = new Set(available.map((l) => l.name));
  return [
    ...available.map((l) => ({
      value: l.name,
      label: l.hidden ? `${l.name} (hidden in Inkscape)` : l.name,
    })),
    ...picked
      .filter((name) => !names.has(name))
      .map((name) => ({ value: name, label: `${name} (gone)` })),
  ];
}

/** The `svg` shape's layer picker (shown with two layers or more). */
export function svgLayersField(): FormlyFieldConfig {
  const available = (field: FormlyFieldConfig) => svgLayers(field.model?.svg);
  return layerPicker('svgLayers', {
    available,
    gone: 'Not in the drawing any more',
    description:
      'none ticked: all but those hidden in Inkscape. The layers button in its header makes a copy of it per layer',
  });
}

/** A copy's layer picker (shown when what it copies has layers). */
export function copyLayersField(): FormlyFieldConfig {
  const available = (field: FormlyFieldConfig) =>
    shapeLayers(field.model?.copyOfId, allShapes(field)).map((name) => ({
      name,
    }));
  return layerPicker('copyLayers', {
    available,
    gone: 'Not in what it copies any more',
    description: 'none ticked: all of them',
  });
}

function layerPicker(
  key: string,
  {
    available,
    gone,
    description,
  }: {
    available: (
      field: FormlyFieldConfig,
    ) => { name: string; hidden?: boolean }[];
    /** What the error says of picked layers that aren't there. */
    gone: string;
    description: string;
  },
): FormlyFieldConfig {
  const picked = (field: FormlyFieldConfig) => pickedOf(field.model?.[key]);
  return {
    key,
    type: 'multicheckbox',
    props: {
      label: 'layers',
      type: 'array',
      description,
    },
    validators: {
      layersThere: {
        expression: (control: AbstractControl, field: FormlyFieldConfig) => {
          const there = new Set(available(field).map((l) => l.name));
          return pickedOf(control.value).every((name) => there.has(name));
        },
        message: (_: unknown, field: FormlyFieldConfig) => {
          const there = new Set(available(field).map((l) => l.name));
          const missing = picked(field).filter((name) => !there.has(name));
          return `${gone}: ${missing.join(', ')} — untick ${
            missing.length > 1 ? 'them' : 'it'
          }`;
        },
      },
    },
    expressions: {
      'props.options': (field: FormlyFieldConfig) =>
        options(available(field), picked(field)),
      hide: (field: FormlyFieldConfig) =>
        available(field).length < 2 && !picked(field).length,
    },
  };
}

/**
 * `shapes` with a copy of the SVG shape `id` for each of its layers, right
 * after it, named after the layer; the SVG itself hidden in the preview.
 */
export async function oneShapePerLayer<S extends AnyShape>(
  shapes: S[],
  id: string,
  newId: () => Promise<string>,
): Promise<S[]> {
  const at = shapes.findIndex((s) => s.id === id);
  if (at < 0) return shapes;
  const source = shapes[at];
  const base = shapeLabel(source as never, shapes as never);
  const copies: AnyShape[] = [];
  for (const layer of shapeLayers(id, shapes)) {
    copies.push({
      id: await newId(),
      type: 'copy',
      name: `${base} · ${layer}`,
      copyOfId: id,
      copyLayers: [layer],
      expanded: false,
      transforms: [],
    });
  }
  if (!copies.length) return shapes;
  return [
    ...shapes.slice(0, at),
    { ...source, hidden: true, expanded: false },
    ...(copies as S[]),
    ...shapes.slice(at + 1),
  ];
}
