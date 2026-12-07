import { shapesInLoops } from '../model-editor/shapes/describe';
import {
  BehaviorSubject,
  combineLatest,
  debounceTime,
  distinctUntilChanged,
  ignoreElements,
  map,
  merge,
  Observable,
  of,
  race,
  ReplaySubject,
  scan,
  share,
  Subject,
  switchMap,
  tap,
} from 'rxjs';
import { recover } from './errors';
import { CamShape } from '../../cam/types';
import { GeometrySettings } from '../../cam/geometry';
import worker from '../../worker';
import { deepEqual } from '../../util';
import {
  ModelType,
  ShapeParameters,
  ShapeType,
  TransformParameters,
} from '../model-editor/model';
import { createSvgFromShape } from './shape-svg';
import { hingeCup, pointPattern } from './point-pattern';
import { nestLayerShapes, nestShapes } from './nest';
import { geometrySettings } from './geometry-settings';
import { distinctJson, shareLatest } from './operators';
import { withTextStyle } from '../model-editor/text-styles';
import {
  MESH_TRANSFORMS,
  meshFootprint,
  MeshTransform,
} from '../../cam/model-mesh';

/** A long-lived pipeline for one shape, kept across model emissions. */
type ShapeEntry = {
  shapeId: string;
  shapeParameters$: BehaviorSubject<ShapeParameters>;
  shapeTransforms$: BehaviorSubject<ShapeType['transforms']>;
  result$: Observable<CamShape[]>;
  /** A 3D model shape's mesh, placed (see `ShapeResults.meshById`). */
  mesh$: Observable<Float32Array | null>;
};

/** A long-lived pipeline for one transform of a shape. */
type TransformEntry = {
  transformId: string;
  /** Null while the transform is disabled (its input passes through). */
  transformParameters$: BehaviorSubject<TransformParameters | null>;
  input: Subject<CamShape[]>;
  output$: Observable<CamShape[]>;
};

/** The model's shapes as polygons. */
export type ShapeResults = {
  /** Every shape's polygons, flattened together (for the preview). */
  all$: Observable<CamShape[]>;
  /**
   * One shape's polygons (after its transforms); empty while it doesn't
   * exist. Only emits when that shape changes.
   */
  byId(shapeId: string): Observable<CamShape[]>;
  /**
   * A 3D model shape's mesh with its transforms applied: its triangles
   * (nine numbers each) in design coordinates. Null for any other shape,
   * or while it has no file.
   */
  meshById(shapeId: string): Observable<Float32Array | null>;
};

/**
 * Turns the model's shapes into polygons.
 *
 * Each shape keeps its pipeline across model emissions (its inputs are
 * pushed into it), so a shape is only regenerated when its own parameters,
 * transforms or the geometry settings change.
 */
export function generateShapesFromModel(
  model$: Observable<ModelType>,
  working$: Observable<never>,
): ShapeResults {
  const geometry$ = geometrySettings(model$);
  const entries$: Observable<ShapeEntry[]> = model$.pipe(
    scan((ctx, { shapes, textStyles }) => {
      // A shape made from itself would wait on itself forever (and every
      // shape with it): it's made empty instead (the job checks say so).
      const looping = shapesInLoops(shapes);
      return shapes.map((shape) => {
        // A text shape set in a style takes its settings here, so only
        // the shapes set in a style change with it.
        const {
          id: shapeId,
          transforms: shapeTransforms,
          expanded: _,
          name: __,
          hidden: ___,
          clamp: ____,
          clampHeight: _____,
          ...ownParameters
        } = withTextStyle(shape, textStyles) as typeof shape & {
          clampHeight?: unknown;
        };
        const shapeParameters = (
          looping.has(shapeId)
            ? { ...ownParameters, loop: true }
            : ownParameters
        ) as ShapeParameters;
        const existing = ctx.find((e) => e.shapeId === shapeId);
        if (existing) {
          existing.shapeParameters$.next(shapeParameters);
          existing.shapeTransforms$.next(shapeTransforms);
          return existing;
        }
        return createShapeEntry(
          shapeId,
          shapeParameters,
          shapeTransforms,
          entries$,
          geometry$,
          working$,
        );
      });
    }, [] as ShapeEntry[]),
    share({
      connector: () => new ReplaySubject(1),
    }),
  );

  const all$ = entries$.pipe(
    // With no shapes, emit an empty list rather than nothing.
    switchMap((s) =>
      s.length ? combineLatest(s.map((i) => i.result$)) : of([]),
    ),
    map((s) => s.flatMap((i) => i)),
    share({
      connector: () => new ReplaySubject(1),
    }),
  );

  return {
    all$,
    byId: (shapeId) => resultOf(entries$, shapeId),
    meshById: (shapeId) =>
      entries$.pipe(
        switchMap(
          (s) => s.find((v) => v.shapeId === shapeId)?.mesh$ ?? of(null),
        ),
        distinctUntilChanged(),
      ),
  };
}

