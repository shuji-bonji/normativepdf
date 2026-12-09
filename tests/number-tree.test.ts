/**
 * Number trees (§7.9.7): reading every form the root takes, recording what
 * Table 37 does not allow, and writing only to trees that are what it
 * describes.
 *
 * Each `it` is one Scenario of `openspec/specs/struct/spec.md`, named after
 * it. The shapes in STRUCT-004〜008 occur zero times in the corpus, so these
 * fixtures are the only place their detectors are shown to fire.
 */

import { describe, expect, it } from 'vitest';
import {
  dictGet,
  insertIntoNumberTree,
  lookupNumberTree,
  NumberTreeError,
  PdfDocumentEditor,
  parsePdf,
  readNumberTree,
  removeFromNumberTree,
} from '../src/index.js';
import { buildPdf, obj } from './helpers/build-pdf.js';
import {
  arr,
  deepNumberTree,
  dict,
  flatNumberTree,
  int,
  nums,
  ObjectStore,
  ref,
  threeLeafTree,
} from './helpers/key-trees.js';

const kinds = (tree: { anomalies: readonly { kind: string }[] }): string[] =>
  tree.anomalies.map((a) => a.kind);
const keys = (tree: { entries: readonly { key: number }[] }): number[] =>
  tree.entries.map((e) => e.key);
const refused = async (work: Promise<unknown>): Promise<NumberTreeError> => {
  try {
    await work;
  } catch (error) {
    if (error instanceof NumberTreeError) return error;
    throw error;
  }
  throw new Error('expected NumberTreeError, and nothing was thrown');
};

