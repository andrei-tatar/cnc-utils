import { inPickedLayers, sameLayer, svgLayers } from './svg-layers';
import { LAYERED_SVG } from './svg-layers.testing';

describe('svgLayers', () => {
  it('lists Inkscape layers in order, nested ones with their parent', () => {
    expect(svgLayers(LAYERED_SVG)).toEqual([
      { name: 'Cut', hidden: false },
      { name: 'Cut / Holes', hidden: false },
      { name: 'Engrave', hidden: false },
      // No label: its id.
      { name: 'guides', hidden: true },
    ]);
  });

  it('finds none in a drawing without layers, or one that isn’t SVG', () => {
    expect(svgLayers('<svg><rect width="1" height="1"/></svg>')).toEqual([]);
    expect(svgLayers('groupmode, but not a drawing <')).toEqual([]);
    expect(svgLayers(undefined)).toEqual([]);
  });

  it('lists layers of the same name once', () => {
    const svg = `<svg xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape">
      <g inkscape:groupmode="layer" inkscape:label="A" style="display:none"/>
      <g inkscape:groupmode="layer" inkscape:label="A"/>
    </svg>`;
    expect(svgLayers(svg)).toEqual([{ name: 'A', hidden: false }]);
  });
});

describe('inPickedLayers', () => {
  const cut = { name: 'Cut', hidden: false };
  const guides = { name: 'guides', hidden: true };

  it('takes all but hidden layers when none are picked', () => {
    expect(inPickedLayers(cut, [])).toBe(true);
    expect(inPickedLayers(null, undefined)).toBe(true);
    expect(inPickedLayers(guides, null)).toBe(false);
  });

  it('takes only the picked layers, hidden or not', () => {
    expect(inPickedLayers(cut, ['guides'])).toBe(false);
    expect(inPickedLayers(guides, ['guides'])).toBe(true);
    expect(inPickedLayers(null, ['Cut'])).toBe(false);
  });
});

describe('sameLayer', () => {
  it('adds no key for a shape without a layer', () => {
    expect(sameLayer({})).toEqual({});
    expect(Object.keys(sameLayer({}))).toEqual([]);
    expect(sameLayer({ layer: 'Cut' })).toEqual({ layer: 'Cut' });
  });
});
