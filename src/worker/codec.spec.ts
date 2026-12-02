import { GCodeBuilder } from '../cam/gcode-builder';
import { CamShape } from '../cam/types';
import { pack, transferables, unpack } from './codec';
import {
  cachedResult,
  hashValue,
  openCache,
  prune,
  storeResult,
} from './result-cache';

const shape: CamShape = {
  sourceShapeId: 's1',
  polygons: [
    {
      close: true,
      vertices: [
        { x: 0, y: 0 },
        { x: 1, y: 0, bulge: 0.5 },
        { x: 1, y: 1.5 },
      ],
    },
    { close: false, vertices: [{ x: -2, y: 3 }] },
  ],
};

describe('codec', () => {
  it('round-trips shapes inside arguments', () => {
    const args = [[shape], { depth: 3, nested: [shape] }, 'x', null];
    expect(unpack(structuredClone(pack(args)))).toEqual(args);
  });

  it('keeps arcs: a bulge only where there is one', () => {
    const back = unpack(structuredClone(pack(shape))) as CamShape;
    expect(back.polygons[0].vertices[1].bulge).toBe(0.5);
    expect('bulge' in back.polygons[0].vertices[0]).toBe(false);
  });

  it('packs shape vertices into typed arrays', () => {
    const packed = pack(shape) as any;
    expect(packed.coords instanceof Float64Array).toBe(true);
    expect(transferables(packed).length).toBe(3);
  });

  it('leaves look-alikes with extra fields alone', () => {
    const odd = { ...shape, extra: 1 };
    expect(pack(odd)).toEqual(odd);
    const oddPoints = {
      sourceShapeId: 'x',
      polygons: [{ close: true, vertices: [{ x: 1, y: 2, d: 3 }] }],
    };
    expect(pack(oddPoints)).toEqual(oddPoints);
  });

  it('packs shapes with tabs, keeping them', () => {
    const tabbed: CamShape = {
      ...shape,
      tabs: [
        {
          top: -3,
          points: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 1 },
          ],
        },
      ],
    };
    const packed = pack(tabbed) as any;
    expect(packed.coords instanceof Float64Array).toBe(true);
    expect(unpack(structuredClone(packed))).toEqual(tabbed);
  });

  it('round-trips builders', () => {
    const b = new GCodeBuilder().travelTo(1, 2).plunge(-1).carveTo(3, 4);
    const back = unpack(structuredClone(pack(b))) as GCodeBuilder;
    expect(back instanceof GCodeBuilder).toBe(true);
    expect(back.build()).toEqual(b.build());
  });
});

describe('hashValue', () => {
  it('ignores key order', async () => {
    expect(await hashValue({ a: 1, b: [2, 'x'] }, 'v')).toEqual(
      await hashValue({ b: [2, 'x'], a: 1 }, 'v'),
    );
  });

  it('is a SHA-256 digest', async () => {
    expect(await hashValue('x', 'v')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('tells apart small differences', async () => {
    const base = pack([shape]);
    const moved = pack([
      {
        ...shape,
        polygons: [{ ...shape.polygons[0], vertices: [{ x: 0, y: 1e-9 }] }],
      },
    ]);
    const hashes = new Set(
      await Promise.all([
        hashValue(base, 'v'),
        hashValue(moved, 'v'),
        hashValue(base, 'w'),
        hashValue({ a: 1 }, 'v'),
        hashValue({ a: '1' }, 'v'),
        hashValue([1, 2], 'v'),
        hashValue([2, 1], 'v'),
        hashValue('ab', 'v'),
        hashValue('ba', 'v'),
        hashValue(new Uint8Array([1, 2, 3]), 'v'),
        hashValue(new Uint8Array([1, 2, 3, 0]), 'v'),
        hashValue(new Float32Array([1, 2]), 'v'),
      ]),
    );
    expect(hashes.size).toBe(12);
  });
});

describe('the result cache', () => {
  it('hands back what was stored, by its key', async () => {
    const database = await openCache();
    expect(database).not.toBeNull();
    const key = (await hashValue(['job', Math.random()], 'spec'))!;
    const value = { points: new Float32Array([1, 2, 3]), name: 'x' };
    storeResult(database!, key, value);
    // (Stored without waiting: give it a moment.)
    await new Promise((resolve) => setTimeout(resolve, 50));
    // (The in-memory database's copies are typed arrays of its own realm,
    // so compared by contents.)
    const got = (await cachedResult(database!, key)) as typeof value;
    expect(got.name).toBe('x');
    expect([...got.points]).toEqual([1, 2, 3]);
    expect(await cachedResult(database!, key + 'x')).toBeUndefined();
    await expect(prune(database!)).resolves.not.toThrow();
  });
});
