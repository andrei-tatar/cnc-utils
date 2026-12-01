import { PreviewModel, shapeModels } from '../pipeline/relief-models';
import { inject, Injectable } from '@angular/core';
import {
  combineLatest,
  concatMap,
  filter,
  firstValueFrom,
  BehaviorSubject,
  debounceTime,
  distinctUntilChanged,
  map,
  Observable,
  of,
  race,
  switchMap,
  ReplaySubject,
  share,
  shareReplay,
  startWith,
  Subject,
} from 'rxjs';
import { CamPath, CamShape, Highlight } from '../../cam/types';
import {
  buildProgram,
  buildProgramPerTool,
  generateGcodeFromOperations,
  operationDescriptions,
  Program,
  programPaths,
  programTime,
} from '../pipeline/gcode';
import {
  resolveStock,
  StockOptions,
  stockAround,
  stockOffset,
} from '../../cam/stock';
import { resolveGcodeOptions } from '../../cam/gcode-options';
import { shapesToSvg } from '../../cam/svg-export';
import { distinctJson } from '../pipeline/operators';
import { describeOperation } from '../model-editor/operations/describe';
import {
  hiddenShapeIds,
  highlightFromModel,
  reuseUnchangedPaths,
} from '../pipeline/preview';
import { generateShapesFromModel } from '../pipeline/shapes';
import { downloadFile, fileNameFrom } from '../project-file';
import { createZip } from '../zip';
import { setupSheetHtml } from '../setup-sheet';
import { CutListRow, cutListCsv } from '../cut-list';
import { nestLayout } from '../pipeline/nest';
import { shapeLabel } from '../model-editor/shapes/describe';
import { borrowedShapeId } from '../model-editor/operations/describe';
import { nestPolygons } from '../../cam/polygon-nesting';
import { hasArcs, polygonsBounds } from '../../cam/arcs';
import { JobWarning } from '../../cam/job-checks';
import type { Simulation } from '../../cam/simulate-rotary';
import {
  loadSimulationQuality,
  saveSimulationQuality,
  SIMULATION_CELLS,
  SimulationQuality,
  SimulationInput,
  simulationInput,
} from '../pipeline/simulation';
import { rotarySimulator } from '../pipeline/rotary-simulation';
import worker from '../../worker';
import {
  clearanceInput,
  failureWarnings,
  jobChecks,
  unresolvedWarnings,
  withClearances,
} from '../pipeline/job-checks';
import type { ClearanceReport } from '../../cam/clearance';
import { numberedToolLabel } from '../model-editor/tools';
import { getModelMetadata } from '../store';
import { ModelFieldConfig, ModelType } from '../model-editor/model';
import {
  resolveModel,
  unresolvedNumbers,
} from '../model-editor/variables/resolve';
import { failedOperations$ } from '../pipeline/failed-operations';
import { ProjectCommands } from '../projects/project-commands.service';
import { ShapeEditing, shapeEditing } from '../model-editor/shape-editing';
import { ShapeExporter } from '../model-editor/shapes/shape-export';
import { collapsedSections$ } from '../model-editor/components/collapsed-sections';
import { ModelStore } from './model-store.service';
import { WorkTracker } from './work-tracker.service';
import { rotaryOf } from '../../cam/rotary';
import {
  jobFlip,
  onBack,
  operationAngles,
  operationWrap,
} from '../model-editor/operations/rotation';
import {
  cutOperations,
  flatOperations,
} from '../model-editor/operations/flatten';
import { recover, reportError } from '../pipeline/errors';
import {
  GcodeView,
  gcodeView,
  loadGcodeShown,
  saveGcodeShown,
} from '../pipeline/gcode-view';

/**
 * Wires the reactive graph: model → shapes → G-code → toolpaths, plus what
 * the preview shows highlighted or hidden.
 */
@Injectable({ providedIn: 'root' })
export class CamService implements ShapeExporter {
  private store = inject(ModelStore);
  private workTracker = inject(WorkTracker);
  private commands = inject(ProjectCommands);

  /**
   * The model with the variables worked out and put in place of the
   * expressions in number fields. Changing a variable re-emits it, and the
   * pipelines below then re-run whatever its new value changes.
   */
  private readonly resolved$ = this.store.changes$.pipe(
    map((raw) => ({ raw, model: resolveModel(raw, ModelFieldConfig) })),
    shareReplay({ bufferSize: 1, refCount: false }),
  );
  private readonly model$: Observable<ModelType> = this.resolved$.pipe(
    map(({ model }) => model),
    shareReplay({ bufferSize: 1, refCount: false }),
  );

