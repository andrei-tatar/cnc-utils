import { describeTool, dovetailNeck, routingTool, stepoverDiameter } from '.';
import { toolOutline } from './tool-outline';
import { operationCut } from '../operations/feeds-calculator';

describe('the shaped bits', () => {
  const taperedEndMill = {
    bitType: 'tapered-end-mill' as const,
    diameter: 6,
    tipDiameter: 1,
    taperAngle: 5,
  };

  it('route a tapered end mill as the V-bit it is, keeping its name', () => {
    expect(routingTool(taperedEndMill)).toEqual({
      ...taperedEndMill,
      bitType: 'v-bit',
      vAngle: 10,
      tipDiameter: 1,
      name: 'Ø6 mm 5° tapered end mill (1 mm tip)',
    });
    const endMill = { bitType: 'end-mill' as const, diameter: 6 };
    expect(routingTool(endMill)).toBe(endMill);
  });

  it('step over a share of a tapered end mill’s flat tip', () => {
    expect(stepoverDiameter(taperedEndMill)).toBe(1);
    expect(stepoverDiameter({ ...taperedEndMill, tipDiameter: 0 })).toBe(6);
  });

  it('feed a tapered end mill as its V-bit', () => {
    const op = { type: 'v-carve', maxDepth: 2 };
    expect(operationCut(op, taperedEndMill, [])).toEqual(
      operationCut(op, routingTool(taperedEndMill), []),
    );
  });

  it('are named by what shapes them', () => {
    expect(
      describeTool({ bitType: 'roundover', diameter: 12, edgeRadius: 4 }),
    ).toBe('Ø12 mm R4 roundover');
    expect(describeTool({ bitType: 'cove', diameter: 12, edgeRadius: 4 })).toBe(
      'Ø12 mm R4 cove bit',
    );
    expect(
      describeTool({ bitType: 'dovetail', diameter: 12.7, dovetailAngle: 14 }),
    ).toBe('Ø12.7 mm 14° dovetail bit');
  });

  it('narrow a dovetail bit up its head', () => {
    const tool = { diameter: 10, dovetailAngle: 14, dovetailHeight: 12 };
    expect(dovetailNeck(tool)).toBeCloseTo(
      10 - 24 * Math.tan((14 * Math.PI) / 180),
      9,
    );
    // Drawn widest at the tip, the neck above the head.
    expect(toolOutline({ ...tool, bitType: 'dovetail' }, 30)).toEqual([
      [0, 0],
      [5, 0],
      [dovetailNeck(tool) / 2, 12],
      [dovetailNeck(tool) / 2, 30],
    ]);
  });

  it('draw a roundover with its flat tip and its round', () => {
    const outline = toolOutline(
      { bitType: 'roundover', diameter: 10, edgeRadius: 3 },
      10,
    );
    // The tip's edge, 2 out, is a corner of the outline.
    expect(outline).toContainEqual([2, 0]);
    expect(outline[outline.length - 1]).toEqual([5, 10]);
  });

  it('feed a roundover by the round it takes', () => {
    const cut = operationCut(
      { type: 'edge-profile', passes: 2 },
      { bitType: 'roundover', diameter: 10, edgeRadius: 3 },
      [],
    );
    expect(cut).toMatchObject({
      kind: 'mill',
      diameter: 10,
      depth: 1.5,
      width: 3,
    });
  });
});
