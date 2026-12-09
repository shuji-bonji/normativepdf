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