function createShapeEntry(
  shapeId: string,
  shapeParameters: ShapeParameters,
  shapeTransforms: ShapeType['transforms'],
  entries$: Observable<ShapeEntry[]>,
  geometry$: Observable<GeometrySettings>,
  working$: Observable<never>,
): ShapeEntry {
  const shapeParameters$ = new BehaviorSubject(shapeParameters);
  const shapeTransforms$ = new BehaviorSubject(shapeTransforms);

  const shape$ = combineLatest([
    shapeParameters$.pipe(distinctUntilChanged((a, b) => deepEqual(a, b))),
    geometry$,
  ]).pipe(
    switchMap(([t, geometry]) =>
      race(
        resolveShape(t, shapeId, geometry, entries$).pipe(
          recover(`making a ${t.type} shape`, () => [] as CamShape[]),
        ),
        working$,
      ),
    ),
    shareLatest(),
  );

  const outline$ = applyTransforms(
    shape$,
    shapeTransforms$,
    geometry$,
    working$,
  );

  // A 3D model is a mesh, placed by the transforms that work in three
  // dimensions (in one go: they're quick); its outline is the rectangle
  // round it.
  const isModel$ = shapeParameters$.pipe(
    map((p) => p.type === 'model'),
    distinctUntilChanged(),
    shareLatest(),
  );
  const mesh$ = isModel$.pipe(
    switchMap((isModel) =>
      !isModel
        ? of(null)
        : combineLatest([
            shapeParameters$.pipe(
              map((p) => (p.type === 'model' ? p.modelFile : '')),
              distinctUntilChanged(),
            ),
            shapeTransforms$.pipe(
              map((transforms) =>
                (transforms ?? []).flatMap(
                  ({ id: _, expanded: __, disabled, ...transform }) =>
                    disabled || !MESH_TRANSFORMS.includes(transform.type)
                      ? []
                      : [transform as MeshTransform],
                ),
              ),
              distinctJson(),
            ),
          ]).pipe(
            switchMap(([file, transforms]) =>
              race(
                worker
                  .modelShape(file, transforms)
                  .pipe(
                    recover<Float32Array | null>(
                      'reading a 3D model',
                      () => null,
                    ),
                  ),
                working$,
              ),
            ),
          ),
    ),
    shareLatest(),
  );
  const result$ = isModel$.pipe(
    switchMap((isModel) =>
      !isModel
        ? outline$
        : mesh$.pipe(
            map((mesh): CamShape[] => {
              const polygons = mesh ? meshFootprint(mesh) : [];
              return polygons.length
                ? [{ sourceShapeId: shapeId, polygons }]
                : [];
            }),
          ),
    ),
    shareLatest(),
  );

  return { shapeId, result$, mesh$, shapeParameters$, shapeTransforms$ };
}

