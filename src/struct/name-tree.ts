/**
 * Name trees (ISO 32000-2 §7.9.6, Table 36): string keys, pairs in `/Names`.
 *
 * **Keys are bytes.** R-7.9.6-12: "keys shall be compared for equality on a
 * simple byte-by-byte basis", and R-7.9.6-11 allows any encoding "as long as
 * it is self-consistent" — so a key is the byte sequence of the string object
 * and is never decoded here. `(A)` and `<41>` are one key; a PDFDocEncoding
 * key and a UTF-16BE key spelling the same word are two.
 *
 * **The order is byte order.** §7.9.6 asks for keys "sorted lexically in
 * ascending order" (R-7.9.6-9) and adds that "shorter keys shall appear before
 * longer ones beginning with the same byte sequence" (R-7.9.6-10). It does not
 * define "lexically" beyond that; with equality defined on bytes and any
 * encoding allowed, the reading that needs nothing the clause does not give is
 * unsigned byte-wise comparison. Sorting decoded text instead — what a
 * JavaScript `sort()` over strings does — puts a UTF-16BE key (first byte
 * `FE`) in a different place from where its bytes put it.
 *
 * 🔴 **qpdf reads the order differently, and it matters when encodings are
 * mixed.** qpdf 11.9.0 compares name-tree keys after decoding them to
 * Unicode. Measured 2026-12-09 on "Isartor test suite manual.pdf", whose
 * `/EmbeddedFiles` holds one UTF-16BE key: inserting an ASCII key in byte
 * order (`61…` before `FE FF…`) left a tree this library reads without a
 * record, in which pikepdf's `key in NameTree` answered false for **both**
 * keys; inserting the same name encoded as UTF-16BE was found by both. The
 * clause that covers this is R-7.9.6-11 — any encoding "as long as it is
 * self-consistent". Keys are opaque bytes here, so that consistency cannot be
 * checked in this file.
 *
 * **Since 0.12.0 a caller can pass the order.** Encodings cannot always be
 * made to agree — a file name outside PDFDocEncoding has to be UTF-16BE or
 * UTF-8 while an ASCII one beside it is not — and PDFium orders decoded text
 * as qpdf does. Every function here takes `options.compareKeys`;
 * {@link compareNameTreeKeysAsText} is the decoded-text order. The default
 * stays byte order, and equality stays byte equality whatever is passed.
 */

import type { CosObject } from '../cos/types.js';
import { decodeTextString } from '../text/text-string.js';
import {
  insertIntoTree,
  type KeyKind,
  type KeyTree,
  lookupTree,
  readTree,
  removeFromTree,
  type TreeAnomaly,
  type TreeEdit,
  type TreeLookup,
  type TreeResolver,
} from './tree-walk.js';

/** What {@link readNameTree} found: every pair of a §7.9.6 tree, keyed by the bytes of the string. */
export type NameTree = KeyTree<Uint8Array>;

/**
 * Raised instead of writing to a name tree that departs from §7.9.6, or when
 * the key to add is already there.
 */
export class NameTreeError extends Error {
  /** What the read recorded. Empty when the refusal is about the key itself. */
  readonly anomalies: readonly TreeAnomaly[];

  constructor(message: string, anomalies: readonly TreeAnomaly[]) {
    super(message);
    this.name = 'NameTreeError';
    this.anomalies = anomalies;
  }
}

/**
 * The order §7.9.6 gives name-tree keys: byte by byte as unsigned values, and
 * the shorter first when one key begins the other (R-7.9.6-10).
 */
export function compareNameTreeKeys(a: Uint8Array, b: Uint8Array): number {
  const shared = Math.min(a.length, b.length);
  for (let i = 0; i < shared; i += 1) {
    const difference = (a[i] as number) - (b[i] as number);
    if (difference !== 0) return difference;
  }
  return a.length - b.length;
}

/**
 * An order for name-tree keys that reads them as text strings (§7.9.2.2.1):
 * each key is decoded — PDFDocEncoding without a byte order mark, UTF-16BE
 * after `FE FF`, UTF-8 after `EF BB BF` — and the results are compared by
 * Unicode code point, the shorter first when one begins the other.
 *
 * Pass it as `compareKeys` to read or edit a tree the way qpdf and PDFium
 * order it. §7.9.6 does not say that name-tree keys are text strings
 * (R-7.9.6-11 leaves the encoding open), so nothing in this library decodes a
 * key unless this function is passed.
 *
 * Returns 0 for two keys whose bytes differ and whose text is the same —
 * `(A)` and `<FEFF0041>`. The name-tree functions still treat those as two
 * keys (R-7.9.6-12) and put them in byte order.
 *
 * Code point order is the order of UTF-8 bytes. It differs from comparing
 * JavaScript strings (UTF-16 code units) only between U+E000–U+FFFF and the
 * characters outside the BMP.
 */