  /**
   * The shape open in the editor, which the preview edits, with the points
   * of it that can be dragged there (see `shapeEditing`).
   */
  readonly editing$: Observable<ShapeEditing | null> = this.resolved$.pipe(
    map(({ raw, model }) => shapeEditing(raw, model)),
    distinctJson(),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  private readonly shapes = generateShapesFromModel(
    this.model$,
    this.workTracker.working$,
  );

  readonly shapes$: Observable<CamShape[]> = this.shapes.all$;

  readonly program$: Observable<Program> = generateGcodeFromOperations(
    this.model$,
    this.shapes,
    this.workTracker.working$,
  ).pipe(share({ connector: () => new ReplaySubject(1) }));

  /**
   * The toolpaths for the preview, straight from the program (no G-code is
   * written for it). Unchanged paths keep their identity across edits, so
   * the viewer only redraws what changed.
   */
  readonly paths$: Observable<CamPath[]> = this.program$.pipe(
    map((program) => programPaths(program)),
    reuseUnchangedPaths(),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /**
   * What the job's moves run into, checked against the material in the
   * worker (see `checkClearances`): null until it's done, and when it
   * can't be checked.
   */
  private readonly clearances$: Observable<ClearanceReport | null> =
    combineLatest([this.paths$, this.model$]).pipe(
      debounceTime(500),
      map(([paths, model]) => ({ paths, input: clearanceInput(paths, model) })),
      // Edits that change neither the moves, their bits nor the stock
      // don't check again.
      distinctUntilChanged(
        (a, b) =>
          a.paths.length === b.paths.length &&
          a.paths.every((path, i) => path === b.paths[i]) &&
          JSON.stringify(a.input) === JSON.stringify(b.input),
      ),
      switchMap(({ paths, input }) =>
        input
          ? worker
              .jobClearances(
                paths,
                input.tools,
                input.stock,
                input.holderDiameter,
                input.sides,
              )
              .pipe(
                recover<ClearanceReport | null>(
                  'checking the moves against the material',
                  () => null,
                ),
                startWith(null),
              )
          : of(null),
      ),
      shareReplay({ bufferSize: 1, refCount: true }),
    );

  /** What to look at before cutting (see `checkJob`), warnings first. */
  readonly warnings$: Observable<JobWarning[]> = combineLatest([
    combineLatest([this.resolved$, this.paths$, this.shapes$]).pipe(
      // Shapes and paths settle one after the other: check once they have.
      debounceTime(150),
      map(([{ raw, model }, paths, shapes]) => ({
        raw,
        model,
        warnings: jobChecks(model, paths, shapes),
      })),
    ),
    this.clearances$,
    failedOperations$,
  ]).pipe(
    map(([{ raw, model, warnings }, clearances, failures]) => [
      ...this.inputWarnings(raw, model, failures),
      ...withClearances(warnings, clearances, model),
    ]),
    distinctJson(),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /** The 3D model shapes' meshes, for the preview to show. */
  readonly models$: Observable<PreviewModel[]> = shapeModels(
    this.model$,
    this.shapes,
  );

  /** Whether to simulate the material left (see `simulation$`). */
  readonly simulate$ = new BehaviorSubject(false);

  /** How finely to simulate (see `SIMULATION_CELLS`), kept in this browser. */
  readonly simulationQuality$ = new BehaviorSubject<SimulationQuality>(
    loadSimulationQuality(),
  );

  setSimulationQuality(quality: SimulationQuality) {
    saveSimulationQuality(quality);
    this.simulationQuality$.next(quality);
  }

  /**
   * While simulating: what's left of the stock (or, without stock, of a
   * block round the cuts) once every toolpath is cut. Null otherwise.
   */
  readonly simulation$: Observable<Simulation | null> = this.simulate$.pipe(
    distinctUntilChanged(),
    switchMap((on) =>
      !on
        ? of(null)
        : combineLatest([
            this.paths$,
            this.model$,
            this.simulationQuality$,
          ]).pipe(
            debounceTime(300),
            map(([paths, model, quality]) => ({
              paths,
              input: simulationInput(paths, model),
              cells: SIMULATION_CELLS[quality],
            })),
            // Edits that change neither the cuts, their bits nor the stock
            // (renames, feeds) don't simulate again.
            distinctUntilChanged(
              (a, b) =>
                a.paths.length === b.paths.length &&
                a.paths.every((path, i) => path === b.paths[i]) &&
                a.cells === b.cells &&
                JSON.stringify(a.input) === JSON.stringify(b.input),
            ),
            switchMap(({ paths, input, cells }) =>
              input
                ? race(
                    simulate(paths, input, cells).pipe(
                      recover<Simulation | null>(
                        'simulating the cuts',
                        () => null,
                      ),
                    ),
                    this.workTracker.working$,
                  )
                : of(null),
            ),
          ),
    ),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /** Whether the G-code is shown beside the preview (see `gcodeView$`). */
  readonly gcodeShown$ = new BehaviorSubject(loadGcodeShown());

  showGcode(shown: boolean) {
    saveGcodeShown(shown);
    this.gcodeShown$.next(shown);
  }

  /**
   * While the G-code is shown: the program written out line by line, each
   * with the move it makes in the preview (as downloaded, less the
   * embedded project). Null otherwise: nothing is written for it.
   */
  readonly gcodeView$: Observable<GcodeView | null> = this.gcodeShown$.pipe(
    distinctUntilChanged(),
    switchMap((shown) =>
      !shown
        ? of(null)
        : combineLatest([this.program$, this.model$]).pipe(
            // Operations settle one after the other: write it once they have.
            debounceTime(200),
            map(([program, model]) => ({
              program,
              descriptions: operationDescriptions(model),
            })),
            // Edits that change neither the moves nor what's said of them.
            distinctUntilChanged(
              (a, b) =>
                a.program === b.program &&
                JSON.stringify(a.descriptions) ===
                  JSON.stringify(b.descriptions),
            ),
            map(({ program, descriptions }) => {
              try {
                return gcodeView(program, descriptions);
              } catch (error) {
                reportError('writing the G-code', error);
                return null;
              }
            }),
          ),
    ),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /** The shapes marked as clamps (keep-out zones), for the preview. */
  readonly clampShapes$: Observable<string[]> = this.model$.pipe(
    map((model) => model.shapes.filter((s) => s.clamp).map((s) => s.id)),
    distinctJson(),
  );

  readonly hiddenShapes$: Observable<string[]> = hiddenShapeIds(
    this.store.model$,
    collapsedSections$,
  );

  readonly highlight$: Observable<Highlight> = highlightFromModel(
    this.store.model$,
    collapsedSections$,
  );

  /**
   * The stock, and where the G-code's zero is in design coordinates (it can
   * depend on the toolpaths: see the reference point option).
   */
  readonly stock$: Observable<StockView> = combineLatest([
    this.model$,
    this.program$,
  ]).pipe(
    map(([model, program]) => {
      const stock = resolveStock(model.stock);
      const offset = program.options.offset ?? stockOffset(stock);
      return {
        stock,
        zero: { x: -offset.x, y: -offset.y, z: -offset.z },
      };
    }),
    distinctJson(),
  );

  /**
   * A stock corner and size that go round every operation's cuts, enabled
   * or not (the shape each cuts, grown by its tool's diameter); null without
   * any.
   */
  async stockToFit(): Promise<ReturnType<typeof stockAround>> {
    await this.settled();
    const model = await firstValueFrom(this.model$);
    const operations = flatOperations(model.operations);
    const cuts = await Promise.all(
      operations.map(async (operation) => {
        const shapeId = borrowedShapeId(operation, operations);
        if (!shapeId) return null;
        const shapes = await firstValueFrom(this.shapes.byId(shapeId));
        const tool = model.tools.find((t) => t.id === operation.toolId);
        return {
          polygons: shapes.flatMap((s) => s.polygons),
          margin: tool?.diameter ?? 0,
        };
      }),
    );
    return stockAround(cuts.filter((c) => !!c));
  }

  /** Roughly how long the job takes, in all and per operation. */
  readonly time$: Observable<TimeSummary> = combineLatest([
    this.program$.pipe(map(programTime)),
    this.model$,
  ]).pipe(
    map(([time, model]) => ({
      total: time.total,
      operations: flatOperations(model.operations)
        .filter((o) => (time.byOperation.get(o.id) ?? 0) > 0)
        .map((o) => ({
          name:
            o.name ||
            describeOperation(
              o,
              model.shapes,
              model.tools,
              flatOperations(model.operations),
            ),
          seconds: time.byOperation.get(o.id)!,
        })),
    })),
  );

  /** What to check before cutting, one line each (for the setup sheet). */
  readonly notes$: Observable<string[]> = this.warnings$.pipe(
    map((warnings) =>
      warnings.map((w) => (w.level === 'warning' ? `⚠ ${w.text}` : w.text)),
    ),
  );

  private download$ = new Subject<'one' | 'per-tool'>();

  constructor() {
    this.download$
      .pipe(
        // Once what was just changed is routed (the project embedded as it
        // is now); a file that can't be written is reported, and the next
        // download tries again.
        concatMap(async (how) => {
          try {
            const files = await this.gcode(how, true);
            // Operations whose routing failed aren't in it: say so first.
            const failed = failureWarnings(
              await firstValueFrom(failedOperations$),
              await firstValueFrom(this.model$),
            );
            if (
              failed.length &&
              !(await this.commands.confirm(
                'Download incomplete G-code?',
                `${failed.map((w) => w.text).join('. ')}.`,
                'Download anyway',
              ))
            ) {
              return null;
            }
            return { how, files };
          } catch (error) {
            reportError('writing the G-code', error);
            return null;
          }
        }),
        filter((download) => download !== null),
      )
      .subscribe(({ how, files }) => {
        // Named after the saved project the work belongs to, if any.
        const name = `${
          fileNameFrom(this.store.project?.name ?? '') || 'gcode'
        }-${new Date().getTime()}`;
        if (how === 'one') {
          downloadFile(files[0].gcode, `${name}.nc`);
          return;
        }
        downloadFile(
          createZip(files.map(({ name, gcode }) => ({ name, data: gcode }))),
          `${name}-by-tool.zip`,
        );
      });
  }

  /**
   * Waits for the work in progress (shapes, toolpaths) to be done, so what
   * comes next is up to date.
   */
  async settled() {
    // Let an edit just made start its work first.
    await new Promise((resolve) => setTimeout(resolve));
    await firstValueFrom(this.workTracker.isWorking$.pipe(filter((w) => !w)));
  }

  /**
   * The G-code once the work in progress is done: one file, or one per
   * tool run (`per-tool`, numbered file names), with the project embedded
   * when `withProject`.
   */
  async gcode(how: 'one' | 'per-tool', withProject: boolean) {
    await this.settled();
    return this.gcodeFiles(
      await firstValueFrom(this.program$),
      how,
      withProject,
    );
  }

  private async gcodeFiles(
    program: Program,
    how: 'one' | 'per-tool',
    withProject: boolean,
  ): Promise<GcodeFile[]> {
    const model = await firstValueFrom(this.model$);
    const metadata = withProject
      ? await getModelMetadata(this.store.value)
      : undefined;
    const descriptions = operationDescriptions(model);
    if (how === 'one') {
      return [
        {
          name: 'program.nc',
          gcode: buildProgram(program, metadata, descriptions),
        },
      ];
    }
    return buildProgramPerTool(program, metadata, descriptions).map(
      (file, i) => ({
        name: `${String(i + 1).padStart(2, '0')}-${
          fileNameFrom(
            file.toolNumber === null
              ? 'no-tool'
              : `T${file.toolNumber} ${file.label}`,
          ) || 'tool'
        }.nc`,
        toolNumber: file.toolNumber,
        gcode: file.gcode,
      }),
    );
  }

  /**
   * What to look at before cutting, once the work in progress is done,
   * with the moves checked against the material (see `warnings$`).
   */
  async jobWarnings(): Promise<JobWarning[]> {
    await this.settled();
    const [model, paths, shapes] = await firstValueFrom(
      combineLatest([this.model$, this.paths$, this.shapes$]),
    );
    const input = clearanceInput(paths, model);
    const clearances = input
      ? await firstValueFrom(
          worker
            .jobClearances(
              paths,
              input.tools,
              input.stock,
              input.holderDiameter,
              input.sides,
            )
            .pipe(
              recover<ClearanceReport | null>(
                'checking the moves against the material',
                () => null,
              ),
            ),
          { defaultValue: null },
        )
      : null;
    const raw = this.store.value;
    return [
      ...this.inputWarnings(
        raw,
        model,
        await firstValueFrom(failedOperations$),
      ),
      ...withClearances(jobChecks(model, paths, shapes), clearances, model),
    ];
  }

  /**
   * What's wrong with the job's inputs rather than its cuts: numbers that
   * can't be worked out, operations that couldn't be routed.
   */
  private inputWarnings(
    raw: ModelType,
    model: ModelType,
    failures: Parameters<typeof failureWarnings>[0],
  ): JobWarning[] {
    return [
      ...failureWarnings(failures, model),
      ...unresolvedWarnings(
        unresolvedNumbers(raw as any, ModelFieldConfig),
        model,
      ),
    ];
  }

  /** A shape's outlines (after its transforms), once they're made. */
  async shapeResult(shapeId: string): Promise<CamShape[]> {
    await this.settled();
    return firstValueFrom(this.shapes.byId(shapeId));
  }

  /** A shape as SVG in millimetres (see `exportShapeSvg`). */
  async shapeSvg(shapeId: string, name: string): Promise<string> {
    const shapes = await this.shapeResult(shapeId);
    const model = await firstValueFrom(this.model$);
    const options = resolveGcodeOptions(model.gcode);
    // Points as close as the geometry's precision, the curve between them as
    // close as the shapes follow the original curves.
    const points = Math.max(0.005, 10 ** -options.geometryDecimals);
    return shapesToSvg(
      shapes,
      { points, chords: points + options.curveTolerance },
      name,
    );
  }

  /** Downloads the latest G-code (with the project embedded). */
  download() {
    this.download$.next('one');
  }

  /**
   * Downloads the G-code as one file per tool, in a zip: for machines that
   * can't change tools in a program.
   */
  downloadPerTool() {
    this.download$.next('per-tool');
  }

  /**
   * Opens the setup sheet for the job in a new tab: stock, zero, tools in
   * order, operations with their times, a drawing from above. Opened at
   * once (browsers only allow it straight after a click), filled in when the
   * work in progress is done.
   */
  async openSetupSheet() {
    const tab = window.open('', '_blank');
    if (!tab) return;
    tab.document.write(
      '<p style="font: 14px system-ui">Preparing the setup sheet…</p>',
    );
    const html = await this.setupSheet();
    tab.document.open();
    tab.document.write(html);
    tab.document.close();
  }

  /** The setup sheet's page, once the work in progress is done. */
  async setupSheet(): Promise<string> {
    await this.settled();
    const [model, program, shapes, paths, view, notes] = await firstValueFrom(
      combineLatest([
        this.model$,
        this.program$,
        this.shapes$,
        this.paths$,
        this.stock$,
        this.notes$,
      ]),
    );
    const time = programTime(program);
    const all = flatOperations(model.operations);
    const operations = cutOperations(model.operations)
      .filter((o) => (time.byOperation.get(o.id) ?? 0) > 0)
      .map((o) => {
        const tool = model.tools.find((t) => t.id === o.toolId);
        return {
          id: o.id,
          name: o.name || describeOperation(o, model.shapes, model.tools, all),
          tool: tool ? numberedToolLabel(tool) : null,
          angles: rotaryOf(view.stock)
            ? operationAngles(o, model.operations)
            : null,
          wrapped: !!rotaryOf(view.stock) && operationWrap(o, all),
          side: jobFlip(model.operations, view.stock)
            ? onBack(o, model.operations)
              ? ('back' as const)
              : ('front' as const)
            : null,
          seconds: time.byOperation.get(o.id)!,
        };
      });
    return setupSheetHtml({
      title: this.store.project?.name || 'Untitled project',
      date: new Date(),
      stock: view.stock,
      zero: view.zero,
      options: program.options,
      operations,
      total: time.total,
      shapes: shapes.filter(
        (s) => !model.shapes.find((m) => m.id === s.sourceShapeId)?.hidden,
      ),
      // Seen from above: not the cuts with the stock turned.
      paths: paths.filter((p) => p.rotation === undefined),
      notes,
    });
  }

  /**
   * Downloads the cut list as CSV: every nest's parts with where they go,
   * or, without nests, the parts the outside profiles cut out.
   */
  async downloadCutList() {
    const rows = await this.cutList();
    const name = fileNameFrom(this.store.project?.name ?? '');
    // With a byte order mark, so spreadsheets read it as UTF-8 (Ø, ×).
    downloadFile(
      '\ufeff' + cutListCsv(rows),
      `${name ? `${name}-` : ''}cut-list.csv`,
      'text/csv',
    );
  }

  /**
   * The cut list (see `downloadCutList`), once the work in progress is
   * done.
   */
  async cutList(): Promise<CutListRow[]> {
    await this.settled();
    const model = await firstValueFrom(this.model$);
    const stock = resolveStock(model.stock);
    const thickness = stock.enabled ? stock.thickness : null;
    const label = (id: string) =>
      shapeLabel(
        model.shapes.find((s) => s.id === id),
        model.shapes,
      );
    const resultOf = (id: string) => firstValueFrom(this.shapes.byId(id));
    const rows: CutListRow[] = [];

    for (const nest of model.shapes) {
      if (nest.type !== 'nest') continue;
      const items = nest.nestItems ?? [];
      const itemShapes = await Promise.all(
        items.map((item) => resultOf(item?.shapeId)),
      );
      const { result, boxes } = nestLayout(nest, itemShapes);
      const nestName = label(nest.id);
      const sorted = [...result.placements].sort(
        (a, b) => a.sheet - b.sheet || Number(a.key) - Number(b.key),
      );
      const size = (i: number) => {
        const box = boxes[i]!;
        const w = box.maxX - box.minX;
        const h = box.maxY - box.minY;
        return { length: Math.max(w, h), width: Math.min(w, h) };
      };
      for (const p of sorted) {
        const i = Number(p.key);
        rows.push({
          part: label(items[i].shapeId),
          copy: p.copy + 1,
          ...size(i),
          thickness,
          sheet: p.sheet + 1,
          x: p.x,
          y: p.y,
          turned: p.rotated,
          note: nestName,
        });
      }
      for (const u of result.unplaced) {
        const i = Number(u.key);
        rows.push({
          part: label(items[i].shapeId),
          copy: u.copy + 1,
          ...size(i),
          thickness,
          sheet: null,
          x: null,
          y: null,
          turned: null,
          note: `${nestName}: bigger than the sheet`,
        });
      }
    }

    if (!rows.length) {
      // No nests: what the outside profiles cut out, one row per outline.
      const operations = flatOperations(model.operations);
      const seen = new Set<string>();
      for (const op of cutOperations(model.operations)) {
        if (op.type !== 'profile' || op.side !== 'outside') {
          continue;
        }
        const shapeId = borrowedShapeId(op, operations);
        if (!shapeId || seen.has(shapeId)) continue;
        seen.add(shapeId);
        const shapes = await resultOf(shapeId);
        const outlines = nestPolygons(
          shapes
            .flatMap((s) => s.polygons)
            .filter((p) => p.close && (p.vertices.length > 2 || hasArcs(p))),
        );
        outlines.forEach(({ outer }, k) => {
          // Arcs included.
          const box = polygonsBounds([outer]);
          const w = box.maxX - box.minX;
          const h = box.maxY - box.minY;
          rows.push({
            part: label(shapeId),
            copy: k + 1,
            length: Math.max(w, h),
            width: Math.min(w, h),
            thickness,
            sheet: null,
            x: null,
            y: null,
            turned: null,
            note: '',
          });
        });
      }
    }

    return rows;
  }

  /**
   * Downloads one shape (after its transforms) as an SVG in millimetres,
   * with arcs and Béziers in place of the polygons' short segments, e.g. to
   * cut it on a laser. Waits for any work in progress, so it's up to date.
   */
  async exportShapeSvg(shapeId: string, name: string) {
    const svg = await this.shapeSvg(shapeId, name);
    downloadFile(svg, `${fileNameFrom(name) || 'shape'}.svg`, 'image/svg+xml');
  }
}

/** The stock as the preview shows it. */
/** Simulates a stock on a rotary axis, keeping each angle's result. */
const simulateRotary = rotarySimulator();

/** The material left (in the worker): a solid on a rotary axis. */
function simulate(
  paths: CamPath[],
  input: SimulationInput,
  cells: number,
): Observable<Simulation> {
  return input.rotary
    ? simulateRotary(paths, { ...input, rotary: input.rotary }, cells)
    : worker.simulateStock(paths, input.tools, input.stock, cells);
}

export type StockView = {
  stock: StockOptions;
  /** Where X0 Y0 Z0 of the G-code is, in design coordinates. */
  zero: { x: number; y: number; z: number };
};

/** A G-code file: the whole program, or one tool's run of it. */
export type GcodeFile = {
  name: string;
  /** The tool's number (null before any tool) when split by tool. */
  toolNumber?: number | null;
  gcode: string;
};

export type TimeSummary = {
  total: number;
  operations: { name: string; seconds: number }[];
};
