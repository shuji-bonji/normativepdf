/**
 * Encrypted incremental updates (change encrypted-append-update;
 * SPEC-NORMATIVEPDF-ENCRYPT-001〜004, SERIALIZE-006・007, DOC-007).
 *
 * ISO 32000-2 §7.6.2 encrypts every string and stream of an encrypted
 * document, so an update section (§7.5.6) added to one has to carry
 * ciphertext too — under the key the file already uses. The tests write such
 * an update and read it back through this library's own decryptor; the
 * independent readers (qpdf, poppler, pdf-verify-mcp) run outside vitest and
 * are recorded in the change's record.md (GUARDS T-2).
 *
 * Initialization vectors come from a counter-based source, never a real RNG,
 * so every run writes the same bytes.
 */

import { describe, expect, it } from 'vitest';
import type { CosDict, CosObject } from '../src/cos/types.js';
import { dictGet, dictGetRaw } from '../src/cos/types.js';
import {
  appendUpdate,
  appendUpdateSection,
  appendUpdateTo,
  EncryptionError,
  encryptPdf,
  type PdfDocument,
  PdfDocumentEditor,
  parsePdf,
  type RandomBytes,
  type WritableObject,
  writeFile,
} from '../src/index.js';
import { collectObjects } from '../src/serialize/file-writer.js';
import { aes128, aes256_objstm, plainBase } from './helpers/encrypted-fixtures.js';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const latin1 = (u: Uint8Array): string => Buffer.from(u).toString('latin1');
const str = (s: string): CosObject => ({ kind: 'string', bytes: enc(s), form: 'literal' });
const nm = (value: string): CosObject => ({ kind: 'name', value });
const dict = (entries: [string, CosObject][]): CosDict => ({
  kind: 'dict',
  entries: new Map(entries),
});

/** A reproducible, non-repeating byte source. */
function counterRandom(seed: number): RandomBytes {
  let state = seed >>> 0;
  return (length: number): Uint8Array => {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i += 1) {
      state = (state * 1664525 + 1013904223) >>> 0;
      out[i] = state & 0xff;
    }
    return out;
  };
}

const concat = (a: Uint8Array, b: Uint8Array): Uint8Array => {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
};

/** A V 5 / R 6 / AESV3 document written by this library, with the given /P. */
async function aesv3(p?: number): Promise<Uint8Array> {
  const src = await parsePdf(plainBase);
  return encryptPdf(await collectObjects(src), src.trailer, {
    method: 'AESV3',
    version: '1.7',
    random: counterRandom(7),
    ...(p === undefined ? {} : { permissions: { p } }),
  });
}

/**
 * The same document with `/StrF /Identity`. The three bytes the longer name
 * needs are taken from the crypt filter's optional `/Type` entry, so the
 * encryption dictionary keeps its length and no offset moves.
 */
async function aesv3WithIdentityStrings(): Promise<Uint8Array> {
  const text = latin1(await aesv3());
  const type = '/Type /CryptFilter';
  const strF = '/StrF /StdCF';
  expect(text.indexOf(type)).toBeGreaterThan(0);
  expect(text.indexOf(strF)).toBeGreaterThan(text.indexOf(type));
  const patched = text.replace(type, ' '.repeat(type.length - 3)).replace(strF, '/StrF /Identity');
  expect(patched.length).toBe(text.length);
  return Uint8Array.from(Buffer.from(patched, 'latin1'));
}

const ref = (objectNumber: number): CosObject => ({
  kind: 'ref',
  objectNumber,
  generationNumber: 0,
});
const int = (value: number): CosObject => ({ kind: 'integer', value });

/**
 * A one-page document whose page tree passes §7.7.3 (the fixture `plainBase`
 * has a page without /Resources, which `PdfDocumentEditor` refuses to write).
 * Object 4 holds `/Note`.
 */
const editableObjects: WritableObject[] = [
  {
    objectNumber: 1,
    generationNumber: 0,
    object: dict([
      ['Type', nm('Catalog')],
      ['Pages', ref(2)],
      ['NoteHolder', ref(4)],
    ]),
  },
  {
    objectNumber: 2,
    generationNumber: 0,
    object: dict([
      ['Type', nm('Pages')],
      ['Kids', { kind: 'array', items: [ref(3)] }],
      ['Count', int(1)],
    ]),
  },
  {
    objectNumber: 3,
    generationNumber: 0,
    object: dict([
      ['Type', nm('Page')],
      ['Parent', ref(2)],
      ['MediaBox', { kind: 'array', items: [int(0), int(0), int(612), int(792)] }],
      ['Resources', dict([])],
    ]),
  },
  { objectNumber: 4, generationNumber: 0, object: dict([['Note', str('before')]]) },
];
const editableTrailer = dict([
  ['Size', int(5)],
  ['Root', ref(1)],
]);
const EDITABLE_NOTE = 4;

