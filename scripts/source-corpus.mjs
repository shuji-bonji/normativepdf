/**
 * Reading through a ByteSource must give the same answer as reading the whole
 * file (change byte-source; SPEC-NORMATIVEPDF-FILE-010).
 *
 * Every specimen is opened twice — from the Uint8Array and from a source that
 * serves the same bytes block by block — and compared: version, origin, the
 * merged cross-reference table, the trailer, chainStop, and every object the
 * table lists (or the error fetching it). A specimen that refuses to open is
 * compared by its error message.
 *
 * Usage (requires `npm run build`):
 *   node scripts/source-corpus.mjs [--block 7] [--dir corpus/pdf20examples] [--sabotage]
 *
 * --sabotage zeroes the last 4 KiB of what the source serves. Run it first:
 * an instrument that reports "0 differences" must be shown able to report
 * differences (GUARDS T-3).
 */

import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { parsePdf } from '../dist/index.js';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args[i + 1];
};
const root = join(import.meta.dirname, '..');
const dirs = args.includes('--dir')
  ? args.flatMap((a, i) => (args[i - 1] === '--dir' ? [join(root, a)] : []))
  : [join(root, 'corpus/pdf20examples'), join(root, 'corpus/_wout'), join(root, 'corpus/veraPDF-corpus')];
const blockSize = Number(flag('--block') ?? 65_536);
const sabotage = args.includes('--sabotage');

async function* walkPdfs(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walkPdfs(full);
    else if (entry.name.toLowerCase().endsWith('.pdf')) yield full;
  }
}

class Source {
  #bytes;
  constructor(bytes, size) {
    this.#bytes = bytes;
    this.blockSize = size;
    this.bytesRead = 0;
  }
  get length() {
    return this.#bytes.length;
  }
  read(start, end) {
    const s = Math.max(0, Math.min(start, this.#bytes.length));
    const e = Math.max(s, Math.min(end, this.#bytes.length));
    this.bytesRead += e - s;
    return this.#bytes.subarray(s, e);
  }
}

function plain(o) {
  if (o instanceof Uint8Array) return Buffer.from(o).toString('hex');
  if (o instanceof Map) return [...o.entries()].map(([k, v]) => [k, plain(v)]);
  if (Array.isArray(o)) return o.map(plain);
  if (o !== null && typeof o === 'object') {
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, plain(v)]));
  }
  return o;
}

async function snapshot(input) {
  let doc;
  try {
    doc = await parsePdf(input);
  } catch (error) {
    return JSON.stringify({ open: String(error) });
  }
  const objects = [];
  for (const [num, entry] of doc.xref) {
    if (entry.type !== 'in-use' && entry.type !== 'compressed') continue;
    try {
      const o = await doc.getObject(num, entry.type === 'in-use' ? entry.generation : 0);
      objects.push([num, plain(o)]);
    } catch (error) {
      objects.push([num, `throw ${String(error)}`]);
    }
  }
  return JSON.stringify(
    plain({
      version: doc.version,
      headerVersion: doc.headerVersion,
      origin: doc.origin,
      xref: doc.xref,
      trailer: doc.trailer,
      chainStop: doc.chainStop,
      encryption: doc.encryption,
      objects,
    }),
  );
}

let total = 0;
const different = [];
for (const dir of dirs) {
  for await (const file of walkPdfs(dir)) {
    total += 1;
    const bytes = new Uint8Array(await readFile(file));
    const expected = await snapshot(bytes);
    let served = bytes;
    if (sabotage) {
      served = bytes.slice();
      served.fill(0, Math.max(0, served.length - 4096));
    }
    const actual = await snapshot(new Source(served, blockSize));
    if (actual !== expected) different.push(relative(root, file));
    if (total % 500 === 0) console.error(`${total}…`);
  }
}

console.log(
  `blockSize ${blockSize}${sabotage ? ' (sabotage)' : ''}: ${total} specimens, ${different.length} different`,
);
for (const f of different.slice(0, 20)) console.log(`  DIFF ${f}`);
process.exit(sabotage ? (different.length > 0 ? 0 : 1) : different.length === 0 ? 0 : 1);
