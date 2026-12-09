/**
 * The structural parent tree (ISO 32000-2 §14.7.5.4): the number tree under
 * `/ParentTree` of the structure tree root, through which a content item finds
 * the structure element it belongs to.
 *
 * - A page or other content stream carries `/StructParents`; the tree's value
 *   under that key is an array, and "the sequence's marked-content identifier
 *   as a zero-based index into the array" gives the parent (R-14.7.5.4-8).
 * - An annotation or XObject that is a content item in its own right carries
 *   `/StructParent`; the value under that key "shall be an indirect reference
 *   to the parent structure element" (R-14.7.5.4-6).
 *
 * **What is answered is what was asked.** A lookup returns the reference the
 * tree holds and does not open the element behind it, nor compare it with
 * what walking the structure tree downward would give. Whether the two agree
 * is a verdict, and verdicts are pdf-verify-mcp's (ADR-0011 decision 4).
 *
 * **`/ParentTreeNextKey` is optional** (Table 354) and absent from 152 of the
 * 591 corpus files that have a structure tree root (2026-12-09). R-14.7.5.4-10
 * says the next entry "shall" take its value as key, and says nothing for a
 * file without one; the greatest key plus one is used there, and the result
 * says so. A value that is present and *not* greater than every key
 * (R-14.7.5.4-9) is a different matter: using it would collide, and deriving
 * another would be repairing the file behind the caller's back — so that is
 * refused. It occurs zero times in the corpus.
 */

import type { CosDict, CosObject, CosRef } from '../cos/types.js';
import { COS_NULL, dictGet, dictGetRaw } from '../cos/types.js';
import {
  insertIntoNumberTree,
  lookupNumberTree,
  type NumberTree,
  NumberTreeError,
  readNumberTree,
  removeFromNumberTree,
} from './number-tree.js';
import {
  TREE_ANOMALY_KINDS,
  type TreeAnomaly,
  type TreeAnomalyKind,
  type TreeResolver,
  tryResolve,
} from './tree-walk.js';

/** One of {@link PARENT_TREE_ANOMALY_KINDS}: the number tree's kinds and two of the parent tree's own. */
export type ParentTreeAnomalyKind =
  | TreeAnomalyKind
  /** `/ParentTreeNextKey` is present and not an integer (Table 354). */
  | 'next-key-not-integer'
  /** `/ParentTreeNextKey` is not greater than every key in use (R-14.7.5.4-9). */
  | 'next-key-not-greater';

/** Everything reading a parent tree can record. */
export const PARENT_TREE_ANOMALY_KINDS: readonly ParentTreeAnomalyKind[] = [
  ...TREE_ANOMALY_KINDS,
  'next-key-not-integer',
  'next-key-not-greater',
];

/** One thing about the parent tree that §7.9.7 or §14.7.5.4 does not allow. */
export interface ParentTreeAnomaly {
  readonly kind: ParentTreeAnomalyKind;
  readonly ref: CosRef | null;
  readonly message: string;
}

/** What {@link readParentTree} found. */
export interface ParentTree {
  /** False when there is no structure tree root, or it has no `/ParentTree`. */
  readonly reached: boolean;
  /** The number tree under `/ParentTree`. Empty when not reached. */
  readonly tree: NumberTree;
  /** `/ParentTreeNextKey` when it is an integer; null when absent or not one. */
  readonly nextKey: number | null;
  readonly anomalies: readonly ParentTreeAnomaly[];
}

/** Which content item to find the parent of (Table 359). */
export type ParentTreeQuery =
  | { readonly structParents: number; readonly mcid: number }
  | { readonly structParent: number };

