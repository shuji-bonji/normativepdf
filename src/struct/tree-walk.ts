/**
 * The one walk behind number trees (§7.9.7) and name trees (§7.9.6).
 *
 * §7.9.7 defines a number tree by reference to §7.9.6: "similar to a name
 * tree … except that its keys shall be integers instead of strings and shall
 * be sorted in ascending numerical order", with `/Nums` in place of `/Names`.
 * The two differ in the key's type and its comparison and in nothing else, so
 * there is one implementation here and `number-tree.ts` / `name-tree.ts` each
 * supply a {@link KeyKind}. Two implementations of one clause is how
 * pdf-writer-mcp#41 happened (ADR-0011).
 *
 * **Reading records, writing refuses** (ADR-0011 decision 1, ADR-0007 §6).
 * ISO 32000-2 says what a conforming tree looks like and says nothing about
 * what a reader does with one that is not (§6.3.1 defines a processor over
 * conforming files only). So the reading side reads what is there, adds
 * nothing — no sorting, no de-duplication, no second-guessing `/Limits` — and
 * returns every departure from Table 36 / Table 37 as an {@link TreeAnomaly}.
 * The writing side reads the whole tree first and refuses when anything was
 * recorded: §6.3.2.1 requires what is added to be consistent with what is
 * already there, and "the position that keeps the keys ascending" does not
 * exist in a tree whose keys are not.
 *
 * **Nothing here knows what a document is.** The functions take something
 * that resolves references (`PdfDocument`, `PdfDocumentEditor`, a document
 * opened by `@normativepdf/recover`) and the writing functions return the
 * objects to replace instead of replacing them — the same shape as
 * `PageTreeReader` in `../doc/page-tree.ts`.
 *
 * **The strictness was counted before it was written** (2026-12-09, 2,917
 * corpus files plus S1000D Issue 4.2): unreadable references, repeated
 * references, `/Limits` mismatches, unsorted keys and overlapping ranges occur
 * **zero** times; the only departure found is a root with neither `/Kids` nor
 * `/Names` (9 files), which is why that one shape can still be written to. The
 * corpus therefore cannot show these detectors work — the fixtures in
 * `tests/helpers/key-trees.ts` do.
 */

import type { CosDict, CosObject, CosRef } from '../cos/types.js';
import { dictGet, dictGetRaw } from '../cos/types.js';

/**
 * Anything that can follow an indirect reference. `resolve` may throw; a
 * throw is recorded as an unreadable reference rather than propagated,
 * because one undecodable object stream should not cost the other 12,000
 * entries of a tree (ADR-0011 decision 3).
 */
export interface TreeResolver {
  resolve(value: CosObject): Promise<CosObject>;
}

/**
 * Every departure from Table 36 / Table 37 the walk can record. Closed on
 * purpose: a caller that switches over it is told by the compiler when a kind
 * is added.
 */
export const TREE_ANOMALY_KINDS = [
  /** `resolve` threw. The walk does not go past it. */
  'unreadable-reference',
  /** A `/Kids` element refers to an object that is not defined (null, §7.3.10). */
  'missing-node',
  /** A node reference met a second time — a cycle or a shared node. */
  'repeated-reference',
  /** Deeper than {@link MAX_TREE_DEPTH}. */
  'depth-exceeded',
  /** `/Limits` is not the least and greatest key below the node (R-7.9.6-15/-16). */
  'limits-mismatch',
  /** Keys within one `/Nums` or `/Names` are not ascending (R-7.9.6-9, R-7.9.7-1). */
  'keys-not-ascending',
  /** The same key twice within one `/Nums` or `/Names`. */
  'duplicate-key',
  /** A leaf's keys start at or before a key an earlier leaf holds (R-7.9.6-13). */
  'ranges-overlap',
  /** A node is not a dictionary (R-7.9.6-4). */
  'node-not-dictionary',
  /** A node has both `/Kids` and `/Nums` (`/Names`) (R-7.9.6-6, R-7.9.6-8). */
  'kids-and-entries',
  /** A node has neither. */
  'no-kids-no-entries',
  /** The root has `/Limits` (Table 36: "not permitted in root nodes"). */
  'limits-in-root',
  /** A node below the root has no `/Limits` (Table 36: required). */
  'limits-missing',
  /** A `/Kids` element is a direct object (Table 36: "an array of indirect references"). */
  'kid-not-indirect',
  /** `/Kids`, `/Nums` (`/Names`) or `/Limits` is not an array of the form the table gives. */
  'malformed-array',
  /** A key is not an integer (number tree) or a string (name tree). */
  'key-type',
] as const;

