/**
 * Reading through a ByteSource instead of the whole file (change byte-source;
 * pdf-reader-mcp#59 stage 4).
 *
 * The answer must not depend on how the bytes arrive: every fixture is opened
 * from the Uint8Array and from sources with block sizes 1, 7 and 65,536, and
 * the snapshots are compared. Block size 1 and 7 put every token and every
 * keyword across a block boundary somewhere.
 */

import { describe, expect, it } from 'vitest';
import type { CosDict, CosObject } from '../src/cos/types.js';
import {
  appendUpdateTo,
  ByteCursor,
  type ByteSource,
  collectObjects,
  type PdfDocument,
  parseIndirectObject,
  parsePdf,
  readXrefChain,
  readXrefSectionAt,
  TokenReader,
  type WritableObject,
  writeFile,
} from '../src/index.js';
import { buildPdf, obj } from './helpers/build-pdf.js';
import { buildHybrid } from './helpers/xref-fixtures.js';

const enc = (s: string) => new TextEncoder().encode(s);
const MIB = 1024 * 1024;
const BLOCK_SIZES = [1, 7, 65_536] as const;

/** A source that serves `bytes` and records every range it was asked for. */
class RecordingSource implements ByteSource {
  readonly #bytes: Uint8Array;
  readonly blockSize: number | undefined;
  readonly reads: Array<readonly [number, number]> = [];

  constructor(bytes: Uint8Array, blockSize?: number) {
    this.#bytes = bytes;
    this.blockSize = blockSize;
  }

  get length(): number {
    return this.#bytes.length;
  }