/** What {@link lookupParentTree} found. */
export type ParentLookup =
  | {
      readonly status: 'found';
      /** The reference the tree holds. The element behind it has not been read. */
      readonly parent: CosRef;
      readonly anomalies: readonly TreeAnomaly[];
    }
  /** The tree has no entry under that key. */
  | { readonly status: 'no-entry'; readonly anomalies: readonly TreeAnomaly[] }
  /** There is an entry, and it is not what §14.7.5.4 says the value shall be. */
  | {
      readonly status: 'malformed-value';
      readonly reason: string;
      readonly anomalies: readonly TreeAnomaly[];
    }
  /** No structure tree root, or no `/ParentTree` in it. */
  | { readonly status: 'not-reached'; readonly anomalies: readonly TreeAnomaly[] };

/** What to write so the parent tree holds a change. Nothing has been written. */
export interface ParentTreeEdit {
  readonly objects: readonly { readonly ref: CosRef; readonly object: CosObject }[];
  /** The structure tree root's new value, present only when it is a direct object. */
  readonly structTreeRoot?: CosDict;
  readonly orphaned: readonly CosRef[];
}

/** {@link ParentTreeEdit} for an added entry, with the key it was given. */
export interface ParentTreeAddition extends ParentTreeEdit {
  readonly key: number;
  /**
   * Where the key came from: the file's `/ParentTreeNextKey` (R-14.7.5.4-10),
   * or the greatest key plus one because the file has none.
   */
  readonly keySource: 'ParentTreeNextKey' | 'greatest-key';
}

/** Raised instead of writing to a parent tree that departs from §7.9.7 or §14.7.5.4. */
export class ParentTreeError extends Error {
  readonly anomalies: readonly ParentTreeAnomaly[];

  constructor(message: string, anomalies: readonly ParentTreeAnomaly[]) {
    super(message);
    this.name = 'ParentTreeError';
    this.anomalies = anomalies;
  }
}

const EMPTY_TREE: NumberTree = {
  reached: false,
  entries: [],
  nodeCount: 0,
  leafCount: 0,
  depth: 0,
  least: null,
  greatest: null,
  anomalies: [],
};

const refOf = (value: CosObject): CosRef | null => (value.kind === 'ref' ? value : null);

interface Root {
  readonly dict: CosDict | null;
  readonly anomalies: ParentTreeAnomaly[];
}

async function structRoot(reader: TreeResolver, structTreeRoot: CosObject): Promise<Root> {
  const got = await tryResolve(reader, structTreeRoot);
  if (got.state === 'unreadable') {
    return {
      dict: null,
      anomalies: [
        {
          kind: 'unreadable-reference',
          ref: refOf(structTreeRoot),
          message: 'the structure tree root could not be read',
        },
      ],
    };
  }
  return {
    dict: got.state === 'value' && got.value.kind === 'dict' ? got.value : null,
    anomalies: [],
  };
}

/**
 * Read the parent tree and `/ParentTreeNextKey` (§14.7.5.4, Table 354).
 * Never throws for what the file contains.
 */
export async function readParentTree(
  reader: TreeResolver,
  structTreeRoot: CosObject,
): Promise<ParentTree> {
  const root = await structRoot(reader, structTreeRoot);
  const anomalies = root.anomalies;
  if (root.dict === null) {
    return { reached: false, tree: EMPTY_TREE, nextKey: null, anomalies };
  }
  const treeValue = dictGetRaw(root.dict, 'ParentTree');
  const tree = treeValue === undefined ? EMPTY_TREE : await readNumberTree(reader, treeValue);
  anomalies.push(...tree.anomalies);

  let nextKey: number | null = null;
  const declared = await tryResolve(reader, dictGet(root.dict, 'ParentTreeNextKey'));
  if (declared.state === 'unreadable') {
    anomalies.push({
      kind: 'unreadable-reference',
      ref: refOf(structTreeRoot),
      message: '/ParentTreeNextKey could not be read',
    });
  } else if (declared.state === 'value') {
    if (declared.value.kind !== 'integer') {
      anomalies.push({
        kind: 'next-key-not-integer',
        ref: refOf(structTreeRoot),
        message: `/ParentTreeNextKey is a ${declared.value.kind}; Table 354 requires an integer`,
      });
    } else {
      nextKey = declared.value.value;
      if (tree.greatest !== null && nextKey <= tree.greatest) {
        anomalies.push({
          kind: 'next-key-not-greater',
          ref: refOf(structTreeRoot),
          message: `/ParentTreeNextKey is ${nextKey} but the parent tree holds key ${tree.greatest}; it shall be greater than any key in use (R-14.7.5.4-9)`,
        });
      }
    }
  }
  return { reached: tree.reached, tree, nextKey, anomalies };
}