/** The object holding `/Note`, which every fixture here has. */
async function noteHolder(doc: PdfDocument): Promise<number> {
  for (const [number, entry] of doc.xref) {
    if (entry.type !== 'in-use' && entry.type !== 'compressed') continue;
    const object = await doc.getObject(number, entry.type === 'in-use' ? entry.generation : 0);
    if (object.kind === 'dict' && dictGet(object, 'Note') !== undefined) return number;
  }
  throw new Error('fixture has no /Note holder');
}

async function noteOf(doc: PdfDocument, objectNumber: number): Promise<string> {
  const object = await doc.getObject(objectNumber, 0);
  const note = object.kind === 'dict' ? dictGet(object, 'Note') : undefined;
  return note?.kind === 'string' ? latin1(note.bytes) : `not a string: ${note?.kind}`;
}

const noteObject = (objectNumber: number, text: string): WritableObject => ({
  objectNumber,
  generationNumber: 0,
  object: dict([['Note', str(text)]]),
});

describe('SPEC-NORMATIVEPDF-ENCRYPT-001 the P of the encryption dictionary, as the file carries it', () => {
  it('SPEC-NORMATIVEPDF-ENCRYPT-001 P が -1324 の文書の p は -1324', async () => {
    const doc = await parsePdf(await aesv3(-1324));
    expect(doc.encryption?.p).toBe(-1324);
    expect(doc.encryption?.permsConsistent).toBe(true);
  });

  it('SPEC-NORMATIVEPDF-ENCRYPT-001 暗号化されていない文書に p は無い', async () => {
    const doc = await parsePdf(plainBase);
    expect(doc.encryption).toBeUndefined();
  });
});

describe('SPEC-NORMATIVEPDF-ENCRYPT-002 an encryptor bound to the opened document, without its key', () => {
  it('SPEC-NORMATIVEPDF-ENCRYPT-002 暗号化器で書いたオブジェクトを、同じ文書として開き直して読める', async () => {
    const original = await aesv3();
    const doc = await parsePdf(original);
    const holder = await noteHolder(doc);
    const { bytes } = appendUpdateTo(doc, [noteObject(holder, 'after')], undefined, {
      encryptor: doc.updateEncryptor(counterRandom(1)),
    });
    const reopened = await parsePdf(bytes);
    expect(await noteOf(reopened, holder)).toBe('after');
    // The key is not reachable from anything the caller holds.
    const reachable = [doc, doc.encryption, doc.updateEncryptor(counterRandom(2))].flatMap((o) =>
      Object.keys(o ?? {}),
    );
    expect(reachable.filter((k) => /key/i.test(k))).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-ENCRYPT-002 暗号化されていない文書では例外', async () => {
    const doc = await parsePdf(plainBase);
    expect(() => doc.updateEncryptor(counterRandom(1))).toThrow(EncryptionError);
  });
});

describe('SPEC-NORMATIVEPDF-ENCRYPT-003 only V 5 / R 6 / AESV3 gets an encryptor', () => {
  it('SPEC-NORMATIVEPDF-ENCRYPT-003 V 4・AESV2 の文書を断る', async () => {
    const doc = await parsePdf(aes128);
    expect(() => doc.updateEncryptor(counterRandom(1))).toThrow(EncryptionError);
    expect(() => doc.updateEncryptor(counterRandom(1))).toThrow(/has V 4/);
  });

  it('SPEC-NORMATIVEPDF-ENCRYPT-003 StrF が Identity の文書を断る', async () => {
    const doc = await parsePdf(await aesv3WithIdentityStrings());
    expect(doc.encryption?.stringMethod).toBe('Identity');
    expect(doc.encryption?.streamMethod).toBe('AESV3');
    expect(() => doc.updateEncryptor(counterRandom(1))).toThrow(EncryptionError);
    expect(() => doc.updateEncryptor(counterRandom(1))).toThrow(/StrF Identity/);
  });
});

