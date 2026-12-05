/**
 * 相互参照表の項目が多い文書でも、新しい番号を求められる（#8・allocate-large-xref）
 *
 * 0.10.0 は最大の番号を `Math.max(...xref.keys())` で求めていた。引数は呼び出しのスタックに
 * 積まれるので、十数万の項目で RangeError になった（S1000D Issue 4.2 の 290,178 項目で実測）。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { appendUpdateTo, PdfDocumentEditor, parsePdf } from '../src/index.js';

const COUNT = 300_000;
let bytes: Uint8Array;
let highest: number;

beforeAll(async () => {
  const editor = PdfDocumentEditor.create();
  for (let i = 0; i < COUNT; i += 1) await editor.allocate({ kind: 'integer', value: i });
  bytes = await editor.save();
  const doc = await parsePdf(bytes);
  highest = 0;
  for (const n of doc.xref.keys()) if (n > highest) highest = n;
  expect(doc.xref.size).toBeGreaterThan(COUNT);
}, 120_000);

describe('large cross-reference tables (#8)', () => {
  it('SPEC-NORMATIVEPDF-DOC-001: 項目が 30 万ある文書でも番号を返す', async () => {
    const editor = await PdfDocumentEditor.open(bytes);
    const ref = await editor.allocate({ kind: 'null' });
    expect(ref.objectNumber).toBeGreaterThan(highest);
  });

  it('SPEC-NORMATIVEPDF-SERIALIZE-001: 項目が 30 万ある文書にも、相互参照ストリームの形で増分更新を書ける', async () => {
    const doc = await parsePdf(bytes);
    const { bytes: updated } = appendUpdateTo(
      doc,
      [{ objectNumber: 5, generationNumber: 0, object: { kind: 'integer', value: -1 } }],
      undefined,
      { xref: 'stream' },
    );
    const reread = await parsePdf(updated);
    // 増分の節は相互参照ストリームで、その番号は元の表のどの番号より大きい
    let newest = 0;
    for (const n of reread.xref.keys()) if (n > newest) newest = n;
    expect(newest).toBeGreaterThan(highest);
    const five = await reread.resolve({ kind: 'ref', objectNumber: 5, generationNumber: 0 });
    expect(five).toEqual({ kind: 'integer', value: -1 });
  });
});