/**
 * The parent structure element of a content item (§14.7.5.4).
 *
 * The reference is returned as the tree holds it. For `structParent` that
 * means it is not checked to be a structure element; for `structParents` the
 * value is followed once, because the array is what has to be indexed.
 */
export async function lookupParentTree(
  reader: TreeResolver,
  structTreeRoot: CosObject,
  query: ParentTreeQuery,
): Promise<ParentLookup> {
  const root = await structRoot(reader, structTreeRoot);
  const treeValue = root.dict === null ? undefined : dictGetRaw(root.dict, 'ParentTree');
  if (treeValue === undefined) {
    return { status: 'not-reached', anomalies: [] };
  }
  const key = 'structParents' in query ? query.structParents : query.structParent;
  const looked = await lookupNumberTree(reader, treeValue, key);
  const { anomalies } = looked;
  if (!looked.found) {
    return { status: 'no-entry', anomalies };
  }
  const malformed = (reason: string): ParentLookup => ({
    status: 'malformed-value',
    reason,
    anomalies,
  });

  if ('structParent' in query) {
    // R-14.7.5.4-6: "an indirect reference to the parent structure element".
    return looked.value.kind === 'ref'
      ? { status: 'found', parent: looked.value, anomalies }
      : malformed(
          `the value under key ${key} is a ${looked.value.kind}, not an indirect reference`,
        );
  }

  // R-14.7.5.4-7/-8: an array, indexed by the marked-content identifier.
  const array = await tryResolve(reader, looked.value);
  if (array.state === 'unreadable') {
    return malformed(`the value under key ${key} could not be read`);
  }
  if (array.state === 'absent' || array.value.kind !== 'array') {
    return malformed(
      `the value under key ${key} is ${array.state === 'absent' ? 'null' : `a ${array.value.kind}`}, not an array`,
    );
  }
  if (!Number.isInteger(query.mcid) || query.mcid < 0 || query.mcid >= array.value.items.length) {
    return malformed(
      `MCID ${query.mcid} is outside the array under key ${key}, which has ${array.value.items.length} element(s)`,
    );
  }
  const element = array.value.items[query.mcid] as CosObject;
  return element.kind === 'ref'
    ? { status: 'found', parent: element, anomalies }
    : malformed(
        `element ${query.mcid} of the array under key ${key} is a ${element.kind}, not an indirect reference`,
      );
}

/** Put the structure tree root's new entries where the caller can write them. */
function withRoot(
  structTreeRoot: CosObject,
  entries: Map<string, CosObject>,
  objects: { ref: CosRef; object: CosObject }[],
): { structTreeRoot?: CosDict } {
  const dict: CosDict = { kind: 'dict', entries };
  if (structTreeRoot.kind === 'ref') {
    objects.push({ ref: structTreeRoot, object: dict });
    return {};
  }
  return { structTreeRoot: dict };
}

/**
 * The objects to replace so the parent tree holds one more entry, under a
 * key taken from `/ParentTreeNextKey`, which is then incremented
 * (R-14.7.5.4-10/-11).
 *
 * `value` is what §14.7.5.4 puts under the key: a reference to the parent
 * element for an object that is a content item, or the array of parents for a
 * content stream. The caller writes the returned key into the object's
 * `/StructParent` or `/StructParents`.
 *
 * A file whose `/ParentTreeNextKey` is absent gets the greatest key plus one.
 * That key is unused *in the tree*; an object that already carries a larger
 * `/StructParent` without an entry is something only a scan of every page and
 * annotation can find, and is not looked for here.
 *
 * @throws ParentTreeError when there is no structure tree root, when the tree
 * departs from §7.9.7, or when `/ParentTreeNextKey` breaks R-14.7.5.4-9.
 */