  read(start: number, end: number): Uint8Array {
    const s = Math.max(0, Math.min(start, this.#bytes.length));
    const e = Math.max(s, Math.min(end, this.#bytes.length));
    this.reads.push([s, e]);
    // Deliberately shares the backing store: the cursor must copy what it keeps.
    return this.#bytes.subarray(s, e);
  }

  /** Distinct bytes read (overlapping ranges counted once). */
  get bytesRead(): number {
    const sorted = [...this.reads].sort((a, b) => a[0] - b[0]);
    let total = 0;
    let end = -1;
    for (const [s, e] of sorted) {
      if (e <= end) continue;
      total += e - Math.max(s, end);
      end = e;
    }
    return total;
  }

  touched(start: number, end: number): boolean {
    return this.reads.some(([s, e]) => s < end && e > start);
  }
}

function plain(o: unknown): unknown {
  if (o instanceof Uint8Array) return Array.from(o);
  if (o instanceof Map) return [...o.entries()].map(([k, v]) => [k, plain(v)]);
  if (Array.isArray(o)) return o.map(plain);
  if (o !== null && typeof o === 'object') {
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, plain(v)]));
  }
  return o;
}

async function snapshot(doc: PdfDocument): Promise<unknown> {
  return plain({
    version: doc.version,
    headerVersion: doc.headerVersion,
    origin: doc.origin,
    xref: doc.xref,
    trailer: doc.trailer,
    chainStop: doc.chainStop,
    objects: await collectObjects(doc),
  });
}

async function rejection(input: Uint8Array | ByteSource): Promise<string> {
  try {
    await parsePdf(input);
  } catch (error) {
    return String(error);
  }
  return 'no error';
}

const dict = (entries: [string, CosObject][]): CosDict => ({
  kind: 'dict',
  entries: new Map(entries),
});
const ref = (n: number): CosObject => ({ kind: 'ref', objectNumber: n, generationNumber: 0 });
const nm = (v: string): CosObject => ({ kind: 'name', value: v });

function objects(padding = 0): WritableObject[] {
  return [
    {
      objectNumber: 1,
      generationNumber: 0,
      object: dict([
        ['Type', nm('Catalog')],
        ['Pages', ref(2)],
      ]),
    },
    {
      objectNumber: 2,
      generationNumber: 0,
      object: dict([
        ['Type', nm('Pages')],
        ['Kids', { kind: 'array', items: [ref(3)] }],
        ['Count', { kind: 'integer', value: 1 }],
      ]),
    },
    {
      objectNumber: 3,
      generationNumber: 0,
      object: dict([
        ['Type', nm('Page')],
        ['Parent', ref(2)],
        ['Contents', ref(4)],
      ]),
    },
    {
      objectNumber: 4,
      generationNumber: 0,
      object: {
        kind: 'stream',
        dict: dict([]),
        raw: padding > 0 ? new Uint8Array(padding).fill(0x20) : enc('BT /F1 12 Tf (Hello) Tj ET'),
      },
    },
    {
      objectNumber: 5,
      generationNumber: 0,
      object: { kind: 'string', bytes: enc('Brillig'), form: 'literal' },
    },
  ];
}
const TRAILER = dict([['Root', ref(1)]]);

/** `/Prev` pointing at `prev` from an update section (truncated-history.test.ts). */
function withPrev(prev: number): Uint8Array {
  const base = buildPdf([
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>'),
    obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    obj(3, '<< /Type /Page /Parent 2 0 R >>'),
  ]);
  const updated = '3 0 obj << /Type /Page /Parent 2 0 R /Rotate 90 >> endobj\n';
  const objOffset = base.text.length;
  const xrefOffset = objOffset + updated.length;
  return enc(
    `${base.text}${updated}xref\n3 1\n${String(objOffset).padStart(10, '0')} 00000 n \n` +
      `trailer\n<< /Size 4 /Root 1 0 R /Prev ${prev} >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );
}

async function fixtures(): Promise<Array<[string, Uint8Array]>> {
  const table = writeFile(objects(), TRAILER, { version: '1.7' });
  const updated = appendUpdateTo(await parsePdf(table), [
    {
      objectNumber: 5,
      generationNumber: 0,
      object: { kind: 'string', bytes: enc('Updated'), form: 'literal' },
    },
  ]).bytes;
  return [
    ['cross-reference table', table],
    [
      'cross-reference stream and object stream',
      writeFile(objects(), TRAILER, { version: '1.7', xref: 'stream', objectStreams: true }),
    ],
    ['hybrid-reference file', buildHybrid().bytes],
    ['incremental update chained by /Prev', updated],
    ['/Prev 0', withPrev(0)],
    [
      'data before the header',
      buildPdf([obj(1, '<< /Type /Catalog >>')], { junkBefore: 'JUNK\n' }).bytes,
    ],
  ];
}

describe('SPEC-NORMATIVEPDF-SYNTAX-004 ByteCursor reads the same from a Uint8Array and from a source', () => {
  const DEF =
    '12 0 obj\n(Brillig)\nendobj\n7 0 obj << /Length 26 >> stream\nBT /F1 12 Tf (Hello) Tj ET\nendstream endobj';

  function readAll(input: Uint8Array | ByteSource): unknown {
    const reader = new TokenReader(new ByteCursor(input));
    return plain([parseIndirectObject(reader), parseIndirectObject(reader)]);
  }

  it('SPEC-NORMATIVEPDF-SYNTAX-004 reads the same tokens from a source as from a Uint8Array', () => {
    const bytes = enc(DEF);
    const expected = readAll(bytes);
    for (const blockSize of BLOCK_SIZES) {
      expect(readAll(new RecordingSource(bytes, blockSize)), `blockSize ${blockSize}`).toEqual(
        expected,
      );
    }
  });

  it('SPEC-NORMATIVEPDF-SYNTAX-004 reads a stream body that straddles block boundaries', () => {
    const bytes = enc(DEF);
    const parse = (input: Uint8Array | ByteSource) => {
      const reader = new TokenReader(new ByteCursor(input));
      parseIndirectObject(reader);
      const stream = parseIndirectObject(reader).object;
      if (stream.kind !== 'stream') throw new Error('not a stream');
      return Array.from(stream.raw);
    };
    expect(parse(new RecordingSource(bytes, 7))).toEqual(parse(bytes));
  });

  it('SPEC-NORMATIVEPDF-SYNTAX-004 reads only the blocks around the position', () => {
    const padding = new Uint8Array(MIB).fill(0x20);
    const bytes = new Uint8Array([...padding, ...enc(DEF)]);
    const source = new RecordingSource(bytes, 65_536);
    const r = parseIndirectObject(new TokenReader(new ByteCursor(source, MIB)));
    expect(r.objectNumber).toBe(12);
    expect(source.touched(0, 65_536)).toBe(false);
    expect(source.bytesRead).toBeLessThan(2 * 65_536 + 1);
  });

  it('SPEC-NORMATIVEPDF-SYNTAX-004 slice does not share the source storage', () => {
    const bytes = enc(DEF);
    const source = new RecordingSource(bytes, 65_536);
    const read = () => {
      const reader = new TokenReader(new ByteCursor(source));
      parseIndirectObject(reader);
      const stream = parseIndirectObject(reader).object;
      if (stream.kind !== 'stream') throw new Error('not a stream');
      return stream.raw;
    };
    const first = read();
    first.fill(0);
    expect(new TextDecoder().decode(read())).toBe('BT /F1 12 Tf (Hello) Tj ET');
  });
});

describe('SPEC-NORMATIVEPDF-FILE-010 parsePdf reads a source and answers as it does for a Uint8Array', () => {
  it('SPEC-NORMATIVEPDF-FILE-010 a document opened from a source equals one opened from a Uint8Array', async () => {
    for (const [name, bytes] of await fixtures()) {
      const expected = await snapshot(await parsePdf(bytes));
      for (const blockSize of BLOCK_SIZES) {
        const doc = await parsePdf(new RecordingSource(bytes, blockSize));
        expect(await snapshot(doc), `${name}, blockSize ${blockSize}`).toEqual(expected);
      }
      // the chain readers too
      const chain = plain(await readXrefChain(bytes));
      expect(plain(await readXrefChain(new RecordingSource(bytes, 7))), name).toEqual(chain);
    }
    const hybrid = buildHybrid();
    expect(
      plain(await readXrefSectionAt(new RecordingSource(hybrid.bytes, 7), hybrid.mainOff)),
    ).toEqual(plain(await readXrefSectionAt(hybrid.bytes, hybrid.mainOff)));
  });

  it('SPEC-NORMATIVEPDF-FILE-010 a file against the clauses fails with the same error', async () => {
    const catalog = [obj(1, '<< /Type /Catalog >>')];
    const broken: Array<[string, Uint8Array]> = [
      ['no startxref', buildPdf(catalog, { tailSource: () => '%%EOF\n' }).bytes],
      ['no %%EOF', buildPdf(catalog, { tailSource: (sx) => `startxref\n${sx}\n` }).bytes],
      ['header 3.0', buildPdf(catalog, { header: '%PDF-3.0\n' }).bytes],
    ];
    for (const [name, bytes] of broken) {
      const expected = await rejection(bytes);
      expect(expected, name).not.toBe('no error');
      for (const blockSize of BLOCK_SIZES) {
        expect(
          await rejection(new RecordingSource(bytes, blockSize)),
          `${name}, ${blockSize}`,
        ).toBe(expected);
      }
    }
  });

  it('SPEC-NORMATIVEPDF-FILE-010 finds startxref and %PDF- across block boundaries', async () => {
    // 'JUNK\n' puts %PDF- at bytes 5–9, across the 7-byte boundary; the
    // 9-byte keyword startxref always crosses one.
    const bytes = buildPdf([obj(1, '<< /Type /Catalog >>')], { junkBefore: 'JUNK\n' }).bytes;
    const expected = await parsePdf(bytes);
    const doc = await parsePdf(new RecordingSource(bytes, 7));
    expect(doc.origin).toBe(5);
    expect(doc.origin).toBe(expected.origin);
    expect(doc.version).toBe(expected.version);
  });

  it('SPEC-NORMATIVEPDF-FILE-010 reads only what it needs from a large file', async () => {
    const bytes = writeFile(objects(8 * MIB), TRAILER, { version: '1.7' });
    const source = new RecordingSource(bytes, 65_536);
    const doc = await parsePdf(source);
    expect((await doc.getCatalog()).kind).toBe('dict');
    expect(source.bytesRead).toBeLessThan(MIB);
  });
});

describe('SPEC-NORMATIVEPDF-FILE-011 bytes of a document opened from a source reads the whole file on first use', () => {
  it('SPEC-NORMATIVEPDF-FILE-011 bytes equals the whole file', async () => {
    const bytes = writeFile(objects(), TRAILER, { version: '1.7' });
    const doc = await parsePdf(new RecordingSource(bytes, 7));
    expect(Array.from(doc.bytes)).toEqual(Array.from(bytes));
  });

  it('SPEC-NORMATIVEPDF-FILE-011 does not read the whole file until bytes is used', async () => {
    const bytes = writeFile(objects(8 * MIB), TRAILER, { version: '1.7' });
    const source = new RecordingSource(bytes, 65_536);
    const doc = await parsePdf(source);
    await doc.getObject(5, 0);
    expect(source.bytesRead).toBeLessThan(MIB);
    expect(doc.bytes.length).toBe(bytes.length);
    expect(source.bytesRead).toBe(bytes.length);
  });

  it('SPEC-NORMATIVEPDF-FILE-011 a document opened from a source can be appended to', async () => {
    const bytes = writeFile(objects(), TRAILER, { version: '1.7' });
    const doc = await parsePdf(new RecordingSource(bytes, 7));
    const { bytes: updated } = appendUpdateTo(doc, [
      {
        objectNumber: 6,
        generationNumber: 0,
        object: { kind: 'string', bytes: enc('Appended'), form: 'literal' },
      },
    ]);
    const reopened = await parsePdf(updated);
    const appended = await reopened.getObject(6, 0);
    const original = await reopened.getObject(5, 0);
    expect(appended.kind === 'string' && new TextDecoder().decode(appended.bytes)).toBe('Appended');
    expect(original.kind === 'string' && new TextDecoder().decode(original.bytes)).toBe('Brillig');
  });
});
