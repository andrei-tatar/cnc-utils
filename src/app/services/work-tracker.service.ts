import { Injectable } from '@angular/core';
import {
  BehaviorSubject,
  debounceTime,
  distinctUntilChanged,
  map,
  Observable,
} from 'rxjs';
import { activity$, stopJobs, WorkActivity } from '../../worker';
import { retryFailed } from '../pipeline/failed-operations';

/** Making the shapes: quick, and needed by everything. Never stopped. */
const SHAPE_WORK = new Set([
  'importSvg',
  'importText',
  'traceBitmap',
  'applyTransform',
  'applyBooleanOperations',
  'modelShape',
]);

/** What's being worked out, for the progress shown while it is. */
export type WorkProgress = {
  /** What, in a few words ("routing", "carving a relief"). */
  label: string;
  /** Jobs done, and in all (done, running and waiting). */
  done: number;
  total: number;
  /** Whether some of it can be stopped (not only shapes being made). */
  stoppable: boolean;
};

/** Tracks whether any worker computation is running, for the spinner. */
@Injectable({ providedIn: 'root' })
export class WorkTracker {
  private locks = new BehaviorSubject(0);

  /**
   * Never emits; counts as work in progress while subscribed. `race` it
   * against a worker call so the work counts until the call emits.
   */
  readonly working$ = new Observable<never>(() => {
    this.locks.next(this.locks.value + 1);
    return () => this.locks.next(this.locks.value - 1);
  });

  readonly isWorking$ = this.locks.pipe(
    map((locks) => locks > 0),
    distinctUntilChanged(),
    debounceTime(100),
  );

  /** What the workers are doing, while they are (null when idle). */
  readonly progress$: Observable<WorkProgress | null> = activity$.pipe(
    map(progressOf),
    distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
    debounceTime(100),
  );

  /**
   * Stops the toolpaths, reliefs and simulation being worked out (not the
   * shapes): the operations stopped are left out until `resume`.
   */
  stop(): void {
    stopJobs((work) => !SHAPE_WORK.has(work));
  }

  /** Works out again what was stopped (or failed). */
  resume(): void {
    retryFailed();
  }
}

function progressOf(a: WorkActivity): WorkProgress | null {
  if (!a.running.length && !a.queued) return null;
  return {
    label: describeWork(a.running),
    done: a.done,
    total: a.done + a.running.length + a.queued,
    stoppable: a.running.some((w) => !SHAPE_WORK.has(w)) || a.queued > 0,
  };
}

/** The work the most workers are on, in a few words. */
function describeWork(running: string[]): string {
  const labels = running.map(workLabel);
  const counts = new Map<string, number>();
  for (const l of labels) counts.set(l, (counts.get(l) ?? 0) + 1);
  return (
    [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'waiting for a worker'
  );
}

function workLabel(work: string): string {
  if (SHAPE_WORK.has(work)) return 'making shapes';
  if (/relief/i.test(work)) return 'carving a relief';
  if (/^simulate|SolidUnder/.test(work)) return 'simulating';
  if (work === 'keepTabs') return 'keeping cuts out of the tabs';
  if (work === 'jobClearances') return 'checking the moves';
  return 'working out toolpaths';
}
