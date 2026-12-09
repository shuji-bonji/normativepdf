/**
 * The structural parent tree (§14.7.5.4): from a content item to the
 * structure element it belongs to, and the key the next entry takes.
 *
 * pdf-writer-mcp#41 is the reason this exists: a writer that read only the
 * root's `/Nums` replaced a 12,895-entry tree with a one-entry tree. The
 * first test of STRUCT-013 is that file's shape in miniature.
 */

import { describe, expect, it } from 'vitest';
import {
  addToParentTree,
  type CosObject,
  dictGet,
  lookupParentTree,
  ParentTreeError,
  readParentTree,
  removeFromParentTree,
} from '../src/index.js';
import {
  arr,
  deepNumberTree,
  dict,
  int,
  nums,
  ObjectStore,
  range,
  ref,
} from './helpers/key-trees.js';

const STRUCT_ROOT = 50;
const rootDict = (store: ObjectStore): CosObject => store.objects.get(STRUCT_ROOT) ?? int(-1);
const entry = (store: ObjectStore, key: string): CosObject | undefined => {
  const root = rootDict(store);
  return root.kind === 'dict' ? dictGet(root, key) : undefined;
};

/** A structure tree root over the depth-2 tree of keys 0–39. */
function deep(nextKey: CosObject | null = int(40)): ObjectStore {
  const { store } = deepNumberTree();
  store.put(
    STRUCT_ROOT,
    dict({
      Type: { kind: 'name', value: 'StructTreeRoot' },
      ParentTree: ref(1),
      ...(nextKey === null ? {} : { ParentTreeNextKey: nextKey }),
    }),
  );
  return store;
}

/** A structure tree root whose parent tree is `/Nums` in the root node. */
function flat(pairs: CosObject, extra: Record<string, CosObject> = {}): ObjectStore {
  const store = new ObjectStore();
  store.put(1, dict({ Nums: pairs }));
  store.put(STRUCT_ROOT, dict({ ParentTree: ref(1), ...extra }));
  return store;
}