/** One of {@link TREE_ANOMALY_KINDS}. */
export type TreeAnomalyKind = (typeof TREE_ANOMALY_KINDS)[number];

/** One thing the walk found that Table 36 / Table 37 does not allow. */
export interface TreeAnomaly {
  readonly kind: TreeAnomalyKind;
  /** The node it was found in, or the reference that could not be followed. Null for a direct root. */
  readonly ref: CosRef | null;
  readonly message: string;
}

/** One key-value pair, with the value exactly as the tree holds it (references are not followed). */
export interface TreeEntry<K> {
  readonly key: K;
  readonly value: CosObject;
  /** The leaf (or root) holding the pair. Null when that node is a direct object. */
  readonly node: CosRef | null;
}

/** What reading a whole tree found. */
export interface KeyTree<K> {
  /**
   * Whether there was a root dictionary to read. False for an absent or
   * unreadable root — nothing is claimed about a tree that was never seen.
   */
  readonly reached: boolean;
  /** Every pair, in the order the tree holds them. Not sorted, not de-duplicated. */
  readonly entries: readonly TreeEntry<K>[];
  /** Node dictionaries read, the root included. */
  readonly nodeCount: number;
  /** Nodes that hold a `/Nums` (`/Names`) array. */
  readonly leafCount: number;
  /** Levels below the root; 0 when the root holds the pairs itself. */
  readonly depth: number;
  readonly least: K | null;
  readonly greatest: K | null;
  readonly anomalies: readonly TreeAnomaly[];
}

/** What looking one key up found. `anomalies` holds only what the descent met. */
export type TreeLookup =
  | { readonly found: true; readonly value: CosObject; readonly anomalies: readonly TreeAnomaly[] }
  | { readonly found: false; readonly anomalies: readonly TreeAnomaly[] };

/**
 * The objects to replace so the tree holds the change. Nothing has been
 * written: the caller applies `objects` (`editor.set`) and, when the root is a
 * direct object, puts `root` where the old root was.
 */
export interface TreeEdit {
  readonly objects: readonly { readonly ref: CosRef; readonly object: CosObject }[];
  /** The root's new value, present only when the root is a direct object or did not exist. */
  readonly root?: CosDict;
  /** Nodes and arrays nothing refers to any more. Deleting them is the caller's choice. */
  readonly orphaned: readonly CosRef[];
}

/** How far below the root the walk goes; the same bound as `readPageTree`. */
export const MAX_TREE_DEPTH = 256;

/** What differs between the two trees: the key and the name of its array. */
export interface KeyKind<K> {
  readonly entriesKey: 'Nums' | 'Names';
  readonly treeName: string;
  fromCos(object: CosObject): K | undefined;
  toCos(key: K): CosObject;
  compare(a: K, b: K): number;
  show(key: K): string;
  /** The error a refused write throws. */
  fail(message: string, anomalies: readonly TreeAnomaly[]): Error;
}

type Resolved =
  | { readonly state: 'value'; readonly value: CosObject }
  | { readonly state: 'absent' }
  | { readonly state: 'unreadable' };

/**
 * The three outcomes ADR-0011 decision 3 separates. An undefined reference is
 * the null object (R-7.3.10-13) — an observation. A throw is not one.
 */
export async function tryResolve(
  reader: TreeResolver,
  value: CosObject | undefined,
): Promise<Resolved> {
  if (value === undefined) {
    return { state: 'absent' };
  }
  try {
    const resolved = await reader.resolve(value);
    return resolved.kind === 'null' ? { state: 'absent' } : { state: 'value', value: resolved };
  } catch {
    return { state: 'unreadable' };
  }
}

const refKey = (ref: CosRef): string => `${ref.objectNumber} ${ref.generationNumber}`;
const describe = (ref: CosRef | null): string =>
  ref === null ? 'a direct node' : `object ${ref.objectNumber} ${ref.generationNumber}`;

interface Pair<K> {
  key: K;
  keyObject: CosObject;
  value: CosObject;
}

