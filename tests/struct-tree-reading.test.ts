/**
 * Reading an existing structure tree downward (§14.7.2, ADR-0011 stage 2).
 *
 * Every shape `readStructTree` records occurs zero times in the corpus and in
 * S1000D Issue 4.2 (2026-12-24), so these fixtures are the only evidence the
 * detectors fire.
 */

import { describe, expect, it } from 'vitest';
import {
  indexStructTreePages,
  readStructTree,
  type StructElementNode,
  type StructTreeReading,
  structPageKey,
} from '../src/index.js';
import { arr, dict, elem, int, mcr, name, objr, ROOT, ref, tree } from './helpers/struct-trees.js';

const kinds = (reading: StructTreeReading): string[] => reading.anomalies.map((a) => a.kind);
const refs = (reading: StructTreeReading): (number | null)[] =>
  reading.elements.map((e) => e.ref?.objectNumber ?? null);
const at = (reading: StructTreeReading, index: number): StructElementNode =>
  reading.elements[index] as StructElementNode;

describe('SPEC-NORMATIVEPDF-STRUCT-017 構造木を根の K から深さ優先で読み、構造要素を出会った順の並びで返す', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-017: 親が子より先、兄弟は K の順で並ぶ', async () => {
    // A(10) -> C(12), D(13); B(11)
    const store = tree(arr(ref(10), ref(11)), {
      10: elem('Sect', { K: arr(ref(12), ref(13)) }),
      11: elem('Sect'),
      12: elem('P'),
      13: elem('P'),
    });
    const reading = await readStructTree(store, ref(ROOT));
    expect(reading.reached).toBe(true);
    expect(refs(reading)).toEqual([10, 12, 13, 11]);
    expect(reading.elements.map((e) => e.index)).toEqual([0, 1, 2, 3]);
    expect(reading.elements.map((e) => e.parent)).toEqual([null, 0, 0, null]);
    expect(reading.elements.map((e) => e.depth)).toEqual([0, 1, 1, 0]);
    expect(reading.elements.map((e) => e.structureType)).toEqual(['Sect', 'P', 'P', 'Sect']);
    // A の子孫の終わりは B の番号
    expect(at(reading, 0).end).toBe(3);
    expect(at(reading, 1).end).toBe(2);
    expect(at(reading, 3).end).toBe(4);
    expect(at(reading, 0).kids).toEqual([
      { kind: 'element', index: 1 },
      { kind: 'element', index: 2 },
    ]);
    expect(reading.anomalies).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-017: 根の K が要素 1 つの形でも読む', async () => {
    const store = tree(ref(10), { 10: elem('Document') });
    const reading = await readStructTree(store, ref(ROOT));
    expect(refs(reading)).toEqual([10]);
    expect(at(reading, 0).structureType).toBe('Document');
  });

  it('SPEC-NORMATIVEPDF-STRUCT-017: 構造木の根が無いときは要素を返さず、読めなかったと書く', async () => {
    const store = tree(null);
    const reading = await readStructTree(store, ref(999));
    expect(reading.reached).toBe(false);
    expect(reading.elements).toEqual([]);
    expect(reading.anomalies).toEqual([]);

    // 読めない根は「読めなかった参照」として区別する。渡さなかった根も例外にしない
    store.unreadable.add(ROOT);
    const unreadable = await readStructTree(store, ref(ROOT));
    expect(unreadable.reached).toBe(false);
    expect(kinds(unreadable)).toEqual(['unreadable-reference']);
    expect((await readStructTree(store, undefined)).reached).toBe(false);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-017: 5 万個の兄弟と 200 段の入れ子を、再帰を使わずに読む', async () => {
    const objects: Record<number, ReturnType<typeof elem>> = {};
    for (let i = 0; i < 200; i++) {
      objects[100 + i] = elem('Div', i < 199 ? { K: ref(101 + i) } : {});
    }
    const store = tree(arr(ref(100), ...Array.from({ length: 50_000 }, () => elem('P'))), objects);
    const reading = await readStructTree(store, ref(ROOT));
    expect(reading.elements.length).toBe(50_200);
    expect(at(reading, 199).depth).toBe(199);
    expect(at(reading, 0).end).toBe(200);
    expect(reading.anomalies).toEqual([]);
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-018 K の項目を Table 355 の 4 つの形に分け、K の順のまま返す', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-018: 整数・MCR・OBJR・子の要素が混ざった K を、順を保って分ける', async () => {
    const store = tree(ref(10), {
      10: elem('P', {
        Pg: ref(5),
        K: arr(int(3), mcr({ MCID: int(5) }), ref(12), objr({ Obj: ref(20) })),
      }),
      12: elem('Span'),
    });
    const reading = await readStructTree(store, ref(ROOT));
    const kids = at(reading, 0).kids;
    expect(kids.map((k) => k.kind)).toEqual(['mcid', 'mcid', 'element', 'object']);
    expect(kids[0]).toMatchObject({ mcid: 3, mcr: null });
    expect(kids[1]).toMatchObject({ mcid: 5 });
    expect(kids[2]).toEqual({ kind: 'element', index: 1 });
    expect(kids[3]).toMatchObject({ object: ref(20) });
    expect(reading.anomalies).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-018: Type の無い辞書は構造要素として読む', async () => {
    const store = tree(ref(10), { 10: elem('Sect', { K: elem('P') }) });
    const reading = await readStructTree(store, ref(ROOT));
    expect(reading.elements.map((e) => e.structureType)).toEqual(['Sect', 'P']);
    expect(at(reading, 1).ref).toBeNull();
    expect(at(reading, 1).parent).toBe(0);
    expect(reading.anomalies).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-018: 参照で書かれた整数と MCR も、解いてから分ける', async () => {
    const store = tree(ref(10), {
      10: elem('P', { Pg: ref(5), K: arr(ref(30), ref(31)) }),
      30: int(7),
      31: mcr({ MCID: int(8) }),
    });
    const reading = await readStructTree(store, ref(ROOT));
    expect(at(reading, 0).kids.map((k) => (k.kind === 'mcid' ? k.mcid : null))).toEqual([7, 8]);
    expect(reading.elements.length).toBe(1);
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-019 内容項目のページは、項目自身の Pg、無ければそれを持つ要素の Pg とし、祖先の Pg を当てない', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-019: MCR の Pg が、それを持つ要素の Pg より先になる', async () => {
    const store = tree(ref(10), {
      10: elem('P', { Pg: ref(5), K: mcr({ Pg: ref(7), MCID: int(0) }) }),
    });
    const reading = await readStructTree(store, ref(ROOT));
    expect(at(reading, 0).kids[0]).toMatchObject({ page: ref(7), pageFrom: 'mcr' });
    expect(at(reading, 0).page).toEqual(ref(5));
  });

  it('SPEC-NORMATIVEPDF-STRUCT-019: 整数の MCID のページは、それを持つ要素の Pg になる', async () => {
    const store = tree(ref(10), { 10: elem('P', { Pg: ref(5), K: int(2) }) });
    const reading = await readStructTree(store, ref(ROOT));
    expect(at(reading, 0).kids[0]).toMatchObject({ mcid: 2, page: ref(5), pageFrom: 'element' });
  });

  it('SPEC-NORMATIVEPDF-STRUCT-019: 要素にも項目にも Pg が無いとき、親の要素の Pg を当てない', async () => {
    const store = tree(ref(10), {
      10: elem('Sect', { Pg: ref(5), K: ref(11) }),
      11: elem('P', { K: arr(int(0), int(1), mcr({ MCID: int(2) })) }),
    });
    const reading = await readStructTree(store, ref(ROOT));
    const kids = at(reading, 1).kids;
    expect(kids.map((k) => (k.kind === 'element' ? 'x' : k.page))).toEqual([null, null, null]);
    expect(kids.map((k) => (k.kind === 'element' ? 'x' : k.pageFrom))).toEqual([null, null, null]);
    expect(at(reading, 1).page).toBeNull();
    // 項目は 3 つでも、記録は要素につき 1 件
    expect(kinds(reading)).toEqual(['mcid-without-page']);
    expect(reading.anomalies[0]).toMatchObject({ ref: ref(11), element: 1 });
  });

  it('SPEC-NORMATIVEPDF-STRUCT-019: 整数の MCID だけを持つ要素に Pg が無いことを記録する', async () => {
    const store = tree(ref(10), { 10: elem('P', { K: int(0) }) });
    const reading = await readStructTree(store, ref(ROOT));
    expect(kinds(reading)).toEqual(['mcid-without-page']);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-019: MCR だけを持つ要素で、どちらにも Pg が無いことを記録する', async () => {
    const store = tree(ref(10), { 10: elem('P', { K: mcr({ MCID: int(0) }) }) });
    const reading = await readStructTree(store, ref(ROOT));
    expect(at(reading, 0).kids[0]).toMatchObject({ page: null, pageFrom: null });
    expect(kinds(reading)).toEqual(['mcid-without-page']);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-019: Pg の無い要素でも、MCR と OBJR だけなら記録しない', async () => {
    const store = tree(ref(10), {
      10: elem('P', { K: arr(mcr({ Pg: ref(5), MCID: int(0) }), objr({ Obj: ref(20) })) }),
    });
    const reading = await readStructTree(store, ref(ROOT));
    expect(at(reading, 0).kids[1]).toMatchObject({ page: null, pageFrom: null });
    expect(reading.anomalies).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-019: Stm を持つ MCR は、Stm の参照をそのまま返す', async () => {
    const store = tree(ref(10), {
      10: elem('P', { K: mcr({ Pg: ref(5), Stm: ref(30), MCID: int(1) }) }),
    });
    const reading = await readStructTree(store, ref(ROOT));
    expect(at(reading, 0).kids[0]).toMatchObject({ page: ref(5), stream: ref(30), mcid: 1 });
    // Stm を解いていない
    expect(store.asked).not.toContain(30);
    expect(store.asked).not.toContain(5);
    expect(reading.anomalies).toEqual([]);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-019: OBJR の Pg も、それを持つ要素の Pg より先になる', async () => {
    const store = tree(ref(10), {
      10: elem('Link', {
        Pg: ref(5),
        K: arr(objr({ Pg: ref(7), Obj: ref(20) }), objr({ Obj: ref(21) })),
      }),
    });
    const reading = await readStructTree(store, ref(ROOT));
    expect(at(reading, 0).kids[0]).toMatchObject({ page: ref(7), pageFrom: 'objr' });
    expect(at(reading, 0).kids[1]).toMatchObject({ page: ref(5), pageFrom: 'element' });
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-020 構造木で読めなかった参照・2 度目の参照・深さの超過は、その先を読まずに記録する', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-020: 子の 1 つが読めない要素で、残りの子を返す', async () => {
    const store = tree(ref(10), {
      10: elem('Sect', { K: arr(ref(11), ref(12), ref(13)) }),
      11: elem('P'),
      12: elem('P'),
      13: elem('P'),
    });
    store.unreadable.add(12);
    const reading = await readStructTree(store, ref(ROOT));
    expect(refs(reading)).toEqual([10, 11, 13]);
    expect(reading.anomalies).toHaveLength(1);
    expect(reading.anomalies[0]).toMatchObject({ kind: 'unreadable-reference', ref: ref(12) });
  });

  it('SPEC-NORMATIVEPDF-STRUCT-020: 読めない K は、その要素を返したうえで記録する', async () => {
    const store = tree(ref(10), { 10: elem('Sect', { K: ref(40) }), 40: arr(int(0)) });
    store.unreadable.add(40);
    const reading = await readStructTree(store, ref(ROOT));
    expect(refs(reading)).toEqual([10]);
    expect(at(reading, 0).kids).toEqual([]);
    expect(kinds(reading)).toEqual(['unreadable-reference']);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-020: 子が祖先を指す循環で止まる', async () => {
    const store = tree(ref(10), {
      10: elem('Sect', { K: ref(11) }),
      11: elem('Sect', { K: ref(10) }),
    });
    const reading = await readStructTree(store, ref(ROOT));
    expect(refs(reading)).toEqual([10, 11]);
    expect(reading.anomalies).toHaveLength(1);
    expect(reading.anomalies[0]).toMatchObject({ kind: 'repeated-reference', ref: ref(10) });
  });

  it('SPEC-NORMATIVEPDF-STRUCT-020: 2 つの親が同じ要素を K に持つとき、その要素を 1 度だけ返す', async () => {
    const store = tree(arr(ref(10), ref(11)), {
      10: elem('Sect', { K: ref(12) }),
      11: elem('Sect', { K: ref(12) }),
      12: elem('P'),
    });
    const reading = await readStructTree(store, ref(ROOT));
    expect(refs(reading)).toEqual([10, 12, 11]);
    expect(at(reading, 1).parent).toBe(0);
    expect(at(reading, 2).kids).toEqual([]);
    expect(reading.anomalies).toHaveLength(1);
    expect(reading.anomalies[0]).toMatchObject({
      kind: 'repeated-reference',
      ref: ref(12),
      element: 2,
    });
  });

  it('SPEC-NORMATIVEPDF-STRUCT-020: 深さが 256 を超える枝は、その先を読まない', async () => {
    const objects: Record<number, ReturnType<typeof elem>> = {};
    for (let i = 0; i < 300; i++) {
      objects[100 + i] = elem('Div', i < 299 ? { K: ref(101 + i) } : {});
    }
    const reading = await readStructTree(tree(ref(100), objects), ref(ROOT));
    // 深さ 0〜256 の 257 個
    expect(reading.elements.length).toBe(257);
    expect(at(reading, 256).depth).toBe(256);
    expect(kinds(reading)).toEqual(['depth-exceeded']);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-020: 未定義の参照の項目は、項目が無いこととして扱い、記録しない', async () => {
    const store = tree(ref(10), { 10: elem('Sect', { K: arr(ref(77), ref(11)) }), 11: elem('P') });
    const reading = await readStructTree(store, ref(ROOT));
    expect(refs(reading)).toEqual([10, 11]);
    expect(reading.anomalies).toEqual([]);
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-021 構造木の形が Table 354・355・357・358 に合わないことを記録し、補わない', () => {
  it('SPEC-NORMATIVEPDF-STRUCT-021: S の無い要素は、構造型を「無い」として返し、子を読み続ける', async () => {
    const store = tree(ref(10), { 10: elem(null, { K: ref(11) }), 11: elem('P') });
    const reading = await readStructTree(store, ref(ROOT));
    expect(reading.elements.map((e) => e.structureType)).toEqual([null, 'P']);
    expect(kinds(reading)).toEqual(['structure-type']);
    expect(reading.anomalies[0]).toMatchObject({ ref: ref(10), element: 0 });
  });

  it('SPEC-NORMATIVEPDF-STRUCT-021: 根の K にある整数は要素にせず、記録する', async () => {
    const store = tree(arr(ref(4), int(7), mcr({ MCID: int(0) })), { 4: elem('Document') });
    const reading = await readStructTree(store, ref(ROOT));
    expect(refs(reading)).toEqual([4]);
    expect(kinds(reading)).toEqual(['root-kid-not-element', 'root-kid-not-element']);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-021: MCID の無い MCR は、MCID を「無い」として返す', async () => {
    const store = tree(ref(10), { 10: elem('P', { K: mcr({ Pg: ref(5) }) }) });
    const reading = await readStructTree(store, ref(ROOT));
    expect(at(reading, 0).kids[0]).toMatchObject({ kind: 'mcid', mcid: null, page: ref(5) });
    expect(kinds(reading)).toEqual(['mcr-mcid']);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-021: 直接オブジェクトの Pg はページにせず、記録する', async () => {
    const store = tree(ref(10), {
      10: elem('P', { Pg: dict({ Type: name('Page') }), K: int(0) }),
    });
    const reading = await readStructTree(store, ref(ROOT));
    expect(at(reading, 0).page).toBeNull();
    expect(at(reading, 0).kids[0]).toMatchObject({ mcid: 0, page: null, pageFrom: null });
    // /Pg はある（形が違う）ので、「/Pg が無い」とは記録しない
    expect(kinds(reading)).toEqual(['pg-not-indirect']);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-021: Type が StructElem でない辞書は、記録して構造要素として読み続ける', async () => {
    const store = tree(ref(10), {
      10: elem('Sect', { Type: name('Foo'), K: ref(11) }),
      11: elem('P', { Type: name('StructElem') }),
    });
    const reading = await readStructTree(store, ref(ROOT));
    expect(refs(reading)).toEqual([10, 11]);
    expect(kinds(reading)).toEqual(['element-type']);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-021: 整数でも辞書でもない K の項目と、Obj が参照でない OBJR を記録する', async () => {
    const store = tree(ref(10), {
      10: elem('P', { Pg: ref(5), K: arr(name('Oops'), objr({ Obj: int(3) }), int(1)) }),
    });
    const reading = await readStructTree(store, ref(ROOT));
    expect(kinds(reading)).toEqual(['kid-type', 'objr-obj']);
    const kids = at(reading, 0).kids;
    expect(kids.map((k) => k.kind)).toEqual(['object', 'mcid']);
    expect(kids[0]).toMatchObject({ object: null });
  });
});

describe('SPEC-NORMATIVEPDF-STRUCT-022 読んだ構造木から、要素ごとの子孫のページと、ページごとの要素を引く', () => {
  // A(10) -> B(11: page 5), C(12: page 7)
  const twoPages = () =>
    tree(ref(10), {
      10: elem('Sect', { K: arr(ref(11), ref(12)) }),
      11: elem('P', { Pg: ref(5), K: arr(int(0), int(1)) }),
      12: elem('P', { Pg: ref(7), K: int(0) }),
    });

  it('SPEC-NORMATIVEPDF-STRUCT-022: 親の要素は、子孫が載る全ページを持つ', async () => {
    const store = twoPages();
    const reading = await readStructTree(store, ref(ROOT));
    const asked = store.asked.length;
    const index = indexStructTreePages(reading);
    expect(index.byElement).toEqual([[ref(5), ref(7)], [ref(5)], [ref(7)]]);
    // resolve を呼ばない
    expect(store.asked.length).toBe(asked);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-022: ページから、そのページの内容項目を持つ要素を引く', async () => {
    const index = indexStructTreePages(await readStructTree(twoPages(), ref(ROOT)));
    expect(index.byPage.get(structPageKey(ref(7)))).toEqual([2]);
    expect(index.byPage.get(structPageKey(ref(5)))).toEqual([1]);
    expect([...index.byPage.keys()].sort()).toEqual(['5 0', '7 0']);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-022: ページの無い内容項目は索引に入れない', async () => {
    const store = tree(ref(10), { 10: elem('P', { K: int(0) }) });
    const index = indexStructTreePages(await readStructTree(store, ref(ROOT)));
    expect(index.byElement).toEqual([[]]);
    expect(index.byPage.size).toBe(0);
  });

  it('SPEC-NORMATIVEPDF-STRUCT-022: 自分の内容と子孫の内容が混ざるとき、最初に現れた順で重複なく並べる', async () => {
    // A: MCR(page 7), B(page 5, MCR page 7), 整数(page 9), C(page 5)
    const store = tree(ref(10), {
      10: elem('Sect', {
        Pg: ref(9),
        K: arr(mcr({ Pg: ref(7), MCID: int(0) }), ref(11), int(4), ref(12)),
      }),
      11: elem('P', { Pg: ref(5), K: arr(int(0), mcr({ Pg: ref(7), MCID: int(1) })) }),
      12: elem('P', { Pg: ref(5), K: int(1) }),
    });
    const index = indexStructTreePages(await readStructTree(store, ref(ROOT)));
    expect(index.byElement[0]).toEqual([ref(7), ref(5), ref(9)]);
    expect(index.byElement[1]).toEqual([ref(5), ref(7)]);
    // ページごとの要素は、深さ優先の順
    expect(index.byPage.get('7 0')).toEqual([0, 1]);
    expect(index.byPage.get('5 0')).toEqual([1, 2]);
    expect(index.byPage.get('9 0')).toEqual([0]);
  });
});
