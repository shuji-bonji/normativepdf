/**
 * SPEC-NORMATIVEPDF-SERIALIZE-003 の子プロセス側。ヒープの上限を付けた node から
 * vite-node で走らせる（tests/byte-writer-chunks.test.ts）。
 *
 * 64 KiB のリテラル文字列を 64 個（4 MiB）割り当てて保存し、開き直して確かめる。
 * リテラル文字列は 1 バイトずつ書かれるので、書き込みごとに配列を作ると
 * ヒープが出力の数百倍に増える（#10。0.10.1 は上限 512 MiB で落ちた）。
 */
import { PdfDocumentEditor, parsePdf } from '../../src/index.js';

const COUNT = 64;
const SIZE = 64 * 1024;

const value = new Uint8Array(SIZE).fill(0x41);
const editor = PdfDocumentEditor.create();
const refs = [];
for (let i = 0; i < COUNT; i += 1) {
  refs.push(await editor.allocate({ kind: 'string', bytes: value, form: 'literal' }));
}
const saved = await editor.save();

const doc = await parsePdf(saved);
for (const ref of refs) {
  const object = await doc.resolve(ref);
  if (
    object.kind !== 'string' ||
    object.bytes.length !== SIZE ||
    object.bytes.some((b) => b !== 0x41)
  ) {
    throw new Error(`object ${ref.objectNumber} did not read back as the string that was written`);
  }
}
process.stdout.write(`ok ${saved.length}\n`);
