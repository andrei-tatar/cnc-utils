import { Cut } from '../../../cam/feeds-speeds';
import { operationCut } from './feeds-calculator';

describe('operationCut', () => {
  const endMill = { diameter: 6, bitType: 'end-mill' as const, flutes: 3 };

  it('reads a profile as a slot a step deep, with the tool’s flutes', () => {
    const cut = operationCut(
      { type: 'profile', depthMode: 'total', depth: 12, steps: 4 },
      endMill,
      [],
    );
    expect(cut).toEqual({
      kind: 'mill',
      diameter: 6,
      flutes: 3,
      depth: 3,
      width: 6,
      loadWidth: 6,
    });
  });

  it('passes an end mill’s flute type on, and only an end mill’s', () => {
    const op = { type: 'profile', depthMode: 'per-step', depth: 2, steps: 1 };
    expect(operationCut(op, { ...endMill, fluteType: 'downcut' }, [])).toEqual(
      expect.objectContaining({ flute: 'downcut' }),
    );
    expect(
      operationCut(
        op,
        { ...endMill, bitType: 'ball-nose', fluteType: 'downcut' } as any,
        [],
      ),
    ).not.toEqual(expect.objectContaining({ flute: expect.anything() }));
  });

  it('takes two flutes when the tool doesn’t say', () => {
    const cut = operationCut(
      { type: 'profile', depthMode: 'per-step', depth: 2, steps: 3 },
      { diameter: 6 },
      [],
    );
    expect(cut).toEqual(expect.objectContaining({ flutes: 2, depth: 2 }));
  });

  it('reads a pocket’s engagement as the width it cuts', () => {
    const cut = operationCut(
      {
        type: 'pocket',
        depthMode: 'per-step',
        depth: 2,
        steps: 2,
        toolEngagement: 0.4,
      },
      endMill,
      [],
    );
    expect(cut).toEqual(expect.objectContaining({ depth: 2, loadWidth: 6 }));
    expect((cut as any).width).toBeCloseTo(2.4, 6);
  });

  it('reads rest machining’s own steps, not its pocket’s', () => {
    const pocket = {
      id: 'p',
      type: 'pocket',
      depthMode: 'per-step',
      depth: 1.5,
      steps: 4,
    };
    const cut = operationCut(
      {
        type: 'rest',
        pocketOperationId: 'p',
        toolEngagement: 0.3,
        depthMode: 'total',
        depth: 6,
        steps: 8,
      },
      { diameter: 3 },
      [pocket],
    );
    expect(cut).toEqual(
      expect.objectContaining({ depth: 0.75, width: expect.any(Number) }),
    );
    expect((cut as any).width).toBeCloseTo(0.9, 6);
  });

  it('reads a v-carve as a slot as wide as the V at its max depth', () => {
    const vBit = {
      diameter: 12,
      bitType: 'v-bit' as const,
      vAngle: 90,
      tipDiameter: 0,
    };
    const cut = operationCut({ type: 'v-carve', maxDepth: 2 }, vBit, []);
    expect(cut).toEqual(expect.objectContaining({ depth: 2 }));
    expect((cut as any).diameter).toBeCloseTo(4, 6);
    // No deeper than the V without a max depth.
    const unlimited = operationCut(
      { type: 'v-carve', unlimitedDepth: true, maxDepth: 2 },
      vBit,
      [],
    );
    expect((unlimited as any).depth).toBeCloseTo(6, 6);
  });

  it('feeds a tapered ball nose as a ball nose as wide as its tip', () => {
    const relief = { type: 'relief', reliefDepth: 8, toolEngagement: 0.1 };
    const tapered = {
      diameter: 6,
      bitType: 'tapered-ball-nose' as const,
      tipRadius: 0.5,
      taperAngle: 5,
      flutes: 2,
    };
    expect(operationCut(relief, tapered, [])).toEqual(
      operationCut(
        relief,
        { diameter: 1, bitType: 'ball-nose', flutes: 2 },
        [],
      ),
    );
  });

  it('cuts a ball nose as wide as it goes in all, its edge sloping above', () => {
    const ball = { diameter: 6, bitType: 'ball-nose' as const, flutes: 3 };
    // A juice groove deeper than the radius: the ball's widest part cuts,
    // the same as an end mill.
    const groove = { type: 'profile', depthMode: 'total', depth: 4, steps: 2 };
    expect(operationCut(groove, ball, [])).toEqual({
      ...(operationCut(groove, endMill, []) as Cut & {
        kind: 'mill';
      }),
      toolDiameter: 6,
      edge: 1,
    });
    // Shallower: narrower, and its edge slopes where it's widest.
    const cut = operationCut(
      { type: 'profile', depthMode: 'total', depth: 1, steps: 2 },
      ball,
      [],
    ) as any;
    expect(cut.depth).toBe(0.5);
    expect(cut.diameter).toBeCloseTo(2 * Math.sqrt(5), 6);
    expect(cut.toolDiameter).toBe(6);
    expect(cut.edge).toBeCloseTo(Math.sqrt(5) / 3, 6);
  });

  it('reads a V-bit’s edge as sloping V/2 off its axis', () => {
    const cut = operationCut(
      { type: 'v-carve', maxDepth: 2 },
      { diameter: 12, bitType: 'v-bit', vAngle: 60, tipDiameter: 0 },
      [],
    ) as any;
    expect(cut.toolDiameter).toBe(12);
    expect(cut.edge).toBeCloseTo(Math.cos(Math.PI / 6), 6);
  });

  it('drills a peck at a time', () => {
    expect(
      operationCut(
        { type: 'drill', depth: 20, peck: 5 },
        { diameter: 5, bitType: 'drill' },
        [],
      ),
    ).toEqual({ kind: 'drill', diameter: 5, depth: 5 });
  });

  it('has nothing without a tool', () => {
    expect(operationCut({ type: 'pocket' }, undefined, [])).toBeNull();
  });
});