export async function addToParentTree(
  reader: TreeResolver,
  structTreeRoot: CosObject,
  value: CosObject,
): Promise<ParentTreeAddition> {
  const root = await structRoot(reader, structTreeRoot);
  if (root.dict === null) {
    throw new ParentTreeError(
      'there is no structure tree root to hold a parent tree (Table 354)',
      root.anomalies,
    );
  }
  const read = await readParentTree(reader, structTreeRoot);
  // What the number tree itself breaks is refused by the insert below, with
  // its one exception. What is left here is about /ParentTreeNextKey.
  const blocking = read.anomalies.filter((a) => !read.tree.anomalies.includes(a as TreeAnomaly));
  if (blocking.length > 0) {
    throw new ParentTreeError(
      `/ParentTreeNextKey cannot give the next key and the parent tree shall not be added to (R-14.7.5.4-9):\n` +
        blocking.map((a) => `  ${a.kind}: ${a.message}`).join('\n'),
      read.anomalies,
    );
  }
  const key = read.nextKey ?? (read.tree.greatest === null ? 0 : read.tree.greatest + 1);
  const keySource = read.nextKey === null ? 'greatest-key' : 'ParentTreeNextKey';

  let edit: Awaited<ReturnType<typeof insertIntoNumberTree>>;
  try {
    edit = await insertIntoNumberTree(
      reader,
      dictGetRaw(root.dict, 'ParentTree') ?? COS_NULL,
      key,
      value,
    );
  } catch (error) {
    if (error instanceof NumberTreeError) {
      throw new ParentTreeError(error.message, error.anomalies);
    }
    throw error;
  }

  const objects = [...edit.objects];
  const entries = new Map(root.dict.entries);
  if (edit.root !== undefined) {
    entries.set('ParentTree', edit.root);
  }
  entries.set('ParentTreeNextKey', { kind: 'integer', value: key + 1 });
  return {
    key,
    keySource,
    ...withRoot(structTreeRoot, entries, objects),
    objects,
    orphaned: edit.orphaned,
  };
}

/**
 * The objects to replace so the parent tree no longer holds `key`.
 *
 * `/ParentTreeNextKey` is left as it is: R-14.7.5.4-9 asks only that it stay
 * greater than every key in use, and lowering it would hand a removed key out
 * again while an object may still carry it.
 *
 * @throws ParentTreeError when the tree departs from §7.9.7.
 */
export async function removeFromParentTree(
  reader: TreeResolver,
  structTreeRoot: CosObject,
  key: number,
): Promise<ParentTreeEdit> {
  const root = await structRoot(reader, structTreeRoot);
  const treeValue = root.dict === null ? undefined : dictGetRaw(root.dict, 'ParentTree');
  if (root.dict === null || treeValue === undefined) {
    return { objects: [], orphaned: [] };
  }
  let edit: Awaited<ReturnType<typeof removeFromNumberTree>>;
  try {
    edit = await removeFromNumberTree(reader, treeValue, key);
  } catch (error) {
    if (error instanceof NumberTreeError) {
      throw new ParentTreeError(error.message, error.anomalies);
    }
    throw error;
  }
  const objects = [...edit.objects];
  if (edit.root === undefined) {
    return { objects, orphaned: edit.orphaned };
  }
  // The tree's root is a direct object inside the structure tree root.
  const entries = new Map(root.dict.entries);
  entries.set('ParentTree', edit.root);
  return { ...withRoot(structTreeRoot, entries, objects), objects, orphaned: edit.orphaned };
}
