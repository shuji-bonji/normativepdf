/**
 * appendUpdateSection — only the bytes an incremental update appends
 * (change append-update-section; SPEC-NORMATIVEPDF-SERIALIZE-004・005,
 * DOC-002, FILE-011) and the reads before an update (change
 * scan-without-stream-data; DOC-003・004).
 *
 * ISO 32000-2 §7.5.6: "changes shall be appended to the end of the file,
 * leaving its original contents intact". The tests compare against
 * `appendUpdateTo`, whose output is the original followed by the update.
 */

import { describe, expect, it } from 'vitest';
import type { CosDict, CosObject } from '../src/cos/types.js';
import {
  appendUpdateSection,
  appendUpdateTo,
  type ByteSource,
  type DeletedObject,
  PageTreeError,
  type PdfDocument,
  PdfDocumentEditor,
  parsePdf,
  type WritableObject,
  writeFile,
} from '../src/index.js';
import { buildPdf, obj } from './helpers/build-pdf.js';
import { rc4_128 } from './helpers/encrypted-fixtures.js';

const enc = (s: string) => new TextEncoder().encode(s);
const MIB = 1024 * 1024;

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
}

const dict = (entries: [string, CosObject][]): CosDict => ({
  kind: 'dict',
  entries: new Map(entries),
});
const ref = (n: number): CosObject => ({ kind: 'ref', objectNumber: n, generationNumber: 0 });
const nm = (v: string): CosObject => ({ kind: 'name', value: v });
const str = (s: string): CosObject => ({ kind: 'string', bytes: enc(s), form: 'literal' });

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
        [
          'MediaBox',
          {
            kind: 'array',
            items: [0, 0, 100, 100].map((value) => ({ kind: 'integer', value }) as CosObject),
          },
        ],
        ['Resources', dict([])],
        ['Contents', ref(4)],
      ]),
    },
    {
      objectNumber: 4,
      generationNumber: 0,
      object: {
        kind: 'stream',
        dict: dict([]),
        raw: padding > 0 ? new Uint8Array(padding).fill(0x20) : enc('BT ET'),
      },
    },
    { objectNumber: 5, generationNumber: 0, object: str('Brillig') },
    { objectNumber: 6, generationNumber: 0, object: str('Slithy') },
  ];
}
const TRAILER = dict([['Root', ref(1)]]);

const WRITE: WritableObject[] = [{ objectNumber: 5, generationNumber: 0, object: str('Updated') }];
const DELETE: DeletedObject[] = [{ objectNumber: 6, generationNumber: 1 }];

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function fixtures(): Array<[string, Uint8Array]> {
  const table = writeFile(objects(), TRAILER, { version: '1.7' });
  let end = table.length;
  while (table[end - 1] === 0x0a || table[end - 1] === 0x0d) end -= 1;
  return [
    ['cross-reference table', table],
    ['cross-reference stream', writeFile(objects(), TRAILER, { version: '1.7', xref: 'stream' })],
    ['no EOL after %%EOF', table.slice(0, end)],
    [
      'data before the header',
      buildPdf(
        [
          obj(1, '<< /Type /Catalog /Pages 2 0 R >>'),
          obj(2, '<< /Type /Pages /Kids [] /Count 0 >>'),
          obj(3, '(x)'),
          obj(4, '(y)'),
          obj(5, '(Brillig)'),
          obj(6, '(Slithy)'),
        ],
        { junkBefore: 'JUNK\n' },
      ).bytes,
    ],
  ];
}

async function decoded(doc: PdfDocument, n: number): Promise<string | null> {
  const o = await doc.getObject(n, 0);
  return o.kind === 'string' ? new TextDecoder().decode(o.bytes) : null;
}

