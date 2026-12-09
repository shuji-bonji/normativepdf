/**
 * Number-tree and name-tree fixtures (§7.9.6, §7.9.7), held as objects in a
 * store rather than as file bytes.
 *
 * **Why a store and not a file.** The functions under test take something
 * that resolves references and nothing else, so the smallest honest input is
 * a map from object number to object. It also lets a fixture say two things a
 * file cannot say cheaply: "resolving this object throws" (an undecodable
 * object stream, without building one) and "these objects were asked for"
 * (what a lookup must not load). `tests/number-tree.test.ts` writes one tree
 * through `PdfDocumentEditor` and reads the saved bytes back, so the path
 * through a real file is covered there.
 *
 * **Why these are needed at all.** Counted over 2,917 corpus files and S1000D
 * Issue 4.2 (2026-12-09): no parent tree in the corpus has `/Kids`, and
 * unreadable references, cycles, `/Limits` mismatches, unsorted keys and
 * overlapping ranges occur zero times. The corpus can show a change broke
 * nothing; it can never show one of these detectors fires.
 */

import type { CosDict, CosObject, CosRef } from '../../src/index.js';
import type { TreeResolver } from '../../src/struct/tree-walk.js';

export const int = (value: number): CosObject => ({ kind: 'integer', value });
export const ref = (objectNumber: number): CosRef => ({
  kind: 'ref',
  objectNumber,
  generationNumber: 0,
});
export const arr = (...items: CosObject[]): CosObject => ({ kind: 'array', items });
export const dict = (entries: Record<string, CosObject>): CosDict => ({
  kind: 'dict',
  entries: new Map(Object.entries(entries)),
});
export const bytes = (...values: number[]): Uint8Array => Uint8Array.from(values);
export const ascii = (text: string): Uint8Array => new TextEncoder().encode(text);
export const str = (
  value: string | Uint8Array,
  form: 'literal' | 'hex' = 'literal',
): CosObject => ({
  kind: 'string',
  bytes: typeof value === 'string' ? ascii(value) : value,
  form,
});
/** `[k1 v1 k2 v2 …]` with integer keys; the value of key k is a reference to object 100 + k. */
export const nums = (...keys: number[]): CosObject =>
  arr(...keys.flatMap((key) => [int(key), ref(100 + key)]));
export const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Objects by number, with a record of what was asked for and a way to make one unreadable. */
export class ObjectStore implements TreeResolver {
  readonly objects = new Map<number, CosObject>();
  /** Object numbers whose `resolve` throws. */
  readonly unreadable = new Set<number>();
  /** Every object number `resolve` was asked for, in order. */
  readonly asked: number[] = [];

  put(objectNumber: number, object: CosObject): CosRef {
    this.objects.set(objectNumber, object);
    return ref(objectNumber);
  }

  async resolve(value: CosObject): Promise<CosObject> {
    if (value.kind !== 'ref') return value;
    this.asked.push(value.objectNumber);
    if (this.unreadable.has(value.objectNumber)) {
      throw new Error(`object ${value.objectNumber} cannot be decoded`);
    }
    // R-7.3.10-13: a reference to an undefined object is the null object.
    return this.objects.get(value.objectNumber) ?? { kind: 'null' };
  }

  /** Write what an edit returned, the way a caller would with `editor.set`. */
  apply(edit: { readonly objects: readonly { ref: CosRef; object: CosObject }[] }): void {
    for (const { ref: target, object } of edit.objects) {
      this.objects.set(target.objectNumber, object);
    }
  }
}

/**
 * Keys 0–39 in four leaves under two intermediate nodes — the shape of the
 * parent tree in S1000D Issue 4.2 (429 nodes, depth 2), small enough to read.
 *
 * ```
 * 1 root          /Kids [2 3]
 * 2 intermediate  /Limits [0 19]   /Kids [4 5]
 * 3 intermediate  /Limits [20 39]  /Kids [6 7]
 * 4 leaf 0–9   5 leaf 10–19   6 leaf 20–29   7 leaf 30–39
 * ```
 */
export function deepNumberTree(): { store: ObjectStore; root: CosRef } {
  const store = new ObjectStore();
  store.put(1, dict({ Kids: arr(ref(2), ref(3)) }));
  store.put(2, dict({ Limits: arr(int(0), int(19)), Kids: arr(ref(4), ref(5)) }));
  store.put(3, dict({ Limits: arr(int(20), int(39)), Kids: arr(ref(6), ref(7)) }));
  store.put(4, dict({ Limits: arr(int(0), int(9)), Nums: nums(...range(0, 9)) }));
  store.put(5, dict({ Limits: arr(int(10), int(19)), Nums: nums(...range(10, 19)) }));
  store.put(6, dict({ Limits: arr(int(20), int(29)), Nums: nums(...range(20, 29)) }));
  store.put(7, dict({ Limits: arr(int(30), int(39)), Nums: nums(...range(30, 39)) }));
  return { store, root: ref(1) };
}

/** Three leaves directly under the root: keys 0–2, 10–12, 20–22. */
export function threeLeafTree(): { store: ObjectStore; root: CosRef } {
  const store = new ObjectStore();
  store.put(1, dict({ Kids: arr(ref(2), ref(3), ref(4)) }));
  store.put(2, dict({ Limits: arr(int(0), int(2)), Nums: nums(0, 1, 2) }));
  store.put(3, dict({ Limits: arr(int(10), int(12)), Nums: nums(10, 11, 12) }));
  store.put(4, dict({ Limits: arr(int(20), int(22)), Nums: nums(20, 21, 22) }));
  return { store, root: ref(1) };
}

/** A root that holds the pairs itself. */
export function flatNumberTree(...keys: number[]): { store: ObjectStore; root: CosRef } {
  const store = new ObjectStore();
  store.put(1, dict({ Nums: nums(...keys) }));
  return { store, root: ref(1) };
}
