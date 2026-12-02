/**
 * What the specs need that Node (where Vitest runs them, with jsdom) lacks
 * of a browser: IndexedDB (in memory), the geometry kernel's .wasm and the
 * app's own files (templates), which the app fetches from its server — read
 * from disk. Run by Vitest itself (`vitest-base.config.mts`), not bundled.
 */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname, '..');

// jsdom's Blob can't be read as a stream (decompressing an image does):
// read whole, through its FileReader.
if (typeof Blob.prototype.stream !== 'function') {
  Blob.prototype.stream = function (this: Blob) {
    return readWhole(this);
  };
}

/** `blob` as a stream of one chunk. */
function readWhole(blob: Blob) {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const buffer = await new Promise<ArrayBuffer>((done, fail) => {
        const reader = new FileReader();
        reader.onload = () => done(reader.result as ArrayBuffer);
        reader.onerror = () => fail(reader.error);
        reader.readAsArrayBuffer(blob);
      });
      controller.enqueue(new Uint8Array(buffer));
      controller.close();
    },
  }) as ReturnType<Blob['stream']>;
}

(globalThis as { cncKernelWasm?: BufferSource }).cncKernelWasm = readFileSync(
  resolve(root, 'kernel/dist/cnc-kernel.wasm'),
);

/** Where the app's own files are, by the path it fetches them at. */
const SERVED: [prefix: string, dir: string][] = [
  ['templates/', 'templates'],
  ['', 'public'],
];

const fetchOnline = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  // A path on the app's own server: from disk.
  if (!/^[a-z]+:/i.test(url)) {
    const path = url.replace(/^\.?\//, '').split(/[?#]/)[0];
    const [prefix, dir] = SERVED.find(([p]) => path.startsWith(p))!;
    try {
      const body = readFileSync(resolve(root, dir, path.slice(prefix.length)));
      return new Response(body, { status: 200 });
    } catch {
      return new Response('', { status: 404 });
    }
  }
  return fetchOnline(input, init);
};
