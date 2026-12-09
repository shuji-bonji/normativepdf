/**
 * Name trees (§7.9.6): the same walk as number trees, with keys that are the
 * bytes of string objects.
 *
 * The walk itself is exercised in `number-tree.test.ts`; what is specific to
 * name trees is the key — which bytes, compared how — and that the shared
 * rules reach `/Names` as they reach `/Nums`.
 */

import { describe, expect, it } from 'vitest';
import {
  compareNameTreeKeys,
  compareNameTreeKeysAsText,
  insertIntoNameTree,
  lookupNameTree,
  NameTreeError,
  readNameTree,
  removeFromNameTree,
} from '../src/index.js';
import { arr, ascii, bytes, dict, int, ObjectStore, ref, str } from './helpers/key-trees.js';

/** `FE FF` then the UTF-16BE code units of the text — a text string with a BOM (§7.9.2.2). */
const utf16 = (text: string): Uint8Array =>
  bytes(0xfe, 0xff, ...[...text].flatMap((c) => [c.charCodeAt(0) >> 8, c.charCodeAt(0) & 0xff]));
const text = (key: Uint8Array): string => new TextDecoder('latin1').decode(key);

/** Elements A–F in two leaves under the root, as in §7.9.6 EXAMPLE 2. */
function elements(): { store: ObjectStore; root: ReturnType<typeof ref> } {
  const store = new ObjectStore();
  store.put(1, dict({ Kids: arr(ref(2), ref(3)) }));
  store.put(
    2,
    dict({
      Limits: arr(str('Actinium'), str('Argon')),
      Names: arr(str('Actinium'), int(89), str('Aluminum'), int(13), str('Argon'), int(18)),
    }),
  );
  store.put(
    3,
    dict({
      Limits: arr(str('Xenon'), str('Zinc')),
      Names: arr(str('Xenon'), int(54), str('Zinc'), int(30)),
    }),
  );
  return { store, root: ref(1) };
}

