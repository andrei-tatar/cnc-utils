import { LAYERED_SVG } from '../../../cam/svg-layers.testing';
import { oneShapePerLayer, shapeLayers } from './shape-layers';

describe('shapeLayers', () => {
  const svg = { id: 's', type: 'svg', svg: LAYERED_SVG };

  it('gives an SVG’s shown layers, or those it picks', () => {
    expect(shapeLayers('s', [svg])).toEqual(['Cut', 'Cut / Holes', 'Engrave']);
    expect(shapeLayers('s', [{ ...svg, svgLayers: ['guides'] }])).toEqual([
      'guides',
    ]);
  });

  it('follows copies, stopping at loops', () => {
    const shapes = [
      svg,
      { id: 'c1', type: 'copy', copyOfId: 's' },
      { id: 'c2', type: 'copy', copyOfId: 'c1', copyLayers: ['Engrave'] },
      { id: 'c3', type: 'copy', copyOfId: 'c2' },
      { id: 'l1', type: 'copy', copyOfId: 'l2' },
      { id: 'l2', type: 'copy', copyOfId: 'l1' },
    ];
    expect(shapeLayers('c1', shapes)).toEqual([
      'Cut',
      'Cut / Holes',
      'Engrave',
    ]);
    expect(shapeLayers('c3', shapes)).toEqual(['Engrave']);
    expect(shapeLayers('l1', shapes)).toEqual([]);
    expect(shapeLayers('missing', shapes)).toEqual([]);
  });
});

describe('oneShapePerLayer', () => {
  it('adds a copy per layer after the drawing, which is hidden', async () => {
    let n = 0;
    const shapes = await oneShapePerLayer(
      [
        {
          id: 's',
          type: 'svg',
          svg: LAYERED_SVG,
          fileName: 'logo.svg',
          expanded: true,
        },
        { id: 'other', type: 'circle' },
      ],
      's',
      async () => `id${n++}`,
    );
    expect(shapes.map((s) => s.id)).toEqual([
      's',
      'id0',
      'id1',
      'id2',
      'other',
    ]);
    expect(shapes[0]).toMatchObject({ hidden: true, expanded: false });
    expect(shapes[1]).toEqual({
      id: 'id0',
      type: 'copy',
      name: 'svg logo.svg · Cut',
      copyOfId: 's',
      copyLayers: ['Cut'],
      expanded: false,
      transforms: [],
    });
    expect(
      shapes
        .slice(1, 4)
        .map((s) => (s as { copyLayers?: string[] }).copyLayers),
    ).toEqual([['Cut'], ['Cut / Holes'], ['Engrave']]);
  });

  it('changes nothing for a drawing without layers', async () => {
    const shapes = [{ id: 's', type: 'svg', svg: '<svg/>' }];
    expect(await oneShapePerLayer(shapes, 's', async () => 'x')).toBe(shapes);
  });
});
