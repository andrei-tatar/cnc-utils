import { emptyModel, ModelType } from '../model-editor/model';
import {
  migrateModel,
  NewerProjectError,
  storedModel,
} from '../model-editor/migrations';
import { reportError } from '../pipeline/errors';
import type { Project } from '../projects';
import {
  openAppDb,
  openedAppDb,
  PROJECT_STORE,
  requestResult,
  transactionDone,
} from './app-db';

/**
 * Where the project is kept between visits: IndexedDB, which holds large
 * imported files (SVG, images) that would overflow localStorage's few
 * megabytes, and stores the model as is instead of as one big JSON string.
 * When IndexedDB can't be used it falls back to localStorage; each copy
 * carries the time it was saved, and the newer one is loaded.
 */

const FALLBACK_KEY = 'model';
const FALLBACK_SAVED_AT_KEY = 'modelSavedAt';
const MODEL_KEY = 'model';

/**
 * The project as stored in IndexedDB, with the saved project (`projects/`)
 * it was opened from or saved as, if any.
 */
type Saved = {
  model: unknown;
  savedAt: number;
  projectId?: string;
  /** The saved project is one kept in Firebase; its name, to show meanwhile. */
  projectCloud?: true;
  projectName?: string;
};

let preloaded: Saved | null = null;
/** IndexedDB didn't answer (in time) or couldn't be read before starting. */
let unread = false;

/**
 * How the project was loaded: `unread`, IndexedDB couldn't be read in time
 * (what's there isn't known: saving over it could lose it, until
 * `readSavedLate()` says); `newer`, it was saved by a newer version of the
 * app (this tab mustn't save over it).
 */
export type LoadState = 'ok' | 'unread' | 'newer';
let loadState: LoadState = 'ok';

export function loadedState(): LoadState {
  return loadState;
}

/** Read the saved project before the app starts (it's needed right away). */
export async function preloadModel(): Promise<void> {
  try {
    const db = await openAppDb();
    if (!db) {
      // Not there at all, or not answering yet.
      unread = typeof indexedDB !== 'undefined';
      return;
    }
    const value = await requestResult(
      db.transaction(PROJECT_STORE).objectStore(PROJECT_STORE).get(MODEL_KEY),
    );
    preloaded = isSaved(value) ? value : null;
  } catch {
    preloaded = null;
    unread = true;
  }
}

/**
 * The saved project, in the current format, or an empty one. One that can't
 * be read (saved by a newer version of the app, in a tab not yet updated) is
 * reported and opened as it is: an empty project would be saved over it.
 */
export function loadModel(): ModelType {
  const fallback = readFallback();
  const newest =
    preloaded && (!fallback || preloaded.savedAt >= fallback.savedAt)
      ? preloaded
      : fallback;
  loadState = unread ? 'unread' : 'ok';
  loadedAt = newest?.savedAt ?? 0;
  if (!newest) return emptyModel();
  try {
    return migrateModel(newest.model);
  } catch (error) {
    if (error instanceof NewerProjectError) loadState = 'newer';
    reportError(
      'opening the project',
      error,
      loadState === 'newer'
        ? 'Reload the page to update the app. Until then, changes in this tab aren’t kept.'
        : undefined,
    );
    return newest.model as ModelType;
  }
}

/** When the copy that was loaded was saved (0: there was none). */
let loadedAt = 0;

/**
 * Once IndexedDB answers, after starting without it (`unread`): the project
 * saved there when it's newer than the one that was loaded (with the saved
 * project it belongs to), else null. Either way the store may save again.
 */
export async function readSavedLate(): Promise<{
  model: ModelType;
  project: Project | null;
} | null> {
  try {
    const db = await openAppDb(Infinity);
    if (!db) return null;
    const value = await requestResult(
      db.transaction(PROJECT_STORE).objectStore(PROJECT_STORE).get(MODEL_KEY),
    );
    if (!isSaved(value) || value.savedAt <= loadedAt) return null;
    preloaded = value;
    return {
      model: migrateModel(value.model),
      project: loadProjectRef(),
    };
  } catch (error) {
    reportError('reading the project saved before', error);
    return null;
  } finally {
    unread = false;
    if (loadState === 'unread') loadState = 'ok';
  }
}

/**
 * The saved project the loaded one belongs to (its id, where it's kept and,
 * for one in Firebase, its name; when it was saved isn't known), or null
 * (also when the newer copy is the localStorage one, which doesn't keep it).
 */
export function loadProjectRef(): Project | null {
  const fallback = readFallback();
  if (
    !preloaded?.projectId ||
    (fallback && preloaded.savedAt < fallback.savedAt)
  ) {
    return null;
  }
  return {
    id: preloaded.projectId,
    name: preloaded.projectName ?? '',
    savedAt: 0,
    ...(preloaded.projectCloud ? { cloud: true as const } : {}),
  };
}

/** Saves the project; starts at once if the database is already open. */
export async function saveModel(model: ModelType, project: Project | null) {
  const saved: Saved = {
    model: storedModel(model),
    savedAt: Date.now(),
    ...(project ? { projectId: project.id } : {}),
    ...(project?.cloud
      ? { projectCloud: true as const, projectName: project.name }
      : {}),
  };
  const db = openedAppDb() ?? (await openAppDb());
  if (db) {
    try {
      const tx = db.transaction(PROJECT_STORE, 'readwrite');
      tx.objectStore(PROJECT_STORE).put(saved, MODEL_KEY);
      tx.commit?.();
      await transactionDone(tx);
      // Saved where it fits: free the old copy's space.
      localStorage.removeItem(FALLBACK_KEY);
      localStorage.removeItem(FALLBACK_SAVED_AT_KEY);
      saveFailed = false;
      return;
    } catch (error) {
      console.warn('[model] could not save to IndexedDB', error);
    }
  }
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(saved.model));
    localStorage.setItem(FALLBACK_SAVED_AT_KEY, String(saved.savedAt));
  } catch (error) {
    // Told once until saving works again: every edit would say it again.
    if (!saveFailed) {
      saveFailed = true;
      reportError(
        'saving the project in this browser',
        error,
        'The browser’s storage is full or not allowed: download the G-code (the project is in it) to keep your work.',
      );
    }
    return;
  }
  saveFailed = false;
}

let saveFailed = false;

function readFallback(): Saved | null {
  try {
    const text = localStorage.getItem(FALLBACK_KEY);
    if (!text) return null;
    return {
      model: JSON.parse(text),
      savedAt: Number(localStorage.getItem(FALLBACK_SAVED_AT_KEY)) || 0,
    };
  } catch {
    return null;
  }
}

function isSaved(value: unknown): value is Saved {
  return (
    typeof value === 'object' &&
    value !== null &&
    'model' in value &&
    typeof (value as Saved).savedAt === 'number'
  );
}
