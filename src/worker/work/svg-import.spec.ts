import { LAYERED_SVG } from '../../cam/svg-layers.testing';
import { importSvg } from './svg-import';
import { applyTransform } from './apply-transform';
import { pack, unpack } from '../codec';
import type { CamShape } from '../../cam/types';

const layers = (shapes: CamShape[]) => shapes.map((s) => s.layer);

describe('importSvg with Inkscape layers', () => {
  it('tags each path with its layer and leaves hidden layers out', async () => {
    const shapes = await importSvg(LAYERED_SVG, 'a');
    expect(layers(shapes)).toEqual([
      undefined,
      'Cut',
      'Cut / Holes',
      'Engrave',
    ]);
    expect('layer' in shapes[0]).toBe(false);
  });

  it('imports only the picked layers, hidden ones too', async () => {
    expect(
      layers(
        await importSvg(LAYERED_SVG, 'a', undefined, ['Engrave', 'guides']),
      ),
    ).toEqual(['Engrave', 'guides']);
  });

  it('keeps the layers through transforms and across the worker boundary', async () => {
    const shapes = await importSvg(LAYERED_SVG, 'a');
    const moved = await applyTransform(shapes, {
      type: 'translate',
      translateX: 5,
      translateY: 0,
    } as never);
    expect(layers(moved)).toEqual(layers(shapes));
    expect(layers(unpack(pack(moved)) as CamShape[])).toEqual(layers(shapes));
  });

  it('keeps a merging transform’s layer when its shapes share one', async () => {
    const cut = await importSvg(LAYERED_SVG, 'a', undefined, ['Cut']);
    const bounds = { type: 'bounds', boundsOf: 'shape' } as never;
    expect(layers(await applyTransform(cut, bounds))).toEqual(['Cut']);
    const all = await importSvg(LAYERED_SVG, 'a');
    expect(layers(await applyTransform(all, bounds))).toEqual([undefined]);
  });
});