describe('SPEC-NORMATIVEPDF-STRUCT-003 名前の木は鍵を文字列オブジェクトのバイト列で比べる', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-003: 同じバイト列の鍵は、書き方が違っても同じ鍵として引ける', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Names: arr(str(bytes(0x41), 'hex'), int(1), str('B'), int(2)) }));
    expect(await lookupNameTree(store, ref(1), bytes(0x41))).toEqual({
      found: true,
      value: int(1),
      anomalies: [],
    });
  });

  it('SPEC-NORMATIVEPDF-STRUCT-003: UTF-16BE の鍵と PDFDocEncoding の鍵をバイトの順で並べる', async () => {
    const store = new ObjectStore();
    // As decoded text "Alpha" sorts before "Zeta"; as bytes FE FF … sorts after 5A ….
    store.put(1, dict({ Names: arr(str('Zeta'), int(1), str(utf16('Alpha')), int(2)) }));
    const tree = await readNameTree(store, ref(1));
    expect(tree.anomalies).toEqual([]);
    expect(tree.entries.map((e) => e.key)).toEqual([ascii('Zeta'), utf16('Alpha')]);

    // The same two keys in decoded-text order are out of order (R-7.9.6-9).
    store.put(2, dict({ Names: arr(str(utf16('Alpha')), int(2), str('Zeta'), int(1)) }));
    expect((await readNameTree(store, ref(2))).anomalies.map((a) => a.kind)).toEqual([
      'keys-not-ascending',
    ]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-003: 前方一致なら短い鍵が先（R-7.9.6-10）で、バイトは符号なしで比べる', () => {
    expect(compareNameTreeKeys(ascii('Zn'), ascii('Zinc'))).toBeGreaterThan(0);
    expect(compareNameTreeKeys(ascii('Zinc'), ascii('Zincate'))).toBeLessThan(0);
    expect(compareNameTreeKeys(bytes(0x7f), bytes(0x80))).toBeLessThan(0);
    expect(compareNameTreeKeys(ascii('same'), ascii('same'))).toBe(0);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-003: Kids の形の名前の木を、Names を辿って全項目列挙し、鍵で引く', async () => {
    const { store, root } = elements();
    const tree = await readNameTree(store, root);
    expect(tree.entries.map((e) => text(e.key))).toEqual([
      'Actinium',
      'Aluminum',
      'Argon',
      'Xenon',
      'Zinc',
    ]);
    expect(tree.anomalies).toEqual([]);
    expect(await lookupNameTree(store, root, ascii('Zinc'))).toMatchObject({
      found: true,
      value: int(30),
    });
    expect((await lookupNameTree(store, root, ascii('Gold'))).found).toBe(false);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-003: 鍵が文字列でない項目を記録する', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Names: arr(int(1), int(2)) }));
    expect((await readNameTree(store, ref(1))).anomalies.map((a) => a.kind)).toEqual(['key-type']);
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-008 節の形が Table 36・Table 37 に合わないことを記録し、読めるところまで読む', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-008: Kids も Names も持たない根は、項目 0 件として記録する', async () => {
    const store = new ObjectStore();
    store.put(1, dict({}));
    const tree = await readNameTree(store, ref(1));
    expect(tree.entries).toEqual([]);
    expect(tree.reached).toBe(true);
    expect(tree.anomalies).toHaveLength(1);
    expect(tree.anomalies[0]).toMatchObject({ kind: 'no-kids-no-entries', ref: ref(1) });
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-009 項目を足すときは、葉を分けずに昇順の位置へ入れ、Limits を根の手前まで直す', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-009: Kids の形の名前の木に足すと、元の項目が残り、根は Kids だけを持つ', async () => {
    // The shape of /EmbeddedFiles in "Isartor test suite manual.pdf": root → one leaf → one pair.
    const store = new ObjectStore();
    store.put(1, dict({ Kids: arr(ref(2)) }));
    store.put(
      2,
      dict({
        Limits: arr(str('manual.xml'), str('manual.xml')),
        Names: arr(str('manual.xml'), ref(9)),
      }),
    );
    const edit = await insertIntoNameTree(store, ref(1), ascii('invoice.xml'), ref(10));
    expect(edit.objects.map((o) => o.ref.objectNumber)).toEqual([2]);
    store.apply(edit);
    const tree = await readNameTree(store, ref(1));
    expect(tree.entries.map((e) => text(e.key))).toEqual(['invoice.xml', 'manual.xml']);
    expect(tree.anomalies).toEqual([]);
    expect(store.objects.get(1)).toEqual(dict({ Kids: arr(ref(2)) }));
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-010 項目を外すときは、空になった葉を Kids から外し、Limits を直す', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-010: 名前の木の葉の最小の鍵を外すと、その葉の Limits が直る', async () => {
    const { store, root } = elements();
    const edit = await removeFromNameTree(store, root, ascii('Actinium'));
    expect(edit.objects.map((o) => o.ref.objectNumber)).toEqual([2]);
    store.apply(edit);
    const tree = await readNameTree(store, root);
    expect(text(tree.least ?? bytes())).toBe('Aluminum');
    expect(tree.anomalies).toEqual([]);
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-011 読んで記録が残った木には書かない', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-011: 空の辞書が根の名前の木には足せる', async () => {
    const store = new ObjectStore();
    store.put(1, dict({}));
    const edit = await insertIntoNameTree(store, ref(1), ascii('a.xml'), ref(9));
    expect(edit.objects).toEqual([
      { ref: ref(1), object: dict({ Names: arr(str('a.xml'), ref(9)) }) },
    ]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-011: 文字として解いた順で並んだ名前の木には足さない', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Names: arr(str(utf16('Alpha')), int(2), str('Zeta'), int(1)) }));
    await expect(insertIntoNameTree(store, ref(1), ascii('Beta'), int(3))).rejects.toBeInstanceOf(
      NameTreeError,
    );
  });
});

/** The comparison a caller passes to read a tree the way qpdf and PDFium order it. */
const asText = { compareKeys: compareNameTreeKeysAsText };
const JAPANESE = '2026請求書.pdf';
/** Two names in the order of their decoded text: the UTF-16BE one first, though its bytes start with `FE`. */
function mixedEncodings(): { store: ObjectStore; root: ReturnType<typeof ref> } {
  const store = new ObjectStore();
  store.put(1, dict({ Names: arr(str(utf16(JAPANESE)), int(1), str('invoice.xml'), int(2)) }));
  return { store, root: ref(1) };
}

describe('SPEC-NORMATIVEPDF-STRUCT-015 名前の木の関数は、鍵の順の比べ方を受け取れる', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-015: 文字として解いた順で並んだ木を、その比べ方で読むと順序の記録が無い', async () => {
    const { store, root } = mixedEncodings();
    const asGiven = await readNameTree(store, root, asText);
    expect(asGiven.anomalies).toEqual([]);
    expect(asGiven.entries.map((e) => e.value)).toEqual([int(1), int(2)]);
    expect(asGiven.greatest).toEqual(ascii('invoice.xml'));
    const asBytes = await readNameTree(store, root);
    expect(asBytes.anomalies.map((a) => a.kind)).toEqual(['keys-not-ascending']);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-015: 渡した比べ方の順で、Limits に従って鍵を引く', async () => {
    // Text order: apple < banana < cherry < zeta. As bytes the second leaf's
    // /Limits runs from FE FF … down to 7A …, which admits no ASCII key.
    const store = new ObjectStore();
    store.put(1, dict({ Kids: arr(ref(2), ref(3)) }));
    store.put(
      2,
      dict({ Limits: arr(str('apple'), str('apple')), Names: arr(str('apple'), int(1)) }),
    );
    store.put(
      3,
      dict({
        Limits: arr(str(utf16('banana')), str('zeta')),
        Names: arr(str(utf16('banana')), int(2), str('cherry'), int(3), str('zeta'), int(4)),
      }),
    );
    expect(await lookupNameTree(store, ref(1), ascii('cherry'), asText)).toEqual({
      found: true,
      value: int(3),
      anomalies: [],
    });
    expect((await readNameTree(store, ref(1), asText)).anomalies).toEqual([]);
    expect((await lookupNameTree(store, ref(1), ascii('cherry'))).found).toBe(false);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-015: 渡した比べ方の順の位置に項目を足す', async () => {
    const { store, root } = mixedEncodings();
    store.apply(await insertIntoNameTree(store, root, ascii('zzz.xml'), int(3), asText));
    const tree = await readNameTree(store, root, asText);
    expect(tree.anomalies).toEqual([]);
    expect(tree.entries.map((e) => e.key)).toEqual([
      utf16(JAPANESE),
      ascii('invoice.xml'),
      ascii('zzz.xml'),
    ]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-015: 渡した比べ方の順で、間に入る鍵を足し、Limits を直す', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Kids: arr(ref(2)) }));
    store.put(
      2,
      dict({
        Limits: arr(str('invoice.xml'), str('manual.xml')),
        Names: arr(str('invoice.xml'), int(1), str('manual.xml'), int(2)),
      }),
    );
    // "2026…" precedes "invoice.xml" as text; as bytes it would go last.
    store.apply(await insertIntoNameTree(store, ref(1), utf16(JAPANESE), int(3), asText));
    const tree = await readNameTree(store, ref(1), asText);
    expect(tree.anomalies).toEqual([]);
    expect(tree.entries.map((e) => e.value)).toEqual([int(3), int(1), int(2)]);
    const leaf = store.objects.get(2);
    expect(leaf?.kind === 'dict' ? leaf.entries.get('Limits') : undefined).toEqual(
      arr(str(utf16(JAPANESE)), str('manual.xml')),
    );
  });

  it('SPEC-NORMATIVEPDF-STRUCT-015: 渡した比べ方の順で並んだ木から外す', async () => {
    const { store, root } = mixedEncodings();
    await expect(removeFromNameTree(store, root, ascii('invoice.xml'))).rejects.toBeInstanceOf(
      NameTreeError,
    );
    store.apply(await removeFromNameTree(store, root, ascii('invoice.xml'), asText));
    const tree = await readNameTree(store, root, asText);
    expect(tree.entries.map((e) => e.key)).toEqual([utf16(JAPANESE)]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-015: 比べ方が 0 を返しても、バイト列の違う鍵は別の鍵である', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Names: arr(str('A'), int(1)) }));
    expect(compareNameTreeKeysAsText(ascii('A'), utf16('A'))).toBe(0);
    store.apply(await insertIntoNameTree(store, ref(1), utf16('A'), int(2), asText));
    const tree = await readNameTree(store, ref(1), asText);
    expect(tree.entries.map((e) => e.key)).toEqual([bytes(0x41), utf16('A')]);
    expect(tree.anomalies).toEqual([]);
    expect(await lookupNameTree(store, ref(1), utf16('A'), asText)).toMatchObject({
      found: true,
      value: int(2),
    });
    // The key that is already there, byte for byte, is still refused.
    await expect(
      insertIntoNameTree(store, ref(1), utf16('A'), int(9), asText),
    ).rejects.toBeInstanceOf(NameTreeError);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-015: 比べ方が 0 を返す鍵が逆のバイト順で並ぶ木には、順序を記録する', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Names: arr(str(utf16('A')), int(2), str('A'), int(1)) }));
    const tree = await readNameTree(store, ref(1), asText);
    expect(tree.anomalies.map((a) => a.kind)).toEqual(['keys-not-ascending']);
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-016 鍵をテキスト文字列として解いた順の比べ方を用意する', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-016: 符号化の違う鍵を、解いた後の文字の順で比べる', () => {
    expect(compareNameTreeKeysAsText(utf16(JAPANESE), ascii('invoice.xml'))).toBeLessThan(0);
    expect(compareNameTreeKeysAsText(ascii('invoice.xml'), utf16(JAPANESE))).toBeGreaterThan(0);
    expect(compareNameTreeKeys(utf16(JAPANESE), ascii('invoice.xml'))).toBeGreaterThan(0);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-016: BMP の外の文字を、符号位置の順で比べる', () => {
    const fullwidthA = bytes(0xfe, 0xff, 0xff, 0x21); // U+FF21
    const grinning = bytes(0xfe, 0xff, 0xd8, 0x3d, 0xde, 0x00); // U+1F600 as D83D DE00
    expect(compareNameTreeKeysAsText(fullwidthA, grinning)).toBeLessThan(0);
    expect(compareNameTreeKeysAsText(grinning, fullwidthA)).toBeGreaterThan(0);
    // UTF-16 code unit order — what comparing JavaScript strings gives — is the other way round.
    expect('\uff21' < '\u{1f600}').toBe(false);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-016: 解いた結果が同じ鍵には 0 を返す', () => {
    expect(compareNameTreeKeysAsText(ascii('A'), utf16('A'))).toBe(0);
    // UTF-8 with its byte order mark (PDF 2.0, R-7.9.2.2.1-4).
    expect(compareNameTreeKeysAsText(bytes(0xef, 0xbb, 0xbf, 0x41), utf16('A'))).toBe(0);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-016: 片方がもう片方の先頭と一致するときは短いほうを先とする', () => {
    expect(compareNameTreeKeysAsText(ascii('ab'), utf16('abc'))).toBeLessThan(0);
    expect(compareNameTreeKeysAsText(utf16('abc'), ascii('ab'))).toBeGreaterThan(0);
    expect(compareNameTreeKeysAsText(bytes(), ascii('a'))).toBeLessThan(0);
  });
});