/** The shape's polygons, before its transforms. */
function resolveShape(
  t: ShapeParameters,
  shapeId: string,
  geometry: GeometrySettings,
  entries$: Observable<ShapeEntry[]>,
): Observable<CamShape[]> {
  // In a loop (see `shapesInLoops`): nothing, without asking the others.
  if ((t as { loop?: boolean }).loop) {
    return of([]);
  }
  switch (t.type) {
    case 'boolean': {
      const operands = t.operands ?? [];
      if (!operands.length || !t.fillRule) {
        return of([]);
      }
      return combineLatest(
        operands.map((o) => resultOf(entries$, o.shapeId)),
      ).pipe(
        debounceTime(0),
        switchMap((shapes) =>
          worker.applyBooleanOperations(
            shapes.map((shape, i) => ({
              shape,
              // The first shape is the starting point.
              operation:
                i === 0 ? undefined : (operands[i].operation ?? 'union'),
            })),
            t.fillRule,
            shapeId,
            geometry,
          ),
        ),
      );
    }

    case 'copy':
      // Another shape's result, as this shape's (so the transforms and
      // operations work on it).
      // With layers picked, only what's in those (an SVG's Inkscape layers).
      return resultOf(entries$, t.copyOfId).pipe(
        map((source) =>
          source
            .filter(
              (s) =>
                !t.copyLayers?.length ||
                (s.layer !== undefined && t.copyLayers.includes(s.layer)),
            )
            .map((s) => ({ ...s, sourceShapeId: shapeId })),
        ),
      );

    case 'text':
      return worker.importText(t, shapeId, geometry);

    case 'trace':
      return worker.traceBitmap(
        {
          image: t.image,
          threshold: t.traceThreshold,
          invert: t.traceInvert,
          width: t.traceWidth,
          minArea: t.traceMinArea,
          smoothing: t.traceSmoothing,
        },
        shapeId,
        geometry,
      );

    case 'points':
      // Quick enough to make here.
      return of(pointPattern(t, shapeId, geometry));

    case 'hinge-cup':
      return of(hingeCup(t, shapeId, geometry));

    case 'nest': {
      const items = t.nestItems ?? [];
      if (!items.length) {
        return of([]);
      }
      return combineLatest(
        items.map((item) => resultOf(entries$, item?.shapeId)),
      ).pipe(
        debounceTime(0),
        map((shapes) => nestShapes(t, shapes, shapeId)),
      );
    }

    case 'nest-layer': {
      const layers = t.nestLayers ?? [];
      // The nest's settings, as they change.
      const nest$ = entries$.pipe(
        map((entries) => entries.find((e) => e.shapeId === t.nestOfId)),
        distinctUntilChanged(),
        switchMap((entry) => entry?.shapeParameters$ ?? of(null)),
        distinctUntilChanged((a, b) => deepEqual(a, b)),
      );
      return nest$.pipe(
        switchMap((nest) => {
          if (nest?.type !== 'nest' || !layers.length) {
            return of([] as CamShape[]);
          }
          const items = nest.nestItems ?? [];
          if (!items.length) {
            return of([] as CamShape[]);
          }
          return combineLatest([
            combineLatest(
              items.map((item) => resultOf(entries$, item?.shapeId)),
            ),
            combineLatest(
              layers.map((layer) => resultOf(entries$, layer?.shapeId)),
            ),
          ]).pipe(
            debounceTime(0),
            map(([itemShapes, layerShapes]) =>
              nestLayerShapes(nest, itemShapes, layers, layerShapes, shapeId),
            ),
          );
        }),
      );
    }

    default:
      return worker.importSvg(
        createSvgFromShape(t),
        shapeId,
        geometry,
        t.type === 'svg' ? t.svgLayers : undefined,
      );
  }
}

/** Another shape's result (with its transforms applied). */
function resultOf(
  entries$: Observable<ShapeEntry[]>,
  shapeId: string,
): Observable<CamShape[]> {
  return entries$.pipe(
    switchMap(
      (s) =>
        s.find((v) => v.shapeId === shapeId)?.result$ ??
        // Deleted or unset shape: treat as empty instead of waiting forever
        // (which stalls every shape).
        of([] as CamShape[]),
    ),
    distinctUntilChanged(),
  );
}

/**
 * Chains the shape's transforms: each one's output feeds the next one's
 * input. Like shapes, transforms keep their pipeline across emissions, so
 * editing one only re-runs it and the ones after it.
 */
function applyTransforms(
  shape$: Observable<CamShape[]>,
  shapeTransforms$: Observable<ShapeType['transforms']>,
  geometry$: Observable<GeometrySettings>,
  working$: Observable<never>,
): Observable<CamShape[]> {
  const transforms$ = shapeTransforms$.pipe(
    scan(
      (ctx, transforms) =>
        transforms.map(
          ({ id: transformId, expanded: _, disabled, ...transformParams }) => {
            const params = disabled ? null : transformParams;
            const existing = ctx.find((t) => t.transformId === transformId);
            if (existing) {
              existing.transformParameters$.next(params);
              return existing;
            }
            return createTransformEntry(
              transformId,
              params,
              geometry$,
              working$,
            );
          },
        ),
      [] as TransformEntry[],
    ),
  );

  return transforms$.pipe(
    switchMap((all) => {
      let input$ = shape$;

      const watch: Observable<never>[] = [];
      for (const entry of all) {
        watch.push(
          input$.pipe(
            tap((v) => entry.input.next(v)),
            ignoreElements(),
          ),
        );
        input$ = entry.output$;
      }
      return merge(input$, ...watch);
    }),
    shareLatest(),
  );
}

function createTransformEntry(
  transformId: string,
  transformParameters: TransformParameters | null,
  geometry$: Observable<GeometrySettings>,
  working$: Observable<never>,
): TransformEntry {
  const transformParameters$ = new BehaviorSubject(transformParameters);
  // Replays the latest input, so new settings apply to it right away.
  const input = new ReplaySubject<CamShape[]>(1);

  const output$ = combineLatest([
    transformParameters$.pipe(distinctJson()),
    geometry$,
  ]).pipe(
    switchMap(([transform, geometry]) =>
      input.pipe(
        distinctUntilChanged(),
        switchMap((shape) =>
          transform
            ? race(
                worker.applyTransform(shape, transform, geometry).pipe(
                  // Left as it came in.
                  recover(
                    `applying a ${transform.type} transform`,
                    () => shape,
                  ),
                ),
                working$,
              )
            : of(shape),
        ),
      ),
    ),
    shareLatest(),
  );

  return { transformId, transformParameters$, input, output$ };
}
