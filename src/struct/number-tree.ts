/**
 * Number trees (ISO 32000-2 §7.9.7, Table 37): integer keys in ascending
 * numerical order, pairs in `/Nums`.
 *
 * The walk, the records it keeps and the rules for writing are in
 * `tree-walk.ts`, shared with name trees — §7.9.7 defines a number tree as a
 * name tree with a different key.
 */

import type { CosObject } from '../cos/types.js';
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

/** What {@link readNumberTree} found: every pair of a §7.9.7 tree, and where it departs from Table 37. */
export type NumberTree = KeyTree<number>;

/**
 * Raised instead of writing to a number tree that departs from §7.9.7, or
 * when the key to add is already there.
 */
export class NumberTreeError extends Error {
  /** What the read recorded. Empty when the refusal is about the key itself. */
  readonly anomalies: readonly TreeAnomaly[];

  constructor(message: string, anomalies: readonly TreeAnomaly[]) {
    super(message);
    this.name = 'NumberTreeError';
    this.anomalies = anomalies;
  }
}

const NUMBER_KEYS: KeyKind<number> = {
  entriesKey: 'Nums',
  treeName: 'number tree',
  // R-7.9.7-1: "its keys shall be integers". A real is not one (R-7.3.3-6).
  fromCos: (object) => (object.kind === 'integer' ? object.value : undefined),
  toCos: (key) => ({ kind: 'integer', value: key }),
  compare: (a, b) => a - b,
  show: (key) => String(key),
  fail: (message, anomalies) => new NumberTreeError(message, anomalies),
};

const requireInteger = (key: number): void => {
  if (!Number.isSafeInteger(key)) {
    throw new RangeError(`a number tree key shall be an integer (R-7.9.7-1); got ${key}`);
  }
};

/**
 * Read every node and every pair of a number tree, whichever form its root
 * takes (`/Nums` or `/Kids`). Values come back as the tree holds them;
 * references are not followed. Never throws for what the file contains: what
 * Table 37 does not allow is listed in `anomalies`.
 */
export async function readNumberTree(reader: TreeResolver, root: CosObject): Promise<NumberTree> {
  return readTree(reader, NUMBER_KEYS, root);
}

/** Find one key, descending only into nodes whose `/Limits` admits it (Table 37). */
export async function lookupNumberTree(
  reader: TreeResolver,
  root: CosObject,
  key: number,
): Promise<TreeLookup> {
  requireInteger(key);
  return lookupTree(reader, NUMBER_KEYS, root, key);
}

/**
 * The objects to replace so the tree also holds `key`. Leaves are not split;
 * `/Limits` is widened up to, and not including, the root.
 *
 * @throws NumberTreeError when the tree departs from §7.9.7 or already holds the key.
 */
export async function insertIntoNumberTree(
  reader: TreeResolver,
  root: CosObject,
  key: number,
  value: CosObject,
): Promise<TreeEdit> {
  requireInteger(key);
  return insertIntoTree(reader, NUMBER_KEYS, root, key, value);
}

/**
 * The objects to replace so the tree no longer holds `key`. Nothing to
 * replace when it never did.
 *
 * @throws NumberTreeError when the tree departs from §7.9.7.
 */
export async function removeFromNumberTree(
  reader: TreeResolver,
  root: CosObject,
  key: number,
): Promise<TreeEdit> {
  requireInteger(key);
  return removeFromTree(reader, NUMBER_KEYS, root, key);
}
