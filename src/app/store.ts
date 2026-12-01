import { ModelType } from './model-editor/model';
import { storedModel } from './model-editor/migrations';

const MODEL_PREFIX = '; model=';
const MODEL_MORE = '; model+';

export async function getModelMetadata(model: ModelType) {
  const json = JSON.stringify(storedModel(model));
  const byteArray = new TextEncoder().encode(json);
  const cs = new CompressionStream('gzip');

  const writer = cs.writable.getWriter();
  writer.write(byteArray);
  writer.close();
  const arrayBuffer = await new Response(cs.readable).arrayBuffer();
  return toBase64(new Uint8Array(arrayBuffer));
}

/**
 * In chunks: spreading a large array into `String.fromCharCode` overflows
 * the stack (from roughly 100 KB, e.g. a project with a big imported SVG).
 */
function toBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** The project as stored: to read through `migrateModel()`. */
export async function loadModelFromMetadata(
  metadata: string,
): Promise<unknown> {
  const binaryString = atob(metadata);

  const length = binaryString.length;
  const bytes = new Uint8Array(length);

  for (let i = 0; i < length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }

  const cs = new DecompressionStream('gzip');
  const writer = cs.writable.getWriter();
  // Damaged data (a link cut short) fails reading below: no need to hear
  // it from the writer as well.
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});

  const decoded = new TextDecoder().decode(await readAtMost(cs.readable));
  return JSON.parse(decoded);
}

/**
 * The most a project may come to once decompressed (bytes): a big imported
 * picture or model is a few megabytes; a link or file that unpacks to far
 * more (a "gzip bomb") would fill the memory before it could be refused.
 */
export const MAX_PROJECT_BYTES = 64 * 1024 * 1024;

/** A project that unpacks to more than `MAX_PROJECT_BYTES`. */
export class ProjectTooBigError extends Error {
  constructor() {
    super(
      `the project is too big (over ${MAX_PROJECT_BYTES / 1024 / 1024} MB unpacked)`,
    );
  }
}

/** All of `stream`, refusing it once it's over `MAX_PROJECT_BYTES`. */
async function readAtMost(
  stream: ReadableStream<Uint8Array>,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > MAX_PROJECT_BYTES) {
      await reader.cancel().catch(() => {});
      throw new ProjectTooBigError();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}

/**
 * The project embedded in a .nc file's text, as stored (to read through
 * `migrateModel()`), or null when it has none.
 */
export async function loadModelFromGcode(
  content: string,
): Promise<unknown | null> {
  const lines = content.split('\n');
  const start = lines.findIndex((l) => l.startsWith(MODEL_PREFIX));
  if (start < 0) return null;
  // Written in short lines (`; model=` then `; model+`), or (before) one.
  let metadata = lines[start].substring(MODEL_PREFIX.length).trim();
  for (let k = start + 1; lines[k]?.startsWith(MODEL_MORE); k++) {
    metadata += lines[k].substring(MODEL_MORE.length).trim();
  }
  return loadModelFromMetadata(metadata);
}