async function errorOf(f: () => unknown): Promise<unknown> {
  try {
    await f();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('SPEC-NORMATIVEPDF-SERIALIZE-004 appendUpdateSection returns only the appended part', () => {
  for (const [name, bytes] of fixtures()) {
    for (const xref of [undefined, 'stream'] as const) {
      it(`SPEC-NORMATIVEPDF-SERIALIZE-004 元のバイト列につなげると appendUpdateTo と同じ（${name}, xref ${xref ?? 'default'}）`, async () => {
        const options = xref === undefined ? {} : { xref };
        const whole = appendUpdateTo(await parsePdf(bytes), WRITE, DELETE, options);
        const section = appendUpdateSection(await parsePdf(bytes), WRITE, DELETE, options);
        expect(section.originalLength).toBe(bytes.length);
        if (name === 'no EOL after %%EOF') {
          expect(bytes.at(-1)).toBe(0x46);
          expect(section.appended[0]).toBe(0x0a);
        }
        expect(section.xrefOffset).toBe(whole.xrefOffset);
        expect(Array.from(concat(bytes, section.appended))).toEqual(Array.from(whole.bytes));
      });
    }
  }

  it('SPEC-NORMATIVEPDF-SERIALIZE-004 拒否は appendUpdateTo と同じ', async () => {
    const encrypted = await parsePdf(rc4_128);
    const write: WritableObject[] = [
      { objectNumber: 100, generationNumber: 0, object: { kind: 'null' } },
    ];
    const a = await errorOf(() => appendUpdateTo(encrypted, write));
    const b = await errorOf(() => appendUpdateSection(encrypted, write));
    expect(b).toBeInstanceOf((a as object).constructor);
    expect(String(b)).toBe(String(a));
    expect(String(b)).toMatch(/appending to an encrypted document is not supported/);

    const plain = await parsePdf(writeFile(objects(), TRAILER, { version: '1.7' }));
    const c = await errorOf(() => appendUpdateTo(plain, []));
    const d = await errorOf(() => appendUpdateSection(plain, []));
    expect(d).toBeInstanceOf(RangeError);
    expect(String(d)).toBe(String(c));
  });
});

describe('SPEC-NORMATIVEPDF-SERIALIZE-005 appendUpdateSection does not read the whole file', () => {
  it('SPEC-NORMATIVEPDF-SERIALIZE-005 大きなファイルでも読むのは末尾だけ', async () => {
    const bytes = writeFile(objects(8 * MIB), TRAILER, { version: '1.7' });
    const source = new RecordingSource(bytes, 65_536);
    const doc = await parsePdf(source);
    const { appended } = appendUpdateSection(doc, WRITE);
    expect(source.bytesRead).toBeLessThan(MIB);
    const reopened = await parsePdf(concat(bytes, appended));
    expect(await decoded(reopened, 5)).toBe('Updated');
    expect(await decoded(reopened, 6)).toBe('Slithy');
  });
});

describe('SPEC-NORMATIVEPDF-DOC-002 PdfDocumentEditor opens a source and writes only the appended part', () => {
  it('SPEC-NORMATIVEPDF-DOC-002 読み口で開いて追記する部分を書く', async () => {
    const bytes = writeFile(objects(), TRAILER, { version: '1.7' });
    const fromSource = await PdfDocumentEditor.open(new RecordingSource(bytes, 7));
    fromSource.set(5, str('Updated'));
    const { appended } = await fromSource.appendUpdateSection();

    const fromBytes = await PdfDocumentEditor.open(bytes);
    fromBytes.set(5, str('Updated'));
    const whole = await fromBytes.appendUpdate();
    expect(Array.from(concat(bytes, appended))).toEqual(Array.from(whole.bytes));
  });

  it('SPEC-NORMATIVEPDF-DOC-002 create で作った文書は断る', async () => {
    const a = await errorOf(() => PdfDocumentEditor.create().appendUpdate());
    const b = await errorOf(() => PdfDocumentEditor.create().appendUpdateSection());
    expect(b).toBeInstanceOf(RangeError);
    expect(String(b)).toBe(String(a));
  });
});

describe('SPEC-NORMATIVEPDF-FILE-011 the appended-only path leaves the file intact and unread', () => {
  it('SPEC-NORMATIVEPDF-FILE-011 追記分だけで書く経路は元のファイルを変えず、全体を読まない', async () => {
    const bytes = writeFile(objects(8 * MIB), TRAILER, { version: '1.7' });
    const before = bytes.slice();
    const source = new RecordingSource(bytes, 65_536);
    const doc = await parsePdf(source);
    const { appended, originalLength } = appendUpdateSection(doc, WRITE);
    expect(originalLength).toBe(bytes.length);
    expect(appended.length).toBeLessThan(4096);
    expect(bytes.every((b, i) => b === before[i])).toBe(true);
    expect(source.bytesRead).toBeLessThan(MIB);
  });
});

describe('SPEC-NORMATIVEPDF-DOC-003 the reference scan of allocate does not read stream data', () => {
  it('SPEC-NORMATIVEPDF-DOC-003 大きなストリームを持つ文書でも中身を読まずに番号を返す', async () => {
    const bytes = writeFile(objects(8 * MIB), TRAILER, { version: '1.7' });
    const source = new RecordingSource(bytes, 65_536);
    const fromSource = await PdfDocumentEditor.open(source);
    const allocated = await fromSource.allocate(str('New'));
    expect(source.bytesRead).toBeLessThan(MIB);

    const fromBytes = await PdfDocumentEditor.open(bytes);
    expect(await fromBytes.allocate(str('New'))).toEqual(allocated);
  });
});

describe('SPEC-NORMATIVEPDF-DOC-004 the page-tree check does not read the data of a /Contents stream', () => {
  it('SPEC-NORMATIVEPDF-DOC-004 大きな内容ストリームのページを持つ文書を中身を読まずに保存する', async () => {
    const bytes = writeFile(objects(8 * MIB), TRAILER, { version: '1.7' });
    const source = new RecordingSource(bytes, 65_536);
    const fromSource = await PdfDocumentEditor.open(source);
    fromSource.set(5, str('Updated'));
    const { appended } = await fromSource.appendUpdateSection();
    expect(source.bytesRead).toBeLessThan(MIB);

    const fromBytes = await PdfDocumentEditor.open(bytes);
    fromBytes.set(5, str('Updated'));
    const expected = await fromBytes.appendUpdateSection();
    expect(Array.from(appended)).toEqual(Array.from(expected.appended));
  });

  it('SPEC-NORMATIVEPDF-DOC-004 空の /Contents の配列は今までどおり違反になる', async () => {
    const { bytes } = buildPdf([
      obj(1, '<< /Type /Catalog /Pages 2 0 R >>'),
      obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
      obj(
        3,
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> /Contents 4 0 R >>',
      ),
      obj(4, '[]'),
      obj(5, '(Brillig)'),
    ]);
    for (const input of [bytes, new RecordingSource(bytes, 7)]) {
      const editor = await PdfDocumentEditor.open(input);
      editor.set(5, str('Updated'));
      const error = await errorOf(() => editor.appendUpdateSection());
      expect(error).toBeInstanceOf(PageTreeError);
      expect(String((error as PageTreeError).message)).toContain('R-7.7.3.3-26');
    }
  });

  it('SPEC-NORMATIVEPDF-DOC-004 重ねた /Contents は重ねた方を見る', async () => {
    const bytes = writeFile(objects(8 * MIB), TRAILER, { version: '1.7' });
    const editor = await PdfDocumentEditor.open(new RecordingSource(bytes, 65_536));
    editor.set(4, { kind: 'array', items: [] });
    const error = await errorOf(() => editor.appendUpdateSection());
    expect(error).toBeInstanceOf(PageTreeError);
  });
});