interface Node<K> {
  readonly ref: CosRef | null;
  readonly dict: CosDict;
  readonly parent: Node<K> | null;
  /** Child nodes that were read. Null when the node has no usable `/Kids`. */
  kids: Node<K>[] | null;
  /** The pairs. Null when the node has no usable `/Nums` (`/Names`). */
  entries: Pair<K>[] | null;
  /** The two `/Limits` objects as written, when they are keys. */
  limits: {
    readonly items: readonly [CosObject, CosObject];
    readonly lo: K;
    readonly hi: K;
  } | null;
  least: K | null;
  greatest: K | null;
  /** False when something below could not be read, so `least`/`greatest` are partial. */
  complete: boolean;
}

interface Walked<K> {
  readonly root: Node<K> | null;
  /** 'absent' = no root at all; 'unreadable' = a root that could not be read. */
  readonly rootState: 'read' | 'absent' | 'unreadable';
  readonly tree: KeyTree<K>;
}

async function walk<K>(
  reader: TreeResolver,
  kind: KeyKind<K>,
  rootValue: CosObject,
): Promise<Walked<K>> {
  const anomalies: TreeAnomaly[] = [];
  const entries: TreeEntry<K>[] = [];
  const seen = new Set<string>();
  let nodeCount = 0;
  let leafCount = 0;
  let depthReached = 0;
  let previousGreatest: K | null = null;
  let least: K | null = null;
  let greatest: K | null = null;
  let rootState: Walked<K>['rootState'] = 'read';

  const note = (anomaly: TreeAnomalyKind, ref: CosRef | null, message: string): void => {
    anomalies.push({ kind: anomaly, ref, message });
  };

  const visit = async (
    value: CosObject,
    depth: number,
    parent: Node<K> | null,
  ): Promise<Node<K> | null> => {
    const isRoot = parent === null;
    const ref = value.kind === 'ref' ? value : null;
    if (depth > MAX_TREE_DEPTH) {
      note('depth-exceeded', ref, `${describe(ref)} is more than ${MAX_TREE_DEPTH} levels down`);
      return null;
    }
    if (ref !== null) {
      const key = refKey(ref);
      if (seen.has(key)) {
        note('repeated-reference', ref, `${describe(ref)} is referenced more than once`);
        return null;
      }
      seen.add(key);
    } else if (!isRoot) {
      note(
        'kid-not-indirect',
        parent.ref,
        `/Kids of ${describe(parent.ref)} holds a direct object; Table 36 requires indirect references`,
      );
    }

    const got = await tryResolve(reader, value);
    if (got.state === 'unreadable') {
      note('unreadable-reference', ref, `${describe(ref)} could not be read`);
      if (isRoot) rootState = 'unreadable';
      return null;
    }
    if (got.state === 'absent') {
      if (isRoot) {
        rootState = 'absent';
      } else {
        note('missing-node', ref, `${describe(ref)} is not defined`);
      }
      return null;
    }
    if (got.value.kind !== 'dict') {
      note('node-not-dictionary', ref, `${describe(ref)} is a ${got.value.kind}, not a dictionary`);
      if (isRoot) rootState = 'unreadable';
      return null;
    }
    const dict = got.value;
    nodeCount += 1;
    depthReached = Math.max(depthReached, depth);
    const node: Node<K> = {
      ref,
      dict,
      parent,
      kids: null,
      entries: null,
      limits: null,
      least: null,
      greatest: null,
      complete: true,
    };

    /** An array entry of the node: absent, unusable (recorded), or its items. */
    const readArray = async (
      key: string,
    ): Promise<{ present: boolean; items: readonly CosObject[] | null }> => {
      const raw = dictGet(dict, key);
      const resolved = await tryResolve(reader, raw);
      if (resolved.state === 'absent') {
        return { present: false, items: null };
      }
      if (resolved.state === 'unreadable') {
        const at = raw !== undefined && raw.kind === 'ref' ? raw : ref;
        note('unreadable-reference', at, `/${key} of ${describe(ref)} could not be read`);
        node.complete = false;
        return { present: true, items: null };
      }
      if (resolved.value.kind !== 'array') {
        note('malformed-array', ref, `/${key} of ${describe(ref)} is not an array`);
        node.complete = false;
        return { present: true, items: null };
      }
      return { present: true, items: resolved.value.items };
    };

    const kids = await readArray('Kids');
    const pairs = await readArray(kind.entriesKey);
    const limits = await readArray('Limits');

    if (kids.present && pairs.present) {
      note(
        'kids-and-entries',
        ref,
        `${describe(ref)} has both /Kids and /${kind.entriesKey} (R-7.9.6-6, R-7.9.6-8)`,
      );
    }
    if (!kids.present && !pairs.present) {
      note(
        'no-kids-no-entries',
        ref,
        `${describe(ref)} has neither /Kids nor /${kind.entriesKey} (R-7.9.6-6, R-7.9.6-8)`,
      );
    }
    if (isRoot && limits.present) {
      note('limits-in-root', ref, `the root has /Limits; Table 36 does not permit it there`);
    }
    if (!isRoot && !limits.present) {
      note('limits-missing', ref, `${describe(ref)} has no /Limits; Table 36 requires it`);
    }

    const track = (lo: K, hi: K): void => {
      if (node.least === null || kind.compare(lo, node.least) < 0) node.least = lo;
      if (node.greatest === null || kind.compare(hi, node.greatest) > 0) node.greatest = hi;
    };

    if (pairs.items !== null) {
      leafCount += 1;
      node.entries = [];
      if (pairs.items.length % 2 !== 0) {
        note(
          'malformed-array',
          ref,
          `/${kind.entriesKey} of ${describe(ref)} has an odd number of elements`,
        );
      }
      let previous: K | null = null;
      let unordered = false;
      let duplicated = false;
      for (let i = 0; i + 1 < pairs.items.length; i += 2) {
        const keyObject = pairs.items[i] as CosObject;
        const resolvedKey = await tryResolve(reader, keyObject);
        if (resolvedKey.state === 'unreadable') {
          note(
            'unreadable-reference',
            keyObject.kind === 'ref' ? keyObject : ref,
            `a key in /${kind.entriesKey} of ${describe(ref)} could not be read`,
          );
          node.complete = false;
          continue;
        }
        const key = resolvedKey.state === 'value' ? kind.fromCos(resolvedKey.value) : undefined;
        if (key === undefined) {
          note(
            'key-type',
            ref,
            `a key in /${kind.entriesKey} of ${describe(ref)} is not what a ${kind.treeName} holds`,
          );
          continue;
        }
        if (previous !== null) {
          const order = kind.compare(previous, key);
          if (order === 0 && !duplicated) {
            duplicated = true;
            note('duplicate-key', ref, `${describe(ref)} holds key ${kind.show(key)} twice`);
          } else if (order > 0 && !unordered) {
            unordered = true;
            note(
              'keys-not-ascending',
              ref,
              `keys of ${describe(ref)} are not in ascending order at ${kind.show(key)}`,
            );
          }
        }
        previous = key;
        const value = pairs.items[i + 1] as CosObject;
        node.entries.push({ key, keyObject, value });
        entries.push({ key, value, node: ref });
        track(key, key);
      }
      if (node.least !== null && node.greatest !== null) {
        if (previousGreatest !== null && kind.compare(node.least, previousGreatest) <= 0) {
          note(
            'ranges-overlap',
            ref,
            `keys of ${describe(ref)} start at ${kind.show(node.least)}, not after ${kind.show(previousGreatest)} held by an earlier node (R-7.9.6-13)`,
          );
        }
        if (previousGreatest === null || kind.compare(node.greatest, previousGreatest) > 0) {
          previousGreatest = node.greatest;
        }
      }
    }

    if (kids.items !== null) {
      node.kids = [];
      for (const kid of kids.items) {
        const child = await visit(kid, depth + 1, node);
        if (child === null) {
          node.complete = false;
          continue;
        }
        node.kids.push(child);
        if (!child.complete) node.complete = false;
        if (child.least !== null && child.greatest !== null) track(child.least, child.greatest);
      }
    }

    if (limits.items !== null) {
      const lo = limits.items.length === 2 ? await keyOf(reader, kind, limits.items[0]) : undefined;
      const hi = limits.items.length === 2 ? await keyOf(reader, kind, limits.items[1]) : undefined;
      if (lo === undefined || hi === undefined) {
        note(
          'malformed-array',
          ref,
          `/Limits of ${describe(ref)} is not an array of two ${kind.treeName} keys`,
        );
      } else {
        node.limits = {
          items: [limits.items[0] as CosObject, limits.items[1] as CosObject],
          lo,
          hi,
        };
        // A subtree that could not be read in full has no known least and
        // greatest, so there is nothing to hold `/Limits` against.
        if (node.complete) {
          const matches =
            node.least !== null &&
            node.greatest !== null &&
            kind.compare(lo, node.least) === 0 &&
            kind.compare(hi, node.greatest) === 0;
          if (!matches) {
            note(
              'limits-mismatch',
              ref,
              node.least === null || node.greatest === null
                ? `/Limits of ${describe(ref)} is [${kind.show(lo)} ${kind.show(hi)}] but no key lies below it`
                : `/Limits of ${describe(ref)} is [${kind.show(lo)} ${kind.show(hi)}] but the keys below run from ${kind.show(node.least)} to ${kind.show(node.greatest)} (R-7.9.6-15, R-7.9.6-16)`,
            );
          }
        }
      }
    }

    if (node.least !== null && node.greatest !== null) {
      if (least === null || kind.compare(node.least, least) < 0) least = node.least;
      if (greatest === null || kind.compare(node.greatest, greatest) > 0) greatest = node.greatest;
    }
    return node;
  };

  const root = await visit(rootValue, 0, null);
  return {
    root,
    rootState,
    tree: {
      reached: root !== null,
      entries,
      nodeCount,
      leafCount,
      depth: depthReached,
      least,
      greatest,
      anomalies,
    },
  };
}