export function compareNameTreeKeysAsText(a: Uint8Array, b: Uint8Array): number {
  const left = Array.from(decodeTextString(a), (character) => character.codePointAt(0) as number);
  const right = Array.from(decodeTextString(b), (character) => character.codePointAt(0) as number);
  const shared = Math.min(left.length, right.length);
  for (let i = 0; i < shared; i += 1) {
    const difference = (left[i] as number) - (right[i] as number);
    if (difference !== 0) return difference;
  }
  return left.length - right.length;
}

/** What the name-tree functions accept besides the tree and the key. */
export interface NameTreeOptions {
  /**
   * The order of keys: negative when `a` comes first, positive when `b` does.
   * Decides what counts as ascending, which node `/Limits` admits a key into,
   * and where a new pair goes. Defaults to {@link compareNameTreeKeys} (bytes).
   *
   * Equality is not decided here: two keys are the same key only when their
   * bytes are (R-7.9.6-12). Keys this function calls equal are kept in byte
   * order.
   */
  readonly compareKeys?: (a: Uint8Array, b: Uint8Array) => number;
}

const hex = (bytes: Uint8Array): string =>
  `<${[...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')}>`;

const NAME_KEYS: KeyKind<Uint8Array> = {
  entriesKey: 'Names',
  treeName: 'name tree',
  fromCos: (object) => (object.kind === 'string' ? object.bytes : undefined),
  // The written form does not take part in the key; literal is what the
  // serializer escapes as needed (§7.3.4.2).
  toCos: (key) => ({ kind: 'string', bytes: key, form: 'literal' }),
  compare: compareNameTreeKeys,
  show: hex,
  fail: (message, anomalies) => new NameTreeError(message, anomalies),
};

/**
 * The key kind for one call. With no `compareKeys` it is the byte order. With
 * one, that order decides and byte order breaks its ties — so the result is 0
 * exactly when the bytes are the same, which is what R-7.9.6-12 calls equal.
 */
function keysFor(options: NameTreeOptions | undefined): KeyKind<Uint8Array> {
  const given = options?.compareKeys;
  if (given === undefined) return NAME_KEYS;
  return {
    ...NAME_KEYS,
    compare: (a, b) => {
      const order = given(a, b);
      // NaN is no answer; treat it as a tie.
      return order < 0 || order > 0 ? order : compareNameTreeKeys(a, b);
    },
  };
}

/**
 * Read every node and every pair of a name tree, whichever form its root
 * takes (`/Names` or `/Kids`). Keys are the bytes of the string objects;
 * values come back as the tree holds them. Never throws for what the file
 * contains: what Table 36 does not allow is listed in `anomalies`.
 *
 * `options.compareKeys` changes which order counts as ascending — and so what
 * is recorded about order, overlap and `/Limits`. Without it, byte order.
 */
export async function readNameTree(
  reader: TreeResolver,
  root: CosObject,
  options?: NameTreeOptions,
): Promise<NameTree> {
  return readTree(reader, keysFor(options), root);
}

/**
 * Find one key by its bytes, descending only into nodes whose `/Limits` admits
 * it (Table 36). Whether `/Limits` admits a key is decided in the order
 * `options.compareKeys` gives — byte order without it.
 */
export async function lookupNameTree(
  reader: TreeResolver,
  root: CosObject,
  key: Uint8Array,
  options?: NameTreeOptions,
): Promise<TreeLookup> {
  return lookupTree(reader, keysFor(options), root, key);
}

/**
 * The objects to replace so the tree also holds `key`. Leaves are not split;
 * `/Limits` is widened up to, and not including, the root. The place of the
 * new pair is decided in the order `options.compareKeys` gives.
 *
 * @throws NameTreeError when the tree departs from §7.9.6 or already holds the key.
 */
export async function insertIntoNameTree(
  reader: TreeResolver,
  root: CosObject,
  key: Uint8Array,
  value: CosObject,
  options?: NameTreeOptions,
): Promise<TreeEdit> {
  return insertIntoTree(reader, keysFor(options), root, key, value);
}

/**
 * The objects to replace so the tree no longer holds `key`. Nothing to
 * replace when it never did.
 *
 * @throws NameTreeError when the tree departs from §7.9.6.
 */
export async function removeFromNameTree(
  reader: TreeResolver,
  root: CosObject,
  key: Uint8Array,
  options?: NameTreeOptions,
): Promise<TreeEdit> {
  return removeFromTree(reader, keysFor(options), root, key);
}