describe('SPEC-NORMATIVEPDF-ENCRYPT-004 what the update encryptor encrypts, leaves alone, and refuses', () => {
  it('SPEC-NORMATIVEPDF-ENCRYPT-004 IV は渡した乱数で、16 バイトの文字列は 48 バイトになる', async () => {
    const doc = await parsePdf(await aesv3());
    const iv = Uint8Array.from({ length: 16 }, (_, i) => 0xa0 + i);
    const encryptor = doc.updateEncryptor(() => iv);
    const out = encryptor.transform(dict([['S', str('0123456789abcdef')]]));
    const s = out.kind === 'dict' ? dictGet(out, 'S') : undefined;
    expect(s?.kind).toBe('string');
    if (s?.kind !== 'string') return;
    expect(s.bytes.length).toBe(48);
    expect([...s.bytes.subarray(0, 16)]).toEqual([...iv]);
  });

  it('SPEC-NORMATIVEPDF-ENCRYPT-004 署名辞書の Contents は元のバイト列のまま', async () => {
    const doc = await parsePdf(await aesv3());
    const contents: CosObject = { kind: 'string', bytes: enc('signature-bytes'), form: 'hex' };
    const out = doc.updateEncryptor(counterRandom(3)).transform(
      dict([
        ['ByteRange', { kind: 'array', items: [] }],
        ['Contents', contents],
        ['Reason', str('approved')],
      ]),
    );
    expect(out.kind).toBe('dict');
    if (out.kind !== 'dict') return;
    expect(dictGet(out, 'Contents')).toBe(contents);
    const reason = dictGet(out, 'Reason');
    expect(reason?.kind === 'string' && latin1(reason.bytes)).not.toBe('approved');
  });

  it('SPEC-NORMATIVEPDF-ENCRYPT-004 Crypt フィルターを持つストリームを断る', async () => {
    const doc = await parsePdf(await aesv3());
    const stream: CosObject = {
      kind: 'stream',
      dict: dict([['Filter', { kind: 'array', items: [nm('Crypt'), nm('FlateDecode')] }]]),
      raw: enc('data'),
    };
    const encryptor = doc.updateEncryptor(counterRandom(4));
    expect(() => encryptor.transform(stream)).toThrow(EncryptionError);
    expect(() => encryptor.transform(stream)).toThrow(/Crypt/);
  });
});

describe('SPEC-NORMATIVEPDF-SERIALIZE-006 an update with an encryptor writes ciphertext and keeps Encrypt', () => {
  it('SPEC-NORMATIVEPDF-SERIALIZE-006 足した文字列は追記した部分に平文で現れず、開き直すと読める', async () => {
    const original = await aesv3();
    const doc = await parsePdf(original);
    const holder = await noteHolder(doc);
    const { appended, originalLength } = appendUpdateSection(
      doc,
      [noteObject(holder, 'normativepdf-after')],
      undefined,
      { encryptor: doc.updateEncryptor(counterRandom(5)) },
    );
    expect(originalLength).toBe(original.length);
    expect(latin1(appended).includes('normativepdf-after')).toBe(false);

    const bytes = concat(original, appended);
    expect([...bytes.subarray(0, original.length)]).toEqual([...original]);
    const reopened = await parsePdf(bytes);
    expect(await noteOf(reopened, holder)).toBe('normativepdf-after');
    expect(dictGetRaw(reopened.trailer, 'Encrypt')).toEqual(dictGetRaw(doc.trailer, 'Encrypt'));
    // Everything the original defined still reads.
    expect((await reopened.getCatalog()).kind).toBe('dict');
  });

  it('SPEC-NORMATIVEPDF-SERIALIZE-006 encryptor を渡さない暗号化文書の拒否は変わらない', async () => {
    const doc = await parsePdf(await aesv3());
    const holder = await noteHolder(doc);
    const write = () => appendUpdateTo(doc, [noteObject(holder, 'x')]);
    expect(write).toThrow(EncryptionError);
    expect(write).toThrow(/appending to an encrypted document is not supported/);
  });

  it('SPEC-NORMATIVEPDF-SERIALIZE-006 暗号化されていない文書に encryptor を渡すと例外', async () => {
    const encrypted = await parsePdf(await aesv3());
    const plain = await parsePdf(plainBase);
    const holder = await noteHolder(plain);
    expect(() =>
      appendUpdateTo(plain, [noteObject(holder, 'x')], undefined, {
        encryptor: encrypted.updateEncryptor(counterRandom(6)),
      }),
    ).toThrow(EncryptionError);
  });

  it('SPEC-NORMATIVEPDF-SERIALIZE-006 暗号化辞書を書き換える更新を断る', async () => {
    const original = await aesv3();
    const doc = await parsePdf(original);
    const encrypt = dictGetRaw(doc.trailer, 'Encrypt');
    expect(encrypt?.kind).toBe('ref');
    if (encrypt?.kind !== 'ref') return;
    const input = {
      original,
      previousXrefOffset: 0,
      previousTrailer: doc.trailer,
      encryptor: doc.updateEncryptor(counterRandom(8)),
    };
    expect(() =>
      appendUpdate({ ...input, objects: [noteObject(encrypt.objectNumber, 'x')] }),
    ).toThrow(/encryption dictionary/);
    expect(() =>
      appendUpdate({
        ...input,
        objects: [],
        deleted: [{ objectNumber: encrypt.objectNumber, generationNumber: 1 }],
      }),
    ).toThrow(/encryption dictionary/);
  });
});