describe('SPEC-NORMATIVEPDF-STRUCT-001 数の木の全項目を、根の形にかかわらず列挙する', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-001: 根が Nums を持つ木の項目をすべて返す', async () => {
    const { store, root } = flatNumberTree(0, 1, 5);
    const tree = await readNumberTree(store, root);
    expect(keys(tree)).toEqual([0, 1, 5]);
    expect(tree.nodeCount).toBe(1);
    expect(tree.depth).toBe(0);
    // Values are returned as held: the reference, not what it points to.
    expect(tree.entries[2]?.value).toEqual(ref(105));
    expect(tree.anomalies).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-001: 根が Kids を持つ深さ 2 の木の項目をすべて返す', async () => {
    const { store, root } = deepNumberTree();
    const tree = await readNumberTree(store, root);
    expect(keys(tree)).toEqual(Array.from({ length: 40 }, (_, i) => i));
    expect(tree.nodeCount).toBe(7);
    expect(tree.leafCount).toBe(4);
    expect(tree.depth).toBe(2);
    expect([tree.least, tree.greatest]).toEqual([0, 39]);
    expect(tree.anomalies).toEqual([]);
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-002 数の木を鍵で引くときは Limits に従って降りる', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-002: Kids の形の木で、鍵のある葉だけを読んで値を返す', async () => {
    const { store, root } = deepNumberTree();
    const found = await lookupNumberTree(store, root, 24);
    expect(found).toEqual({ found: true, value: ref(124), anomalies: [] });
    // Leaves 4, 5 and 7 hold nothing the key can be in and are never loaded.
    expect(store.asked).toContain(6);
    expect(store.asked).not.toContain(4);
    expect(store.asked).not.toContain(5);
    expect(store.asked).not.toContain(7);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-002: 木に無い鍵は「項目が無い」を返す', async () => {
    const { store, root } = deepNumberTree();
    expect(await lookupNumberTree(store, root, 400)).toEqual({ found: false, anomalies: [] });
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-004 読めなかった参照は、その先を歩かずに記録して返す', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-004: 葉の 1 つが読めない木で、残りの葉の項目を返す', async () => {
    const { store, root } = threeLeafTree();
    store.unreadable.add(3);
    const tree = await readNumberTree(store, root);
    expect(keys(tree)).toEqual([0, 1, 2, 20, 21, 22]);
    expect(tree.anomalies).toHaveLength(1);
    expect(tree.anomalies[0]).toMatchObject({ kind: 'unreadable-reference', ref: ref(3) });
  });

  it('SPEC-NORMATIVEPDF-STRUCT-004: 未定義の参照は「読めなかった」と区別する', async () => {
    const { store, root } = threeLeafTree();
    store.objects.delete(3);
    const tree = await readNumberTree(store, root);
    expect(keys(tree)).toEqual([0, 1, 2, 20, 21, 22]);
    expect(kinds(tree)).toEqual(['missing-node']);
    expect(tree.anomalies[0]?.ref).toEqual(ref(3));
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-005 同じ参照に 2 度出会ったとき、深さが上限を超えたときは、その先を歩かない', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-005: 子が祖先を指す木で止まる', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Kids: arr(ref(2)) }));
    store.put(2, dict({ Limits: arr(int(0), int(1)), Kids: arr(ref(3), ref(1)) }));
    store.put(3, dict({ Limits: arr(int(0), int(1)), Nums: nums(0, 1) }));
    const tree = await readNumberTree(store, ref(1));
    expect(keys(tree)).toEqual([0, 1]);
    expect(tree.anomalies).toHaveLength(1);
    expect(tree.anomalies[0]).toMatchObject({ kind: 'repeated-reference', ref: ref(1) });
  });

  it('SPEC-NORMATIVEPDF-STRUCT-005: 2 つの節が同じ葉を指す木で、葉の項目を 1 度だけ返す', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Kids: arr(ref(2), ref(3)) }));
    store.put(2, dict({ Limits: arr(int(0), int(1)), Kids: arr(ref(4)) }));
    store.put(3, dict({ Limits: arr(int(0), int(1)), Kids: arr(ref(4)) }));
    store.put(4, dict({ Limits: arr(int(0), int(1)), Nums: nums(0, 1) }));
    const tree = await readNumberTree(store, ref(1));
    expect(keys(tree)).toEqual([0, 1]);
    // Node 3 was not read in full, so its /Limits is not held against it.
    expect(kinds(tree)).toEqual(['repeated-reference']);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-005: 子が祖先を指す木で、鍵を引いても止まる', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Kids: arr(ref(2)) }));
    store.put(2, dict({ Limits: arr(int(0), int(9)), Kids: arr(ref(1), ref(3)) }));
    store.put(3, dict({ Limits: arr(int(0), int(1)), Nums: nums(0, 1) }));
    const found = await lookupNumberTree(store, ref(1), 5);
    expect(found.found).toBe(false);
    expect(kinds(found)).toContain('repeated-reference');
  });

  it('SPEC-NORMATIVEPDF-STRUCT-005: 深さが 256 を超える木で、鍵を引いても止まる', async () => {
    const store = new ObjectStore();
    // No /Limits anywhere, so nothing excludes the key and the descent goes as far as it is let.
    for (let n = 1; n <= 300; n += 1) store.put(n, dict({ Kids: arr(ref(n + 1)) }));
    const found = await lookupNumberTree(store, ref(1), 5);
    expect(found.found).toBe(false);
    expect(kinds(found)).toContain('depth-exceeded');
    expect(store.asked).not.toContain(258);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-005: 深さが 256 を超える木で止まる', async () => {
    const store = new ObjectStore();
    // A chain of 300 nodes, each the only child of the one above.
    for (let n = 1; n <= 300; n += 1) {
      store.put(n, n === 1 ? dict({ Kids: arr(ref(2)) }) : dict({ Kids: arr(ref(n + 1)) }));
    }
    const tree = await readNumberTree(store, ref(1));
    expect(kinds(tree)).toContain('depth-exceeded');
    expect(tree.nodeCount).toBe(257);
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-006 Limits が下の鍵と合わないことを記録し、引くときは Limits に従う', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-006: Limits の外に鍵を持つ葉を、列挙では返し、引くときは降りない', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Kids: arr(ref(2)) }));
    store.put(2, dict({ Limits: arr(int(10), int(19)), Nums: nums(10, 19, 25) }));
    const tree = await readNumberTree(store, ref(1));
    expect(keys(tree)).toEqual([10, 19, 25]);
    expect(tree.anomalies).toHaveLength(1);
    expect(tree.anomalies[0]).toMatchObject({ kind: 'limits-mismatch', ref: ref(2) });

    const outside = await lookupNumberTree(store, ref(1), 25);
    expect(outside.found).toBe(false);
    expect(kinds(outside)).toEqual(['limits-mismatch']);
    // A key the stated /Limits does admit is still found.
    expect((await lookupNumberTree(store, ref(1), 19)).found).toBe(true);
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-007 鍵の順序が条文に合わないことを記録し、並べ替えない', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-007: 昇順でない葉を、入っていた順のまま返す', async () => {
    const { store, root } = flatNumberTree(3, 1, 2);
    const tree = await readNumberTree(store, root);
    expect(keys(tree)).toEqual([3, 1, 2]);
    expect(tree.anomalies).toHaveLength(1);
    expect(tree.anomalies[0]).toMatchObject({ kind: 'keys-not-ascending', ref: ref(1) });
  });

  it('SPEC-NORMATIVEPDF-STRUCT-007: 同じ鍵が 2 度ある葉を、除かずに返す', async () => {
    const { store, root } = flatNumberTree(1, 2, 2, 3);
    const tree = await readNumberTree(store, root);
    expect(keys(tree)).toEqual([1, 2, 2, 3]);
    expect(kinds(tree)).toEqual(['duplicate-key']);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-007: 葉どうしで範囲が重なる木を記録する', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Kids: arr(ref(2), ref(3)) }));
    store.put(2, dict({ Limits: arr(int(0), int(10)), Nums: nums(0, 10) }));
    store.put(3, dict({ Limits: arr(int(5), int(20)), Nums: nums(5, 20) }));
    const tree = await readNumberTree(store, ref(1));
    expect(keys(tree)).toEqual([0, 10, 5, 20]);
    expect(tree.anomalies).toHaveLength(1);
    expect(tree.anomalies[0]).toMatchObject({ kind: 'ranges-overlap', ref: ref(3) });
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-008 節の形が Table 36・Table 37 に合わないことを記録し、読めるところまで読む', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-008: Kids と Nums の両方を持つ根を、両方読んで記録する', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Nums: nums(0), Kids: arr(ref(2)) }));
    store.put(2, dict({ Limits: arr(int(5), int(5)), Nums: nums(5) }));
    const tree = await readNumberTree(store, ref(1));
    expect(keys(tree)).toEqual([0, 5]);
    expect(tree.anomalies).toHaveLength(1);
    expect(tree.anomalies[0]).toMatchObject({ kind: 'kids-and-entries', ref: ref(1) });
  });

  it.each([
    ['節が辞書でない', dict({ Kids: arr(ref(2)) }), int(7), 'node-not-dictionary'],
    [
      '根が Limits を持つ',
      dict({ Limits: arr(int(0), int(1)), Nums: nums(0, 1) }),
      undefined,
      'limits-in-root',
    ],
    [
      '根でない節に Limits が無い',
      dict({ Kids: arr(ref(2)) }),
      dict({ Nums: nums(0) }),
      'limits-missing',
    ],
    ['Nums が配列でない', dict({ Nums: int(3) }), undefined, 'malformed-array'],
    [
      'Nums の要素の数が奇数',
      dict({ Nums: arr(int(0), ref(100), int(1)) }),
      undefined,
      'malformed-array',
    ],
    [
      '鍵が整数でない',
      dict({ Nums: arr({ kind: 'real', value: 1.5 }, ref(100)) }),
      undefined,
      'key-type',
    ],
    [
      'Limits が鍵 2 つの配列でない',
      dict({ Kids: arr(ref(2)) }),
      dict({ Limits: arr(int(0)), Nums: nums(0) }),
      'malformed-array',
    ],
  ] as const)(
    'SPEC-NORMATIVEPDF-STRUCT-008: %s 形を、例外にせず記録する',
    async (_name, one, two, kind) => {
      const store = new ObjectStore();
      store.put(1, one);
      if (two !== undefined) store.put(2, two);
      const tree = await readNumberTree(store, ref(1));
      expect(kinds(tree)).toEqual([kind]);
    },
  );

  it('SPEC-NORMATIVEPDF-STRUCT-008: Kids の要素が間接参照でない節を、読んで記録する', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Kids: arr(dict({ Limits: arr(int(0), int(1)), Nums: nums(0, 1) })) }));
    const tree = await readNumberTree(store, ref(1));
    expect(keys(tree)).toEqual([0, 1]);
    expect(kinds(tree)).toEqual(['kid-not-indirect']);
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-009 項目を足すときは、葉を分けずに昇順の位置へ入れ、Limits を根の手前まで直す', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-009: Kids の形の木の末尾に足すと、最後の葉とその祖先だけが変わる', async () => {
    const { store, root } = deepNumberTree();
    const edit = await insertIntoNumberTree(store, root, 40, ref(140));
    expect(edit.objects.map((o) => o.ref.objectNumber).sort()).toEqual([3, 7]);
    expect(edit.root).toBeUndefined();
    store.apply(edit);

    const tree = await readNumberTree(store, root);
    expect(tree.entries).toHaveLength(41);
    expect(tree.nodeCount).toBe(7);
    expect(tree.anomalies).toEqual([]);
    for (const n of [3, 7]) {
      const node = store.objects.get(n);
      const limits = node?.kind === 'dict' ? dictGet(node, 'Limits') : undefined;
      expect(limits).toEqual(arr(int(n === 3 ? 20 : 30), int(40)));
    }
    expect(await lookupNumberTree(store, root, 40)).toMatchObject({ found: true, value: ref(140) });
  });

  it('SPEC-NORMATIVEPDF-STRUCT-009: 根が Nums の木に足すと、根だけが変わり Limits は付かない', async () => {
    const { store, root } = flatNumberTree(0, 5);
    const edit = await insertIntoNumberTree(store, root, 3, ref(103));
    expect(edit.objects).toHaveLength(1);
    store.apply(edit);
    const node = store.objects.get(1);
    expect(node?.kind === 'dict' ? dictGet(node, 'Nums') : undefined).toEqual(nums(0, 3, 5));
    expect(node?.kind === 'dict' ? dictGet(node, 'Limits') : 'not a dict').toBeUndefined();
  });

  it('SPEC-NORMATIVEPDF-STRUCT-009: すでにある鍵を足すと例外を投げる', async () => {
    const { store, root } = deepNumberTree();
    const error = await refused(insertIntoNumberTree(store, root, 5, ref(999)));
    expect(error.message).toContain('already holds key 5');
  });

  it('SPEC-NORMATIVEPDF-STRUCT-009: 葉と葉の間の鍵は、手前の葉に入り、その葉の Limits が広がる', async () => {
    const { store, root } = threeLeafTree();
    const edit = await insertIntoNumberTree(store, root, 15, ref(115));
    expect(edit.objects.map((o) => o.ref.objectNumber)).toEqual([3]);
    store.apply(edit);
    const tree = await readNumberTree(store, root);
    expect(keys(tree)).toEqual([0, 1, 2, 10, 11, 12, 15, 20, 21, 22]);
    expect(tree.anomalies).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-009: どの鍵よりも小さい鍵は、最初の葉に入る', async () => {
    const { store, root } = deepNumberTree();
    const edit = await insertIntoNumberTree(store, root, -1, ref(99));
    expect(edit.objects.map((o) => o.ref.objectNumber).sort()).toEqual([2, 4]);
    store.apply(edit);
    const tree = await readNumberTree(store, root);
    expect(tree.least).toBe(-1);
    expect(tree.anomalies).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-009: Nums が間接オブジェクトの配列なら、その配列を同じ番号のまま書き換える', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Nums: ref(2) }));
    store.put(2, nums(0, 5));
    const edit = await insertIntoNumberTree(store, ref(1), 3, ref(103));
    expect(edit.objects).toEqual([{ ref: ref(2), object: nums(0, 3, 5) }]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-009: 根が直接オブジェクトなら、根の新しい値を返す', async () => {
    const store = new ObjectStore();
    const edit = await insertIntoNumberTree(store, dict({ Nums: nums(0, 5) }), 3, ref(103));
    expect(edit.objects).toEqual([]);
    expect(edit.root).toEqual(dict({ Nums: nums(0, 3, 5) }));
  });

  it('SPEC-NORMATIVEPDF-STRUCT-009: 書き換えを PdfDocumentEditor で当てて保存し、開き直しても同じ木が読める', async () => {
    const leaf = (n: number, from: number) =>
      obj(n, `<< /Limits [${from} ${from + 1}] /Nums [${from} (a) ${from + 1} (b)] >>`);
    const source = buildPdf([
      obj(1, '<< /Type /Catalog /Pages 2 0 R /PageLabels 3 0 R >>'),
      obj(2, '<< /Type /Pages /Kids [] /Count 0 >>'),
      obj(3, '<< /Kids [4 0 R 5 0 R] >>'),
      leaf(4, 0),
      leaf(5, 10),
    ]).bytes;
    const editor = await PdfDocumentEditor.open(source);
    const edit = await insertIntoNumberTree(editor, ref(3), 12, int(7));
    for (const { ref: target, object } of edit.objects) {
      editor.set(target.objectNumber, object, target.generationNumber);
    }
    const reopened = await parsePdf(await editor.save());
    const tree = await readNumberTree(reopened, ref(3));
    expect(keys(tree)).toEqual([0, 1, 10, 11, 12]);
    expect(tree.anomalies).toEqual([]);
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-010 項目を外すときは、空になった葉を Kids から外し、Limits を直す', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-010: 葉の最大の鍵を外すと、その葉と祖先の Limits が直る', async () => {
    const { store, root } = deepNumberTree();
    const edit = await removeFromNumberTree(store, root, 39);
    expect(edit.objects.map((o) => o.ref.objectNumber).sort()).toEqual([3, 7]);
    store.apply(edit);
    const tree = await readNumberTree(store, root);
    expect(tree.entries).toHaveLength(39);
    expect(tree.greatest).toBe(38);
    expect(tree.anomalies).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-010: 葉の中ほどの鍵を外すと、その葉だけが変わる', async () => {
    const { store, root } = deepNumberTree();
    const edit = await removeFromNumberTree(store, root, 35);
    expect(edit.objects.map((o) => o.ref.objectNumber)).toEqual([7]);
    store.apply(edit);
    expect((await readNumberTree(store, root)).anomalies).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-010: 葉の最後の 1 項目を外すと、葉が Kids から外れる', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Kids: arr(ref(2), ref(3)) }));
    store.put(2, dict({ Limits: arr(int(0), int(1)), Nums: nums(0, 1) }));
    store.put(3, dict({ Limits: arr(int(9), int(9)), Nums: nums(9) }));
    const edit = await removeFromNumberTree(store, ref(1), 9);
    expect(edit.orphaned).toEqual([ref(3)]);
    expect(edit.objects).toEqual([{ ref: ref(1), object: dict({ Kids: arr(ref(2)) }) }]);
    store.apply(edit);
    const tree = await readNumberTree(store, ref(1));
    expect(keys(tree)).toEqual([0, 1]);
    expect(tree.anomalies).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-010: 中間の節の子が無くなると、その節も外れ、残った祖先の Limits が直る', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Kids: arr(ref(2)) }));
    store.put(2, dict({ Limits: arr(int(0), int(9)), Kids: arr(ref(3), ref(4)) }));
    store.put(3, dict({ Limits: arr(int(0), int(1)), Kids: arr(ref(5)) }));
    store.put(4, dict({ Limits: arr(int(9), int(9)), Kids: arr(ref(6)) }));
    store.put(5, dict({ Limits: arr(int(0), int(1)), Nums: nums(0, 1) }));
    store.put(6, dict({ Limits: arr(int(9), int(9)), Nums: nums(9) }));
    const edit = await removeFromNumberTree(store, ref(1), 9);
    expect(edit.orphaned).toEqual([ref(6), ref(4)]);
    store.apply(edit);
    const tree = await readNumberTree(store, ref(1));
    expect(keys(tree)).toEqual([0, 1]);
    expect(tree.nodeCount).toBe(4);
    expect(tree.anomalies).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-010: 最後の 1 項目を外すと、根は Kids を持たず空の Nums を持つ', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Kids: arr(ref(2)) }));
    store.put(2, dict({ Limits: arr(int(4), int(4)), Nums: nums(4) }));
    const edit = await removeFromNumberTree(store, ref(1), 4);
    expect(edit.objects).toEqual([{ ref: ref(1), object: dict({ Nums: arr() }) }]);
    expect(edit.orphaned).toEqual([ref(2)]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-010: 木に無い鍵を外そうとしても何も変えない', async () => {
    const { store, root } = deepNumberTree();
    expect(await removeFromNumberTree(store, root, 400)).toEqual({ objects: [], orphaned: [] });
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-011 読んで記録が残った木には書かない', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-011: 読めなかった参照がある木には足さない', async () => {
    const { store, root } = threeLeafTree();
    store.unreadable.add(3);
    const error = await refused(insertIntoNumberTree(store, root, 30, ref(130)));
    expect(error.anomalies.map((a) => a.kind)).toEqual(['unreadable-reference']);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-011: Limits が合わない木には足さない', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Kids: arr(ref(2)) }));
    store.put(2, dict({ Limits: arr(int(10), int(19)), Nums: nums(10, 19, 25) }));
    const error = await refused(insertIntoNumberTree(store, ref(1), 30, ref(130)));
    expect(error.anomalies.map((a) => a.kind)).toEqual(['limits-mismatch']);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-011: 昇順でない木からは外さない', async () => {
    const { store, root } = flatNumberTree(3, 1, 2);
    const error = await refused(removeFromNumberTree(store, root, 1));
    expect(error.anomalies.map((a) => a.kind)).toEqual(['keys-not-ascending']);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-011: 空の辞書が根の数の木には足せる', async () => {
    const store = new ObjectStore();
    store.put(1, dict({}));
    const edit = await insertIntoNumberTree(store, ref(1), 0, ref(100));
    expect(edit.objects).toEqual([{ ref: ref(1), object: dict({ Nums: nums(0) }) }]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-011: 根でない節が Kids も Nums も持たない木には足さない', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Kids: arr(ref(2)) }));
    store.put(2, dict({ Limits: arr(int(0), int(1)) }));
    const error = await refused(insertIntoNumberTree(store, ref(1), 5, ref(105)));
    expect(error.anomalies.map((a) => a.kind)).toContain('no-kids-no-entries');
  });
});
