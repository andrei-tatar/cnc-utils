/**
 * Worker results kept in IndexedDB across reloads, keyed by a hash of the
 * job (its name and arguments) and of the worker build: reopening the app
 * shows the last project without routing it all again, and code changes
 * never hand back results computed by an older version.
 */

const DB_NAME = 'cnc-utils-results';
const STORE = 'results';
const META = 'meta';
/** Results under this many ms are cheaper to recompute than to store. */
export const MIN_CACHED_MS = 40;
/** Roughly how much to keep (sizes are estimates of the packed results). */
const MAX_BYTES = 150 * 1024 * 1024;
const MAX_ENTRIES = 2000;
/** Check the totals every this many stores. */
const PRUNE_EVERY = 25;

type Meta = { key: string; used: number; bytes: number };

let db: Promise<IDBDatabase | null> | null = null;
let storesSincePrune = 0;

/** The cache's database, or null where IndexedDB can't be used. */
export function openCache(): Promise<IDBDatabase | null> {
  if (!db) {
    db = new Promise<IDBDatabase | null>((resolve) => {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      // Some browsers never answer an open: carry on without caching.
      const timer = setTimeout(() => resolve(null), 3000);
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        database.createObjectStore(STORE);
        database
          .createObjectStore(META, { keyPath: 'key' })
          .createIndex('used', 'used');
      };
      request.onsuccess = () => {
        clearTimeout(timer);
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          db = null;
        };
        // Once per worker: what earlier visits left over the limits (a
        // store that failed for the quota never got to prune).
        prune(database).catch(() => {});
        resolve(database);
      };
      // Private windows and blocked storage: just don't cache.
      request.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
    });
  }
  return db;
}

/** The stored result for `key`, or undefined. */
export async function cachedResult(
  database: IDBDatabase,
  key: string,
): Promise<unknown> {
  try {
    const value = await asPromise(
      database.transaction(STORE).objectStore(STORE).get(key),
    );
    if (value !== undefined) {
      // Mark it as recently used (without waiting).
      const meta = database.transaction(META, 'readwrite').objectStore(META);
      const request = meta.get(key);
      request.onsuccess = () => {
        if (request.result) {
          meta.put({ ...request.result, used: Date.now() } satisfies Meta);
        }
      };
    }
    return value;
  } catch {
    return undefined;
  }
}

/**
 * Keep `value` under `key`. It is copied right away, so its buffers can be
 * transferred elsewhere as soon as this returns.
 */
export function storeResult(
  database: IDBDatabase,
  key: string,
  value: unknown,
) {
  try {
    const tx = database.transaction([STORE, META], 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.objectStore(META).put({
      key,
      used: Date.now(),
      bytes: estimateBytes(value),
    } satisfies Meta);
    done(tx)
      .then(() => {
        if (++storesSincePrune >= PRUNE_EVERY) {
          storesSincePrune = 0;
          return prune(database);
        }
        return undefined;
      })
      // Full (the quota): make room for the next one.
      .catch(() => prune(database).catch(() => {}));
  } catch {
    // A closed database: the result simply isn't kept.
  }
}

/** Drop the least recently used results beyond the size and count limits. */
export async function prune(database: IDBDatabase) {
  const all = (await asPromise(
    database.transaction(META).objectStore(META).index('used').getAll(),
  )) as Meta[];
  let bytes = all.reduce((sum, m) => sum + m.bytes, 0);
  let count = all.length;
  const stale: string[] = [];
  for (const meta of all) {
    if (bytes <= MAX_BYTES && count <= MAX_ENTRIES) break;
    stale.push(meta.key);
    bytes -= meta.bytes;
    count--;
  }
  if (!stale.length) return;
  const tx = database.transaction([STORE, META], 'readwrite');
  for (const key of stale) {
    tx.objectStore(STORE).delete(key);
    tx.objectStore(META).delete(key);
  }
  await done(tx);
}

function estimateBytes(value: unknown): number {
  if (ArrayBuffer.isView(value)) return value.byteLength;
  if (typeof value === 'string') return value.length * 2;
  if (Array.isArray(value)) {
    return value.reduce((sum: number, v) => sum + estimateBytes(v), 16);
  }
  if (typeof value === 'object' && value !== null) {
    let sum = 16;
    for (const v of Object.values(value)) sum += estimateBytes(v) + 8;
    return sum;
  }
  return 8;
}

function asPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * A SHA-256 hash of `value` (as `pack` leaves it), hex, or null where the
 * browser has no `crypto.subtle` (then nothing is cached). Objects hash by
 * sorted keys, so the same settings hash the same whatever order they were
 * set in; typed arrays hash by their bytes.
 */
export async function hashValue(
  value: unknown,
  seed: string,
): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const w = new Words();
  w.string(seed);
  w.value(value);
  const digest = await crypto.subtle.digest('SHA-256', w.bytes());
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** `value` written out as 32-bit words, each kind tagged, for hashing. */
class Words {
  private buffer = new Uint32Array(new ArrayBuffer(4096));
  private length = 0;
  private scratch = new DataView(new ArrayBuffer(8));

  bytes(): Uint8Array<ArrayBuffer> {
    return new Uint8Array(this.buffer.buffer, 0, this.length * 4);
  }

  private room(count: number) {
    if (this.length + count <= this.buffer.length) return;
    let size = this.buffer.length * 2;
    while (size < this.length + count) size *= 2;
    const grown = new Uint32Array(new ArrayBuffer(size * 4));
    grown.set(this.buffer.subarray(0, this.length));
    this.buffer = grown;
  }

  word(w: number) {
    this.room(1);
    this.buffer[this.length++] = w >>> 0;
  }

  tag(t: number) {
    this.word(0xfeed0000 | t);
  }

  number(n: number) {
    this.scratch.setFloat64(0, n);
    this.word(this.scratch.getUint32(0));
    this.word(this.scratch.getUint32(4));
  }

  string(s: string) {
    this.tag(1);
    this.word(s.length);
    this.room((s.length + 1) >> 1);
    for (let i = 0; i < s.length; i += 2) {
      this.buffer[this.length++] =
        (s.charCodeAt(i) | (s.charCodeAt(i + 1) << 16)) >>> 0;
    }
  }

  value(v: unknown) {
    if (v === null) return this.tag(2);
    switch (typeof v) {
      case 'undefined':
        return this.tag(3);
      case 'boolean':
        return this.tag(v ? 4 : 5);
      case 'number':
        this.tag(6);
        return this.number(v);
      case 'string':
        return this.string(v);
    }
    if (ArrayBuffer.isView(v)) {
      this.tag(7);
      this.string(v.constructor.name);
      const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      this.word(bytes.length);
      const words = (bytes.length + 3) >> 2;
      this.room(words);
      // As bytes into the words (the last one padded with zeros).
      new Uint8Array(this.buffer.buffer, this.length * 4, words * 4).set(bytes);
      this.length += words;
      return;
    }
    if (Array.isArray(v)) {
      this.tag(8);
      this.word(v.length);
      v.forEach((item) => this.value(item));
      return;
    }
    if (typeof v === 'object') {
      this.tag(9);
      const record = v as Record<string, unknown>;
      const keys = Object.keys(record)
        .filter((k) => record[k] !== undefined)
        .sort();
      this.word(keys.length);
      for (const key of keys) {
        this.string(key);
        this.value(record[key]);
      }
      return;
    }
    // Functions and symbols don't cross to the worker.
    this.tag(10);
  }
}