async function keyOf<K>(
  reader: TreeResolver,
  kind: KeyKind<K>,
  object: CosObject | undefined,
): Promise<K | undefined> {
  const resolved = await tryResolve(reader, object);
  return resolved.state === 'value' ? kind.fromCos(resolved.value) : undefined;
}

/** Read every node and every pair (§7.9.6, §7.9.7). */
export async function readTree<K>(
  reader: TreeResolver,
  kind: KeyKind<K>,
  root: CosObject,
): Promise<KeyTree<K>> {
  return (await walk(reader, kind, root)).tree;
}

/**
 * Find one key by descending only where `/Limits` admits it.
 *
 * `/Limits` is what Table 36 gives a reader to avoid loading the whole tree,
 * so it is followed as written: a key outside a node's `/Limits` is not looked
 * for below that node, even when it is in fact there. Such a tree answers
 * "not found" here and lists the pair in {@link readTree}; both are what the
 * file says, and the `limits-mismatch` record is how a caller learns the two
 * disagree.
 */
export async function lookupTree<K>(
  reader: TreeResolver,
  kind: KeyKind<K>,
  root: CosObject,
  wanted: K,
): Promise<TreeLookup> {
  const anomalies: TreeAnomaly[] = [];
  const seen = new Set<string>();
  const note = (anomaly: TreeAnomalyKind, ref: CosRef | null, message: string): void => {
    anomalies.push({ kind: anomaly, ref, message });
  };

  const visit = async (
    value: CosObject,
    depth: number,
    isRoot: boolean,
  ): Promise<CosObject | undefined> => {
    const ref = value.kind === 'ref' ? value : null;
    if (depth > MAX_TREE_DEPTH) {
      note('depth-exceeded', ref, `${describe(ref)} is more than ${MAX_TREE_DEPTH} levels down`);
      return undefined;
    }
    if (ref !== null) {
      const key = refKey(ref);
      if (seen.has(key)) {
        note('repeated-reference', ref, `${describe(ref)} is referenced more than once`);
        return undefined;
      }
      seen.add(key);
    } else if (!isRoot) {
      note('kid-not-indirect', null, `/Kids holds a direct object`);
    }
    const got = await tryResolve(reader, value);
    if (got.state === 'unreadable') {
      note('unreadable-reference', ref, `${describe(ref)} could not be read`);
      return undefined;
    }
    if (got.state === 'absent') {
      if (!isRoot) note('missing-node', ref, `${describe(ref)} is not defined`);
      return undefined;
    }
    if (got.value.kind !== 'dict') {
      note('node-not-dictionary', ref, `${describe(ref)} is a ${got.value.kind}, not a dictionary`);
      return undefined;
    }
    const dict = got.value;

    const arrayOf = async (key: string): Promise<readonly CosObject[] | null> => {
      const raw = dictGet(dict, key);
      const resolved = await tryResolve(reader, raw);
      if (resolved.state === 'absent') return null;
      if (resolved.state === 'unreadable') {
        const at = raw !== undefined && raw.kind === 'ref' ? raw : ref;
        note('unreadable-reference', at, `/${key} of ${describe(ref)} could not be read`);
        return null;
      }
      if (resolved.value.kind !== 'array') {
        note('malformed-array', ref, `/${key} of ${describe(ref)} is not an array`);
        return null;
      }
      return resolved.value.items;
    };

    // Whether `/Limits` admits the key. A node whose `/Limits` is missing or
    // unusable cannot be excluded, so it is searched.
    let admitted = true;
    let stated: { lo: K; hi: K } | null = null;
    const limits = await arrayOf('Limits');
    if (isRoot) {
      if (limits !== null) {
        note('limits-in-root', ref, `the root has /Limits; Table 36 does not permit it there`);
      }
    } else if (limits === null) {
      note('limits-missing', ref, `${describe(ref)} has no /Limits; Table 36 requires it`);
    } else {
      const lo = limits.length === 2 ? await keyOf(reader, kind, limits[0]) : undefined;
      const hi = limits.length === 2 ? await keyOf(reader, kind, limits[1]) : undefined;
      if (lo === undefined || hi === undefined) {
        note('malformed-array', ref, `/Limits of ${describe(ref)} is not an array of two keys`);
      } else {
        stated = { lo, hi };
        admitted = kind.compare(lo, wanted) <= 0 && kind.compare(wanted, hi) <= 0;
      }
    }

    const pairs = await arrayOf(kind.entriesKey);
    if (pairs !== null) {
      let match: CosObject | undefined;
      let lo: K | null = null;
      let hi: K | null = null;
      for (let i = 0; i + 1 < pairs.length; i += 2) {
        const key = await keyOf(reader, kind, pairs[i]);
        if (key === undefined) continue;
        if (lo === null || kind.compare(key, lo) < 0) lo = key;
        if (hi === null || kind.compare(key, hi) > 0) hi = key;
        if (match === undefined && kind.compare(key, wanted) === 0) {
          match = pairs[i + 1] as CosObject;
        }
      }
      if (
        stated !== null &&
        (lo === null ||
          hi === null ||
          kind.compare(stated.lo, lo) !== 0 ||
          kind.compare(stated.hi, hi) !== 0)
      ) {
        note(
          'limits-mismatch',
          ref,
          `/Limits of ${describe(ref)} is [${kind.show(stated.lo)} ${kind.show(stated.hi)}] but its keys do not run between them (R-7.9.6-15)`,
        );
      }
      if (admitted && match !== undefined) {
        return match;
      }
    }
    if (!admitted) {
      return undefined;
    }
    const kids = await arrayOf('Kids');
    if (kids !== null) {
      for (const kid of kids) {
        const found = await visit(kid, depth + 1, false);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  };

  const value = await visit(root, 0, true);
  return value === undefined ? { found: false, anomalies } : { found: true, value, anomalies };
}

/** Collects replacements so that an object written twice is listed once, last value winning. */
class EditBuilder<K> {
  readonly #objects = new Map<string, { ref: CosRef; object: CosObject }>();
  readonly #dicts = new Map<Node<K>, Map<string, CosObject>>();
  readonly orphaned: CosRef[] = [];

  #entriesOf(node: Node<K>): Map<string, CosObject> {
    let entries = this.#dicts.get(node);
    if (entries === undefined) {
      entries = new Map(node.dict.entries);
      this.#dicts.set(node, entries);
    }
    return entries;
  }

  /**
   * Replace an array entry of a node. An array that was its own indirect
   * object stays one, under the same number — moving it into the dictionary
   * would change the file's shape for no reason the caller asked for.
   */
  setArray(node: Node<K>, key: string, items: readonly CosObject[]): void {
    const array: CosObject = { kind: 'array', items };
    const raw = dictGetRaw(node.dict, key);
    if (raw !== undefined && raw.kind === 'ref') {
      this.#objects.set(refKey(raw), { ref: raw, object: array });
      return;
    }
    this.#entriesOf(node).set(key, array);
  }

  remove(node: Node<K>, key: string): void {
    const raw = dictGetRaw(node.dict, key);
    if (raw === undefined) return;
    if (raw.kind === 'ref') this.orphaned.push(raw);
    this.#entriesOf(node).delete(key);
  }

  orphan(node: Node<K>): void {
    if (node.ref !== null) this.orphaned.push(node.ref);
  }

  finish(): TreeEdit {
    let root: CosDict | undefined;
    for (const [node, entries] of this.#dicts) {
      const dict: CosDict = { kind: 'dict', entries };
      if (node.ref === null) {
        root = dict;
      } else {
        this.#objects.set(refKey(node.ref), { ref: node.ref, object: dict });
      }
    }
    // An orphaned object is not also rewritten.
    for (const ref of this.orphaned) this.#objects.delete(refKey(ref));
    return {
      objects: [...this.#objects.values()],
      ...(root === undefined ? {} : { root }),
      orphaned: this.orphaned,
    };
  }
}

/**
 * Read the whole tree and refuse to go on when it is not one Table 36 /
 * Table 37 describes (§6.3.2.1). The one shape let through is a root that is
 * an empty dictionary: it holds no keys, so there is no order to break, and
 * what the edit leaves behind is a conforming root.
 */
async function walkForWriting<K>(
  reader: TreeResolver,
  kind: KeyKind<K>,
  root: CosObject,
  verb: string,
): Promise<Walked<K>> {
  const walked = await walk(reader, kind, root);
  const { anomalies } = walked.tree;
  const emptyRootOnly =
    walked.tree.nodeCount === 1 &&
    anomalies.length === 1 &&
    anomalies[0]?.kind === 'no-kids-no-entries';
  if (anomalies.length > 0 && !emptyRootOnly) {
    throw kind.fail(
      `the ${kind.treeName} departs from §7.9.6 / §7.9.7 in ${anomalies.length} place(s) and shall not be ${verb} (§6.3.2.1):\n` +
        anomalies.map((a) => `  ${a.kind}: ${a.message}`).join('\n'),
      anomalies,
    );
  }
  return walked;
}

const leavesOf = <K>(node: Node<K>, into: Node<K>[] = []): Node<K>[] => {
  if (node.entries !== null) into.push(node);
  for (const kid of node.kids ?? []) leavesOf(kid, into);
  return into;
};

const flatten = <K>(pairs: readonly Pair<K>[]): CosObject[] =>
  pairs.flatMap((pair) => [pair.keyObject, pair.value]);

/**
 * Add one pair.
 *
 * **Leaves are never split.** §7.9.6 and §7.9.7 set no bound on how many
 * pairs a leaf holds and ask for no balance, so the smallest change that
 * keeps every requirement is to put the pair into an existing leaf and widen
 * `/Limits` above it. Rebalancing would rewrite nodes the caller did not ask
 * to touch.
 *
 * The leaf is the one whose range holds the key; failing that the last leaf
 * whose keys are all smaller, so the new key extends that leaf upward; failing
 * that the first leaf. Each choice keeps leaves non-overlapping (R-7.9.6-13).
 */
export async function insertIntoTree<K>(
  reader: TreeResolver,
  kind: KeyKind<K>,
  root: CosObject,
  key: K,
  value: CosObject,
): Promise<TreeEdit> {
  const walked = await walkForWriting(reader, kind, root, 'added to');
  const keyObject = kind.toCos(key);
  if (walked.root === null) {
    if (walked.rootState !== 'absent') {
      throw kind.fail(`the root of the ${kind.treeName} could not be read`, walked.tree.anomalies);
    }
    // No tree yet: a root that holds the one pair itself (R-7.9.6-7).
    return {
      objects: [],
      root: {
        kind: 'dict',
        entries: new Map([[kind.entriesKey, { kind: 'array', items: [keyObject, value] }]]),
      },
      orphaned: [],
    };
  }
  const rootNode = walked.root;
  const edit = new EditBuilder<K>();
  const leaves = leavesOf(rootNode);

  if (leaves.length === 0) {
    // An empty dictionary, or a root whose /Kids is empty: the root becomes
    // the only node and holds the pair (R-7.9.6-6: one of the two, not both).
    edit.remove(rootNode, 'Kids');
    edit.setArray(rootNode, kind.entriesKey, [keyObject, value]);
    return edit.finish();
  }

  let target = leaves[0] as Node<K>;
  for (const leaf of leaves) {
    if (leaf.least === null || leaf.greatest === null) continue;
    if (kind.compare(leaf.least, key) <= 0 && kind.compare(key, leaf.greatest) <= 0) {
      target = leaf;
      break;
    }
    if (kind.compare(leaf.greatest, key) < 0) target = leaf;
  }
  const pairs = target.entries ?? [];
  if (pairs.some((pair) => kind.compare(pair.key, key) === 0)) {
    throw kind.fail(`the ${kind.treeName} already holds key ${kind.show(key)}`, []);
  }
  const at = pairs.findIndex((pair) => kind.compare(pair.key, key) > 0);
  const next = [...pairs];
  next.splice(at === -1 ? next.length : at, 0, { key, keyObject, value });
  edit.setArray(target, kind.entriesKey, flatten(next));

  // Widen /Limits from the leaf up to, and not including, the root.
  for (
    let node: Node<K> | null = target;
    node !== null && node.parent !== null;
    node = node.parent
  ) {
    const { limits } = node;
    if (limits === null) continue; // unreachable: a node without /Limits was refused above
    const below = kind.compare(key, limits.lo) < 0;
    const above = kind.compare(key, limits.hi) > 0;
    if (!below && !above) break; // ancestors already cover the key
    edit.setArray(node, 'Limits', [
      below ? keyObject : limits.items[0],
      above ? keyObject : limits.items[1],
    ]);
  }
  return edit.finish();
}

/**
 * Remove one pair. A key the tree does not hold changes nothing.
 *
 * A leaf left without pairs is taken out of its parent's `/Kids`: Table 36
 * requires `/Limits` of every leaf, and there is no least and greatest key to
 * write for an empty one. The same goes for an intermediate node left without
 * children. When the root's `/Kids` empties, the root becomes the only node,
 * with an empty array of pairs.
 */
export async function removeFromTree<K>(
  reader: TreeResolver,
  kind: KeyKind<K>,
  root: CosObject,
  key: K,
): Promise<TreeEdit> {
  const walked = await walkForWriting(reader, kind, root, 'removed from');
  const none: TreeEdit = { objects: [], orphaned: [] };
  if (walked.root === null) {
    if (walked.rootState !== 'absent') {
      throw kind.fail(`the root of the ${kind.treeName} could not be read`, walked.tree.anomalies);
    }
    return none;
  }
  const rootNode = walked.root;
  const leaf = leavesOf(rootNode).find((candidate) =>
    candidate.entries?.some((pair) => kind.compare(pair.key, key) === 0),
  );
  if (leaf === undefined || leaf.entries === null) {
    return none;
  }
  const edit = new EditBuilder<K>();
  leaf.entries = leaf.entries.filter((pair) => kind.compare(pair.key, key) !== 0);

  // The lowest node that stays in the tree and has to be rewritten.
  let kept: Node<K> = leaf;
  if (leaf.entries.length === 0 && leaf.parent !== null) {
    let gone: Node<K> = leaf;
    while (gone.parent !== null) {
      const parent: Node<K> = gone.parent;
      edit.orphan(gone);
      parent.kids = (parent.kids ?? []).filter((kid) => kid !== gone);
      kept = parent;
      if (parent.kids.length > 0 || parent.parent === null) break;
      gone = parent;
    }
    if (kept.parent === null && (kept.kids ?? []).length === 0) {
      edit.remove(kept, 'Kids');
      edit.setArray(kept, kind.entriesKey, []);
    } else {
      edit.setArray(
        kept,
        'Kids',
        (kept.kids ?? []).flatMap((kid) => (kid.ref === null ? [] : [kid.ref])),
      );
    }
  } else {
    edit.setArray(leaf, kind.entriesKey, flatten(leaf.entries));
  }

  // Narrow /Limits from there up to, and not including, the root.
  for (let node: Node<K> | null = kept; node !== null && node.parent !== null; node = node.parent) {
    const bounds: { key: K; object: CosObject }[] = [];
    for (const pair of node.entries ?? []) bounds.push({ key: pair.key, object: pair.keyObject });
    for (const kid of node.kids ?? []) {
      if (kid.limits !== null) {
        bounds.push({ key: kid.limits.lo, object: kid.limits.items[0] });
        bounds.push({ key: kid.limits.hi, object: kid.limits.items[1] });
      }
    }
    const first = bounds[0];
    if (first === undefined || node.limits === null) break;
    let least = first;
    let greatest = first;
    for (const bound of bounds) {
      if (kind.compare(bound.key, least.key) < 0) least = bound;
      if (kind.compare(bound.key, greatest.key) > 0) greatest = bound;
    }
    if (
      kind.compare(least.key, node.limits.lo) === 0 &&
      kind.compare(greatest.key, node.limits.hi) === 0
    ) {
      break; // unchanged here, so unchanged above
    }
    node.limits = { items: [least.object, greatest.object], lo: least.key, hi: greatest.key };
    edit.setArray(node, 'Limits', [least.object, greatest.object]);
  }
  return edit.finish();
}
