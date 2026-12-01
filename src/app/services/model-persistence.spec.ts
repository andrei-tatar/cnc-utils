import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { emptyModel, ModelType } from '../model-editor/model';
import { MODEL_VERSION, storedModel } from '../model-editor/migrations';
import { CloudProjects } from '../projects/cloud-projects.service';
import {
  openAppDb,
  PROJECT_STORE,
  requestResult,
  transactionDone,
} from './app-db';
import {
  loadedState,
  loadModel,
  preloadModel,
  readSavedLate,
  saveModel,
} from './model-persistence';
import { ModelStore } from './model-store.service';

const tick = (ms = 0) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function modelWith(value: number): ModelType {
  return {
    ...emptyModel(),
    variables: [{ id: 'v', name: 'a', value }],
  } as ModelType;
}

/** The copy of the open project kept in IndexedDB, as stored. */
async function storedCopy(): Promise<{ model: any; savedAt: number }> {
  const db = (await openAppDb())!;
  return requestResult(
    db.transaction(PROJECT_STORE).objectStore(PROJECT_STORE).get('model'),
  );
}

async function putCopy(value: unknown) {
  const db = (await openAppDb())!;
  const tx = db.transaction(PROJECT_STORE, 'readwrite');
  tx.objectStore(PROJECT_STORE).put(value, 'model');
  await transactionDone(tx);
}

describe('model persistence', () => {
  beforeEach(() => {
    localStorage.removeItem('model');
    localStorage.removeItem('modelSavedAt');
  });

  it('loads what was saved', async () => {
    await saveModel(modelWith(3), null);
    await preloadModel();
    expect(loadModel()).toEqual(modelWith(3));
    expect(loadedState()).toBe('ok');
  });

  it('loads the newer copy when localStorage has one', async () => {
    await saveModel(modelWith(1), null);
    localStorage.setItem('model', JSON.stringify(storedModel(modelWith(2))));
    localStorage.setItem('modelSavedAt', String(Date.now() + 60_000));
    await preloadModel();
    expect(loadModel()).toEqual(modelWith(2));
  });

  it('opens a project of a newer version as it is, and says so', async () => {
    const newer = { ...emptyModel(), version: MODEL_VERSION + 1, future: 1 };
    await putCopy({ model: newer, savedAt: Date.now() });
    await preloadModel();
    const loaded: any = loadModel();
    expect(loaded.future).toBe(1);
    expect(loadedState()).toBe('newer');
    // Were it saved again, it'd keep its own version.
    expect(storedModel(loaded).version).toBe(MODEL_VERSION + 1);
  });

  it('reads a copy saved after the one loaded, and only that', async () => {
    await saveModel(modelWith(1), null);
    await preloadModel();
    loadModel();
    expect(await readSavedLate()).toBeNull();
    await tick(5);
    await saveModel(modelWith(4), null);
    expect((await readSavedLate())?.model).toEqual(modelWith(4));
  });
});

describe('ModelStore saving the work', () => {
  class NoCloud {
    readonly user$ = new BehaviorSubject(null);
    readonly projects$ = new BehaviorSubject(null);
    start() {}
  }

  let store: ModelStore;

  beforeEach(async () => {
    localStorage.removeItem('model');
    localStorage.removeItem('modelSavedAt');
    await saveModel(modelWith(1), null);
    await preloadModel();
    TestBed.configureTestingModule({
      providers: [{ provide: CloudProjects, useValue: new NoCloud() }],
    });
    store = TestBed.inject(ModelStore);
    await store.ready;
  });

  it('doesn’t save when hidden or closed with nothing changed', async () => {
    const before = (await storedCopy()).savedAt;
    // Another tab saves meanwhile: hiding this one mustn't undo that.
    await tick(5);
    await saveModel(modelWith(9), null);
    const other = (await storedCopy()).savedAt;
    expect(other).toBeGreaterThan(before);
    window.dispatchEvent(new Event('pagehide'));
    await tick(600);
    const after = await storedCopy();
    expect(after.savedAt).toBe(other);
    expect(after.model.variables[0].value).toBe(9);
  });

  it('saves what changed when hidden', async () => {
    store.set(modelWith(5));
    window.dispatchEvent(new Event('pagehide'));
    await tick(50);
    expect((await storedCopy()).model.variables[0].value).toBe(5);
  });
});
