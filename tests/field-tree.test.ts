/**
 * Inheritable entries of form fields (§12.7.4.1, Table 226 / 230 / 234).
 *
 * Each `it` is one Scenario of `openspec/specs/doc/spec.md` (DOC-005, DOC-006),
 * named after it, plus a few cases the scenarios imply.
 */

import { describe, expect, it } from 'vitest';
import { type CosObject, inheritedFieldAttribute } from '../src/index.js';
import { arr, dict, ObjectStore, ref, str } from './helpers/key-trees.js';

const name = (value: string): CosObject => ({ kind: 'name', value });

describe('SPEC-NORMATIVEPDF-DOC-005 フォームのフィールドの継承できる項目を、/Parent を上に辿って引く', () => {
  it('SPEC-NORMATIVEPDF-DOC-005: 親だけが持つ V を引く', async () => {
    const store = new ObjectStore();
    const field = dict({ FT: name('Btn'), V: name('1'), Kids: arr(ref(2)) });
    store.put(1, field);
    const widget = dict({ Subtype: name('Widget'), Parent: ref(1), AS: name('1') });
    store.put(2, widget);
    const found = await inheritedFieldAttribute(store, widget, 'V');
    expect(found.value).toEqual(name('1'));
    expect(found.holder).toBe(field);
    expect(found.stops).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-DOC-005: 継承しない鍵は祖先から取らない', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ FT: name('Tx'), TU: str('Name') }));
    const child = dict({ Parent: ref(1) });
    const found = await inheritedFieldAttribute(store, child, 'TU');
    expect(found.value).toBeUndefined();
    expect(found.holder).toBeUndefined();
    // The ancestor was not even read for a key that is not inheritable.
    expect(store.asked).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-DOC-005: 選択フィールドの Opt は祖先から取らない', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ FT: name('Ch'), Opt: arr(str('a'), str('b')) }));
    const terminal = dict({ Parent: ref(1) });
    const found = await inheritedFieldAttribute(store, terminal, 'Opt');
    expect(found.value).toBeUndefined();
  });

  it('SPEC-NORMATIVEPDF-DOC-005: ボタンのフィールドの Opt は祖先から取る', async () => {
    const store = new ObjectStore();
    const opt = arr(str('red'), str('blue'));
    const ancestor = dict({ FT: name('Btn'), Opt: opt });
    store.put(1, ancestor);
    const terminal = dict({ Parent: ref(1) });
    const found = await inheritedFieldAttribute(store, terminal, 'Opt');
    expect(found.value).toEqual(opt);
    expect(found.holder).toBe(ancestor);
  });

  it('SPEC-NORMATIVEPDF-DOC-005: 自分の値があれば祖先より先に返し、合成しない', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ Ff: { kind: 'integer', value: 49152 } }));
    const own = { kind: 'integer', value: 0 } as const;
    const child = dict({ Parent: ref(1), Ff: own });
    const found = await inheritedFieldAttribute(store, child, 'Ff');
    expect(found.value).toEqual(own);
    expect(found.holder).toBe(child);
  });

  it('SPEC-NORMATIVEPDF-DOC-005: 2 段上の祖先の FT を取る', async () => {
    const store = new ObjectStore();
    store.put(1, dict({ FT: name('Tx') }));
    store.put(2, dict({ Parent: ref(1), T: str('b') }));
    const widget = dict({ Parent: ref(2) });
    const found = await inheritedFieldAttribute(store, widget, 'FT');
    expect(found.value).toEqual(name('Tx'));
  });
});

describe('SPEC-NORMATIVEPDF-DOC-006 /Parent を辿れないときは、その先を辿らずに記録し、例外を投げない', () => {
  it('SPEC-NORMATIVEPDF-DOC-006: 読めない親で止まる', async () => {
    const store = new ObjectStore();
    store.unreadable.add(1);
    const widget = dict({ Parent: ref(1) });
    const found = await inheritedFieldAttribute(store, widget, 'V');
    expect(found.value).toBeUndefined();
    expect(found.stops).toEqual([{ kind: 'unreadable-parent', ref: ref(1) }]);
  });

  it('SPEC-NORMATIVEPDF-DOC-006: 親が子を指す循環で止まる', async () => {
    const store = new ObjectStore();
    const a = dict({ Parent: ref(2) });
    store.put(1, a);
    store.put(2, dict({ Parent: ref(1) }));
    const found = await inheritedFieldAttribute(store, a, 'V');
    expect(found.value).toBeUndefined();
    expect(found.stops).toEqual([{ kind: 'repeated-reference', ref: ref(2) }]);
  });

  it('SPEC-NORMATIVEPDF-DOC-006: 深さが 256 を超える鎖で止まる', async () => {
    const store = new ObjectStore();
    for (let n = 1; n <= 300; n += 1) store.put(n, dict({ Parent: ref(n + 1) }));
    store.put(301, dict({ V: name('far') }));
    const found = await inheritedFieldAttribute(store, dict({ Parent: ref(1) }), 'V');
    expect(found.value).toBeUndefined();
    expect(found.stops).toEqual([{ kind: 'depth-exceeded', ref: ref(257) }]);
    expect(store.asked).not.toContain(257);
  });

  it('SPEC-NORMATIVEPDF-DOC-006: 未定義の参照の親は、親が無いこととして記録しない', async () => {
    const store = new ObjectStore();
    const found = await inheritedFieldAttribute(store, dict({ Parent: ref(9) }), 'V');
    expect(found.value).toBeUndefined();
    expect(found.stops).toEqual([]);
  });
});
