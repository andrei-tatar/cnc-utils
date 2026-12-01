import { axisHolders, checkRotaryClearances } from './rotary-clearance';
import { rotaryOf } from './rotary';
import { DEFAULT_STOCK, StockOptions } from './stock';
import { CamPath, CamPoint3 } from './types';

// A round blank Ø40 along X from 0 to 100, its axis on Y 0; Z 0 its top.
const stock: StockOptions = {
  ...DEFAULT_STOCK,
  enabled: true,
  mount: 'rotary',
  rotaryAlong: 'x',
  shape: 'cylinder',
  diameter: 40,
  width: 100,
  height: 40,
  thickness: 40,
  x: 0,
  y: -20,
};
const rotary = rotaryOf(stock)!;
const block = { minX: 0, maxX: 100, minY: -20, maxY: 20, top: 0, bottom: -40 };
const tools = { op: { bitType: 'end-mill' as const, diameter: 6 } };

const path = (
  type: CamPath['type'],
  points: CamPoint3[],
  rotation?: number,
): CamPath => ({
  type,
  points,
  sourceShapeId: 's',
  sourceOperationId: 'op',
  ...(rotation === undefined ? {} : { rotation }),
});

describe('axisHolders', () => {
  it('puts the chuck at the end the stock says, the tailstock at the other', () => {
    expect(axisHolders({ ...stock, chuckDiameter: 80, chuckGrip: 10 })).toEqual(
      [{ kind: 'chuck', from: -Infinity, to: 10, radius: 40 }],
    );
    expect(
      axisHolders({
        ...stock,
        chuckDiameter: 80,
        chuckEnd: 'end',
        tailstockDiameter: 30,
      }),
    ).toEqual([
      { kind: 'chuck', from: 100, to: Infinity, radius: 40 },
      { kind: 'tailstock', from: -Infinity, to: 0, radius: 15 },
    ]);
  });

  it('has none on the table, or without sizes', () => {
    expect(
      axisHolders({ ...stock, mount: 'table', chuckDiameter: 80 }),
    ).toEqual([]);
    expect(axisHolders(stock)).toEqual([]);
  });
});

describe('checkRotaryClearances', () => {
  const chuck = axisHolders({ ...stock, chuckDiameter: 80 });

  it('finds a move over the chuck lower than its jaws', () => {
    // 5 mm above the top: 25 mm from the axis, the jaws reach 40.
    const problems = checkRotaryClearances(
      [
        path('travel', [
          { x: 50, y: 0, z: 5 },
          { x: -10, y: 0, z: 5 },
        ]),
      ],
      tools,
      rotary,
      block,
      chuck,
    );
    expect(problems.map((p) => p.kind)).toEqual(['chuck']);
    expect(problems[0].depth).toBeCloseTo(15, 0);
  });

  it('leaves a move high enough over the chuck alone', () => {
    expect(
      checkRotaryClearances(
        [
          path('travel', [
            { x: 50, y: 0, z: 25 },
            { x: -10, y: 0, z: 25 },
          ]),
        ],
        tools,
        rotary,
        block,
        chuck,
      ),
    ).toEqual([]);
  });

  it('sees the chuck from a turned frame too', () => {
    // At 90° the round blank's top is as high: the same move hits it.
    const problems = checkRotaryClearances(
      [
        path(
          'travel',
          [
            { x: 50, y: 0, z: 5 },
            { x: -10, y: 0, z: 5 },
          ],
          90,
        ),
      ],
      tools,
      rotary,
      block,
      chuck,
    );
    expect(problems.map((p) => p.kind)).toEqual(['chuck']);
  });

  it('finds a rapid into material not cut yet, at any angle', () => {
    const problems = checkRotaryClearances(
      [
        path(
          'travel',
          [
            { x: 20, y: 0, z: -3 },
            { x: 80, y: 0, z: -3 },
          ],
          90,
        ),
      ],
      tools,
      rotary,
      block,
      [],
    );
    expect(problems.map((p) => p.kind)).toEqual(['rapid']);
    expect(problems[0].depth).toBeGreaterThan(2);
  });

  it('lets a rapid through what a cut before it cleared', () => {
    const slot = [
      path('carve', [
        { x: 10, y: 0, z: 0 },
        { x: 10, y: 0, z: -5 },
        { x: 90, y: 0, z: -5 },
      ]),
      path('travel', [
        { x: 20, y: 0, z: -3 },
        { x: 80, y: 0, z: -3 },
      ]),
    ];
    expect(
      checkRotaryClearances(slot, tools, rotary, block, []).filter(
        (p) => p.kind === 'rapid',
      ),
    ).toEqual([]);
    // Turned half a turn, the slot is underneath: the bottom is uncut.
    const turned = [
      slot[0],
      path(
        'travel',
        [
          { x: 20, y: 0, z: -3 },
          { x: 80, y: 0, z: -3 },
        ],
        180,
      ),
    ];
    expect(
      checkRotaryClearances(turned, tools, rotary, block, []).map(
        (p) => p.kind,
      ),
    ).toEqual(['rapid']);
  });
});
