import { BehaviorSubject, filter, Observable, Subject } from 'rxjs';

/** Why an operation's G-code isn't what it should be. */
export type OperationFailure = {
  /** `routing`: it cuts nothing; `tabs`: it cuts through its tabs. */
  kind: 'routing' | 'tabs';
  message: string;
};

/**
 * Operations whose routing (or keeping out of the tabs) failed, by
 * operation id, then by the angle it's routed for. The pipelines carry on
 * with a harmless result (see `recover`), so the rest of the job still
 * shows; this is what lets the job checks say the G-code is missing cuts.
 */
const failures = new BehaviorSubject<
  ReadonlyMap<string, ReadonlyMap<string, OperationFailure>>
>(new Map());

export const failedOperations$: Observable<
  ReadonlyMap<string, ReadonlyMap<string, OperationFailure>>
> = failures.asObservable();

/** Records that `operationId`, routed for `at`, failed. */
export function operationFailed(
  operationId: string,
  at: string,
  failure: OperationFailure,
): void {
  const all = new Map(failures.value);
  const own = new Map(all.get(operationId) ?? []);
  own.set(`${failure.kind}@${at}`, failure);
  all.set(operationId, own);
  failures.next(all);
}

/** Records that `operationId`, routed for `at`, worked (this `kind`). */
export function operationSucceeded(
  operationId: string,
  at: string,
  kind: OperationFailure['kind'],
): void {
  const own = failures.value.get(operationId);
  const key = `${kind}@${at}`;
  if (!own?.has(key)) return;
  const all = new Map(failures.value);
  const left = new Map(own);
  left.delete(key);
  if (left.size) all.set(operationId, left);
  else all.delete(operationId);
  failures.next(all);
}

/** The failures of operations still in the job, one per operation. */
export function failureList(
  all: ReadonlyMap<string, ReadonlyMap<string, OperationFailure>>,
  operationIds: ReadonlySet<string>,
): { operationId: string; failure: OperationFailure }[] {
  return [...all]
    .filter(([id]) => operationIds.has(id))
    .map(([operationId, own]) => {
      // Cutting nothing is worse than cutting through tabs.
      const list = [...own.values()];
      const failure =
        list.find((f) => f.kind === 'routing') ?? (list[0] as OperationFailure);
      return { operationId, failure };
    });
}

const retries = new Subject<void>();

/** Asks every operation that failed (or was stopped) to try again. */
export function retryFailed(): void {
  retries.next();
}

/** When `operationId` should try again: asked to while it has failed. */
export function retryOf(operationId: string): Observable<void> {
  return retries.pipe(filter(() => failures.value.has(operationId)));
}