describe('SPEC-NORMATIVEPDF-STRUCT-012 親ツリーから、ページと MCID、またはオブジェクトの鍵で親の要素を引く', () => {
  const store = (): ObjectStore =>
    flat(arr(int(6), arr(ref(11), ref(12)), int(7), ref(11), int(8), ref(20)), {
      ParentTreeNextKey: int(9),
    });

  it('SPEC-NORMATIVEPDF-STRUCT-012: ページの鍵と MCID から親の要素を返す', async () => {
    expect(
      await lookupParentTree(store(), ref(STRUCT_ROOT), { structParents: 6, mcid: 1 }),
    ).toEqual({
      status: 'found',
      parent: ref(12),
      anomalies: [],
    });
  });

  it('SPEC-NORMATIVEPDF-STRUCT-012: 配列が間接オブジェクトでも、MCID を添字にして親の要素を返す', async () => {
    const s = store();
    s.put(20, arr(ref(31), ref(32), ref(33)));
    expect(
      await lookupParentTree(s, ref(STRUCT_ROOT), { structParents: 8, mcid: 2 }),
    ).toMatchObject({
      status: 'found',
      parent: ref(33),
    });
  });

  it('SPEC-NORMATIVEPDF-STRUCT-012: オブジェクトの鍵から親の要素を返す', async () => {
    const s = store();
    expect(await lookupParentTree(s, ref(STRUCT_ROOT), { structParent: 7 })).toEqual({
      status: 'found',
      parent: ref(11),
      anomalies: [],
    });
    // The element behind the reference is not opened.
    expect(s.asked).not.toContain(11);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-012: 親ツリーに無い鍵は「項目が無い」を返す', async () => {
    expect(await lookupParentTree(store(), ref(STRUCT_ROOT), { structParent: 29 })).toEqual({
      status: 'no-entry',
      anomalies: [],
    });
  });

  it('SPEC-NORMATIVEPDF-STRUCT-012: MCID が配列の外なら「値の形が合わない」を返す', async () => {
    const found = await lookupParentTree(store(), ref(STRUCT_ROOT), { structParents: 6, mcid: 5 });
    expect(found.status).toBe('malformed-value');
  });

  it.each([
    ['配列を期待した鍵の値が配列でない', { structParents: 7, mcid: 0 }],
    ['オブジェクトの鍵の値が間接参照でない', { structParent: 6 }],
  ] as const)(
    'SPEC-NORMATIVEPDF-STRUCT-012: %s なら「値の形が合わない」を返す',
    async (_name, query) => {
      const s = store();
      s.put(11, dict({ S: { kind: 'name', value: 'P' } }));
      expect((await lookupParentTree(s, ref(STRUCT_ROOT), query)).status).toBe('malformed-value');
    },
  );

  it('SPEC-NORMATIVEPDF-STRUCT-012: 配列の要素が null なら「値の形が合わない」を返す', async () => {
    const s = flat(arr(int(0), arr(ref(11), { kind: 'null' })));
    expect(
      (await lookupParentTree(s, ref(STRUCT_ROOT), { structParents: 0, mcid: 1 })).status,
    ).toBe('malformed-value');
  });

  it('SPEC-NORMATIVEPDF-STRUCT-012: 構造木の根か ParentTree が無い文書では「親ツリーに届かなかった」を返す', async () => {
    const s = new ObjectStore();
    s.put(STRUCT_ROOT, dict({ Type: { kind: 'name', value: 'StructTreeRoot' } }));
    expect((await lookupParentTree(s, ref(STRUCT_ROOT), { structParent: 0 })).status).toBe(
      'not-reached',
    );
    expect((await lookupParentTree(s, ref(99), { structParent: 0 })).status).toBe('not-reached');
    expect((await readParentTree(s, ref(STRUCT_ROOT))).reached).toBe(false);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-012: Kids の形の親ツリーの形を、数として返す', async () => {
    const parent = await readParentTree(deep(), ref(STRUCT_ROOT));
    expect(parent.reached).toBe(true);
    expect(parent.nextKey).toBe(40);
    expect(parent.tree).toMatchObject({
      nodeCount: 7,
      leafCount: 4,
      depth: 2,
      least: 0,
      greatest: 39,
    });
    expect(parent.tree.entries).toHaveLength(40);
    expect(parent.anomalies).toEqual([]);
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-013 親ツリーに足す鍵は ParentTreeNextKey から払い出し、足したら 1 増やす', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-013: Kids の形の親ツリーに足すと、項目が 1 つ増え ParentTreeNextKey が 1 増える', async () => {
    const store = deep();
    const added = await addToParentTree(store, ref(STRUCT_ROOT), ref(200));
    expect(added.key).toBe(40);
    expect(added.keySource).toBe('ParentTreeNextKey');
    // The last leaf, its parent, and the structure tree root — nothing else.
    expect(added.objects.map((o) => o.ref.objectNumber).sort((a, b) => a - b)).toEqual([
      3,
      7,
      STRUCT_ROOT,
    ]);
    store.apply(added);

    const parent = await readParentTree(store, ref(STRUCT_ROOT));
    expect(parent.tree.entries).toHaveLength(41);
    expect(parent.tree.nodeCount).toBe(7);
    expect(parent.nextKey).toBe(41);
    expect(parent.anomalies).toEqual([]);
    expect(entry(store, 'ParentTree')).toEqual(ref(1));
    expect(await lookupParentTree(store, ref(STRUCT_ROOT), { structParent: 40 })).toMatchObject({
      status: 'found',
      parent: ref(200),
    });
    // Every entry that was there is still there (pdf-writer-mcp#41 lost 12,894 of 12,895).
    for (const key of range(0, 39)) {
      const found = await lookupParentTree(store, ref(STRUCT_ROOT), { structParent: key });
      expect(found).toMatchObject({ status: 'found', parent: ref(100 + key) });
    }
  });

  it('SPEC-NORMATIVEPDF-STRUCT-013: ParentTreeNextKey が無いときは最大の鍵の次を使い、そう書いて返す', async () => {
    const store = flat(nums(...range(0, 4)));
    const added = await addToParentTree(store, ref(STRUCT_ROOT), ref(200));
    expect(added.key).toBe(5);
    expect(added.keySource).toBe('greatest-key');
    store.apply(added);
    expect(entry(store, 'ParentTreeNextKey')).toEqual(int(6));
  });

  it('SPEC-NORMATIVEPDF-STRUCT-013: ParentTreeNextKey が無く項目も 0 件なら、鍵は 0', async () => {
    const added = await addToParentTree(flat(arr()), ref(STRUCT_ROOT), ref(200));
    expect(added.key).toBe(0);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-013: ParentTreeNextKey が最大の鍵以下なら書かない', async () => {
    const store = flat(nums(...range(0, 9)), { ParentTreeNextKey: int(5) });
    const error = await addToParentTree(store, ref(STRUCT_ROOT), ref(200)).catch((e) => e);
    expect(error).toBeInstanceOf(ParentTreeError);
    expect((error as ParentTreeError).anomalies.map((a) => a.kind)).toEqual([
      'next-key-not-greater',
    ]);

    // Reading the same root records it and does not throw.
    const parent = await readParentTree(store, ref(STRUCT_ROOT));
    expect(parent.anomalies.map((a) => a.kind)).toEqual(['next-key-not-greater']);
    expect(parent.tree.entries).toHaveLength(10);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-013: ParentTreeNextKey が最大の鍵と等しいときも書かない', async () => {
    const store = flat(nums(...range(0, 9)), { ParentTreeNextKey: int(9) });
    const error = await addToParentTree(store, ref(STRUCT_ROOT), ref(200)).catch((e) => e);
    expect(error).toBeInstanceOf(ParentTreeError);
    // Refused for the key, not because inserting key 9 happened to collide.
    expect((error as ParentTreeError).message).toContain('R-14.7.5.4-9');
    expect((await readParentTree(store, ref(STRUCT_ROOT))).anomalies.map((a) => a.kind)).toEqual([
      'next-key-not-greater',
    ]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-013: ParentTreeNextKey が整数でないなら書かず、読む側は記録する', async () => {
    const store = flat(nums(0, 1), { ParentTreeNextKey: { kind: 'real', value: 2.5 } });
    await expect(addToParentTree(store, ref(STRUCT_ROOT), ref(200))).rejects.toBeInstanceOf(
      ParentTreeError,
    );
    const parent = await readParentTree(store, ref(STRUCT_ROOT));
    expect(parent.anomalies.map((a) => a.kind)).toEqual(['next-key-not-integer']);
    expect(parent.nextKey).toBeNull();
  });

  it('SPEC-NORMATIVEPDF-STRUCT-013: 親ツリーに記録が残る形があれば書かない', async () => {
    const store = deep();
    store.unreadable.add(5);
    const error = await addToParentTree(store, ref(STRUCT_ROOT), ref(200)).catch((e) => e);
    expect(error).toBeInstanceOf(ParentTreeError);
    expect((error as ParentTreeError).anomalies.map((a) => a.kind)).toContain(
      'unreadable-reference',
    );
  });

  it('SPEC-NORMATIVEPDF-STRUCT-013: ParentTree が無い構造木の根には、根が Nums に 1 項目を持つ木を置く', async () => {
    const store = new ObjectStore();
    store.put(STRUCT_ROOT, dict({ Type: { kind: 'name', value: 'StructTreeRoot' } }));
    const added = await addToParentTree(store, ref(STRUCT_ROOT), ref(200));
    expect(added.key).toBe(0);
    store.apply(added);
    expect(entry(store, 'ParentTree')).toEqual(dict({ Nums: arr(int(0), ref(200)) }));
    expect(entry(store, 'ParentTreeNextKey')).toEqual(int(1));
  });

  it('SPEC-NORMATIVEPDF-STRUCT-013: 構造木の根が直接オブジェクトなら、根の新しい値を返す', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Nums: nums(0) }));
    const direct = dict({ ParentTree: ref(1), ParentTreeNextKey: int(1) });
    const added = await addToParentTree(store, direct, ref(200));
    expect(added.structTreeRoot).toEqual(dict({ ParentTree: ref(1), ParentTreeNextKey: int(2) }));
    expect(added.objects.map((o) => o.ref.objectNumber)).toEqual([1]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-013: 構造木の根が無ければ例外を投げる', async () => {
    await expect(addToParentTree(new ObjectStore(), ref(99), ref(200))).rejects.toBeInstanceOf(
      ParentTreeError,
    );
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-014 親ツリーから項目を外しても ParentTreeNextKey を減らさない', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-014: 最大の鍵の項目を外しても ParentTreeNextKey はそのまま', async () => {
    const store = flat(nums(...range(0, 9)), { ParentTreeNextKey: int(10) });
    const edit = await removeFromParentTree(store, ref(STRUCT_ROOT), 9);
    expect(edit.objects.map((o) => o.ref.objectNumber)).toEqual([1]);
    expect(edit.structTreeRoot).toBeUndefined();
    store.apply(edit);
    const parent = await readParentTree(store, ref(STRUCT_ROOT));
    expect(parent.tree.greatest).toBe(8);
    expect(parent.nextKey).toBe(10);
    expect(parent.anomalies).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-014: 親ツリーの根が構造木の根の中の直接オブジェクトなら、構造木の根を書き換え、ParentTreeNextKey は変えない', async () => {
    const store = new ObjectStore();
    store.put(
      STRUCT_ROOT,
      dict({ ParentTree: dict({ Nums: nums(0, 1) }), ParentTreeNextKey: int(2) }),
    );
    const edit = await removeFromParentTree(store, ref(STRUCT_ROOT), 1);
    expect(edit.objects).toEqual([
      {
        ref: ref(STRUCT_ROOT),
        object: dict({ ParentTree: dict({ Nums: nums(0) }), ParentTreeNextKey: int(2) }),
      },
    ]);
  });
});
