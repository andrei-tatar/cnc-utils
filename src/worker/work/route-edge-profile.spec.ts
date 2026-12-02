import { CamPoint, CamShape } from '../../cam/types';
import { routeEdgeProfile } from './route-edge-profile';

const square = (min: number, max: number): CamPoint[] => [
  { x: min, y: min },
  { x: max, y: min },
  { x: max, y: max },
  { x: min, y: max },
];
// A 40 × 40 part with a 10 × 10 hole in the middle.
const part: CamShape[] = [
  {
    sourceShapeId: 's',
    polygons: [
      { vertices: square(0, 40), close: true },
      { vertices: square(15, 25).reverse(), close: true },
    ],
  },
];

// A roundover Ø10 R3: its flat tip is Ø4.
const options = {
  toolSize: 10,
  radius: 3,
  edges: 'part' as const,
  passes: 1,
  direction: 'climb' as const,
  optimizeTravel: false,
};

const carves = async (extra: object = {}, shape = part) =>
  (await routeEdgeProfile(shape, { ...options, ...extra }))
    .toPaths()
    .filter((p) => p.type === 'carve')
    .flatMap((p) => p.points)
    // (The plunge into each cut starts above the top.)
    .filter((p) => p.z < 0);

describe('routeEdgeProfile', () => {
  it('runs the tip’s edge on the part’s edges, a radius deep', async () => {
    const points = await carves();
    expect(points.length).toBeGreaterThan(0);
    expect(points.every((p) => Math.abs(p.z + 3) < 1e-6)).toBe(true);
    // Outside the outline and inside the hole, the tip's radius (2) off.
    const xs = points.map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(-2, 6);
    expect(Math.max(...xs)).toBeCloseTo(42, 6);
    const inHole = points.filter(
      (p) => p.x > 10 && p.x < 30 && p.y > 10 && p.y < 30,
    );
    expect(inHole.length).toBeGreaterThan(0);
    expect(Math.min(...inHole.map((p) => p.x))).toBeCloseTo(17, 6);
    expect(Math.max(...inHole.map((p) => p.x))).toBeCloseTo(23, 6);
  });

  it('cuts a rim from inside the opening', async () => {
    const hole: CamShape[] = [
      {
        sourceShapeId: 'h',
        polygons: [{ vertices: square(0, 20), close: true }],
      },
    ];
    const xs = (await carves({ edges: 'hole' }, hole)).map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(2, 6);
    expect(Math.max(...xs)).toBeCloseTo(18, 6);
  });

  it('goes as deep as asked, in passes', async () => {
    const depths = new Set(
      (await carves({ depth: 2, passes: 2 })).map(
        (p) => Math.round(p.z * 1000) / 1000,
      ),
    );
    expect(depths).toEqual(new Set([-1, -2]));
  });

  it('cuts nothing with no radius', async () => {
    expect(await carves({ radius: 0 })).toEqual([]);
  });
});
