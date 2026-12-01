import { fitPanels } from './editor-width';

describe('fitPanels', () => {
  it('keeps the widths given while the preview has room', () => {
    expect(fitPanels(420, 340, 1600)).toEqual({ editor: 420, gcode: 340 });
    expect(fitPanels(420, null, 1000)).toEqual({ editor: 420, gcode: null });
  });

  it('narrows the G-code panel first, then the editor', () => {
    // 420 + 340 + 12 + 200 = 972: 72 too many for 900.
    expect(fitPanels(420, 340, 900)).toEqual({ editor: 420, gcode: 268 });
    // At 768 the panel is down to 220 and the editor gives the rest.
    expect(fitPanels(420, 340, 768)).toEqual({ editor: 336, gcode: 220 });
  });

  it('never goes below the panels’ minimums', () => {
    expect(fitPanels(420, 340, 500)).toEqual({ editor: 280, gcode: 220 });
  });
});
