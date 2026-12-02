import {
  migrate,
  migrateModel,
  Migration,
  MODEL_VERSION,
  NewerProjectError,
  storedModel,
} from './migrations';
import { emptyModel } from './model';

describe('migrations', () => {
  // Two made-up format changes: version 1 → 2 renames `a` to `b`, 2 → 3
  // doubles `b`.
  const migrations: Migration[] = [
    ({ a, ...model }) => ({ ...model, b: a }),
    (model) => ({ ...model, b: model.b * 2 }),
  ];

  it('stores a project with the current version', () => {
    const stored = storedModel(emptyModel());
    expect(stored.version).toBe(MODEL_VERSION);
    expect(migrateModel(JSON.parse(JSON.stringify(stored)))).toEqual(
      emptyModel(),
    );
  });

  it('keeps the version of a newer project opened as it is', () => {
    const newer = { ...emptyModel(), version: MODEL_VERSION + 1 } as any;
    expect(storedModel(newer).version).toBe(MODEL_VERSION + 1);
  });

  it('reads a project without a version as version 1', () => {
    expect(migrate({ a: 2 }, migrations) as any).toEqual({ b: 4 });
  });

  it('runs only the migrations after the project’s version', () => {
    expect(migrate({ version: 2, b: 3 }, migrations) as any).toEqual({
      b: 6,
    });
    expect(migrate({ version: 3, b: 3 }, migrations) as any).toEqual({
      b: 3,
    });
  });

  it('refuses a project of a newer version', () => {
    let error: unknown;
    try {
      migrate({ version: 4 }, migrations);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(NewerProjectError);
    expect((error as NewerProjectError).version).toBe(4);
  });

  it('refuses what isn’t a project', () => {
    for (const stored of [
      null,
      3,
      'text',
      [],
      { version: 0 },
      { version: 'x' },
    ]) {
      expect(() => migrate(stored, migrations)).toThrow();
    }
  });

  it('gives rest machining its pocket’s depths and leave stock (version 2)', () => {
    const pocket = {
      id: 'p',
      type: 'pocket',
      startDepth: 0.5,
      depthMode: 'total',
      depth: 'd * 2',
      steps: 3,
      leaveStock: 0.2,
    };
    const model = migrateModel({
      version: 1,
      operations: [
        pocket,
        { id: 'r', type: 'rest', pocketOperationId: 'p' },
        {
          id: 'x',
          type: 'rotary-repeat',
          operations: [{ id: 's', type: 'rest', pocketOperationId: 'p' }],
        },
        { id: 'g', type: 'rest', pocketOperationId: 'gone' },
      ],
    }) as any;
    const copied = {
      startDepth: 0.5,
      depthMode: 'total',
      depth: 'd * 2',
      steps: 3,
      leaveStock: 0.2,
      restOverlap: 0,
    };
    expect(model.operations[1]).toEqual(expect.objectContaining(copied));
    expect(model.operations[2].operations[0]).toEqual(
      expect.objectContaining(copied),
    );
    expect(model.operations[3]).toEqual({
      id: 'g',
      type: 'rest',
      pocketOperationId: 'gone',
      restOverlap: 0,
    });
  });

  it('gives a project its text styles (version 3)', () => {
    expect(migrateModel({ version: 2, shapes: [] }) as any).toEqual({
      shapes: [],
      textStyles: [],
    });
    const textStyles = [{ id: 's' }];
    expect((migrateModel({ version: 2, textStyles }) as any).textStyles).toBe(
      textStyles,
    );
  });
});