describe('SPEC-NORMATIVEPDF-SERIALIZE-007 the cross-reference stream of an encrypted update stays plaintext', () => {
  it('SPEC-NORMATIVEPDF-SERIALIZE-007 相互参照ストリームの ID は元のバイト列のまま', async () => {
    const doc = await parsePdf(aes256_objstm);
    const holder = await noteHolder(doc);
    const { bytes } = appendUpdateTo(doc, [noteObject(holder, 'in-a-stream-file')], undefined, {
      xref: 'stream',
      encryptor: doc.updateEncryptor(counterRandom(9)),
    });
    const reopened = await parsePdf(bytes);
    expect(dictGet(reopened.trailer, 'Type')).toEqual(nm('XRef'));
    expect(dictGetRaw(reopened.trailer, 'ID')).toEqual(dictGetRaw(doc.trailer, 'ID'));
    expect(dictGetRaw(reopened.trailer, 'Filter')).not.toEqual(nm('Crypt'));
    expect(await noteOf(reopened, holder)).toBe('in-a-stream-file');
  });
});

describe('SPEC-NORMATIVEPDF-DOC-007 PdfDocumentEditor writes an encrypted update only when given random', () => {
  const encryptedEditable = (): Uint8Array =>
    encryptPdf(editableObjects, editableTrailer, {
      method: 'AESV3',
      version: '1.7',
      random: counterRandom(12),
    });

  it('SPEC-NORMATIVEPDF-DOC-007 暗号化文書のオブジェクトを書き換えて、開き直して読める', async () => {
    const original = encryptedEditable();
    const editor = await PdfDocumentEditor.open(original);
    editor.set(EDITABLE_NOTE, dict([['Note', str('edited-by-editor')]]));
    const { appended } = await editor.appendUpdateSection({ random: counterRandom(10) });
    expect(latin1(appended).includes('edited-by-editor')).toBe(false);

    const reopened = await parsePdf(concat(original, appended));
    expect(await noteOf(reopened, EDITABLE_NOTE)).toBe('edited-by-editor');
    // An object the update did not touch still reads as before.
    const page = await reopened.getObject(3, 0);
    expect(page.kind === 'dict' && dictGet(page, 'Type')).toEqual(nm('Page'));
  });

  it('SPEC-NORMATIVEPDF-DOC-007 random を渡さない暗号化文書は今までどおり断る', async () => {
    const editor = await PdfDocumentEditor.open(encryptedEditable());
    editor.set(EDITABLE_NOTE, dict([['Note', str('x')]]));
    await expect(editor.appendUpdate()).rejects.toThrow(EncryptionError);
  });

  it('SPEC-NORMATIVEPDF-DOC-007 暗号化されていない文書では random の有無で出力が変わらない', async () => {
    const plain = writeFile(editableObjects, editableTrailer, { version: '1.7' });
    const write = async (random?: RandomBytes): Promise<Uint8Array> => {
      const editor = await PdfDocumentEditor.open(plain);
      editor.set(EDITABLE_NOTE, dict([['Note', str('same')]]));
      return (await editor.appendUpdate(random === undefined ? {} : { random })).bytes;
    };
    expect([...(await write(counterRandom(11)))]).toEqual([...(await write())]);
  });
});
