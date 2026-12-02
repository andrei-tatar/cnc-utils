import { CamShape } from '../../cam/types';
import { routeDovetail } from './route-dovetail';

// A line 60 mm along X.
const line: CamShape[] = [
  {
    sourceShapeId: 'l',
    polygons: [
      {
        vertices: [
          { x: 0, y: 0 },
          { x: 60, y: 0 },
        ],
        close: false,
      },
    ],
  },
];

// A Ø10 dovetail bit, 14°, a 12 mm head.
const options = {
  toolSize: 10,
  angle: 14,
  headHeight: 12,
  mode: 'groove' as const,
  depth: 6,
  passes: 1,
  direction: 'climb' as const,
  optimizeTravel: false,
};
const tan = Math.tan((14 * Math.PI) / 180);

const carves = async (extra: object = {}) =>
  (await routeDovetail(line, { ...options, ...extra }))
    .toPaths()
    .filter((p) => p.type === 'carve')
    .flatMap((p) => p.points)
    // (The plunge into each cut starts above the top.)
    .filter((p) => p.z < 0);

describe('routeDovetail', () => {
  it('runs a groove along the line, as deep as asked', async () => {
    const points = await carves();
    expect(points.length).toBeGreaterThan(0);
    expect(points.every((p) => Math.abs(p.y) < 1e-9)).toBe(true);
    expect(points.every((p) => p.z === -6)).toBe(true);
    expect(Math.max(...points.map((p) => p.x))).toBeCloseTo(60, 9);
  });

  it('cuts no deeper than its head', async () => {
    const points = await carves({ depth: 20 });
    expect(Math.min(...points.map((p) => p.z))).toBeCloseTo(-12, 9);
  });

  it('leaves a key that fits the groove, less the play', async () => {
    const points = await carves({ mode: 'key', play: 0.2 });
    // Either side of the line, along it (round its ends, closer in x).
    const middle = points.filter((p) => p.x >= 0 && p.x <= 60);
    const spacing = 10 - 6 * tan - 0.1;
    expect(Math.max(...middle.map((p) => p.y))).toBeCloseTo(spacing, 3);
    expect(Math.min(...middle.map((p) => p.y))).toBeCloseTo(-spacing, 3);
    // So the key, at the top, is the groove's bottom (the tip) less the
    // play: 2 (spacing − the bit's radius there).
    const top = 2 * (spacing - (5 - 6 * tan));
    expect(top).toBeCloseTo(10 - 0.2, 9);
  });

  it('cuts the passes shallow to deep', async () => {
    const depths = (await carves({ passes: 3 })).map((p) => p.z);
    expect(new Set(depths.map((z) => Math.round(z * 1e6) / 1e6))).toEqual(
      new Set([-2, -4, -6]),
    );
  });
});
