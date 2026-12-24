/**
 * Reading an existing structure tree downward (ISO 32000-2 §14.7.2): from the
 * structure tree root's `/K`, depth-first, to every structure element and the
 * content items each one holds.
 *
 * This is the second stage of ADR-0011. Three walks of the same clause existed
 * in the PDF family (pdf-reader-mcp, pdf-constraints, pdf-verify-mcp) and they
 * did not read alike; this is the one they move to.
 *
 * **What the clauses fix, and nothing more.**
 *
 * - Logical content order is "a depth-first traversal of the document's
 *   logical structure hierarchy" (R-14.8.2.5.1-2), so elements come back in
 *   the order that traversal meets them: a parent before its children,
 *   siblings in `/K` order.
 * - A `/K` item is an integer (an MCID), a marked-content reference
 *   (`/Type /MCR`), an object reference (`/Type /OBJR`) or a structure element
 *   (R-14.7.2-24); "a dictionary containing no Type entry … shall be assumed
 *   to be a structure element dictionary" (R-14.7.2-26).
 * - A content item's page is the `/Pg` of the MCR or OBJR when it has one,
 *   which "overrides any Pg entry in the structure element containing" it
 *   (R-14.7.5.2-19, R-14.7.5.3-4), and otherwise the `/Pg` of that element.
 *
 * **An ancestor's `/Pg` is not applied.** No sentence of §14.7.2, §14.7.5.2 or
 * §14.7.5.3 hands a `/Pg` from a structure element to its child elements.
 * Table 355 makes `/Pg` required on an element whose `/K` holds an integer, so
 * a content item with no page is a file that departs from the table — it is
 * returned with no page and recorded, not repaired (ADR-0011 decisions 4, 5).
 * A caller that wants the older, more forgiving reading walks `parent`.
 *
 * **Reading records; it does not repair, and it does not judge.** What
 * Tables 354, 355, 357 and 358 do not allow is listed in `anomalies` and the
 * walk goes on with what was read. Nothing is compared with the parent tree
 * (§14.7.5.4) and `/P` is not checked against the parent the walk came from:
 * whether two descriptions of one file agree is a verdict, and verdicts are
 * pdf-verify-mcp's.
 *
 * **Nothing here decodes text.** `/Alt`, `/ActualText`, `/Lang` and the
 * attribute entries stay in `dict` for the caller, who knows whether the
 * document's strings could be decrypted.
 *
 * **The strictness was counted before it was written** (2026-12-24: 2,913
 * corpus files, 591 with a structure tree root, and S1000D Issue 4.2 with
 * 202,559 elements): unreadable references, elements shared by two parents,
 * elements without `/S`, an MCID without a `/Pg`, and content items an
 * ancestor's `/Pg` would have placed occur **zero** times. The corpus cannot
 * show these detectors work; the fixtures in `tests/helpers/struct-trees.ts`
 * do.
 */

import type { CosDict, CosObject, CosRef } from '../cos/types.js';
import { dictGet, dictGetRaw } from '../cos/types.js';
import { MAX_TREE_DEPTH, type TreeResolver, tryResolve } from './tree-walk.js';

/**
 * Everything reading a structure tree can record. Closed on purpose: a caller
 * that switches over it is told by the compiler when a kind is added.
 */
export const STRUCT_TREE_ANOMALY_KINDS = [
  /** `resolve` threw. The walk does not go past it. */
  'unreadable-reference',
  /** A structure element reference met a second time — a cycle, or an element two parents hold. */
  'repeated-reference',
  /** Deeper than {@link MAX_TREE_DEPTH} below the root. */
  'depth-exceeded',
  /** An item of the root's `/K` is not a structure element (R-14.7.2-3). */
  'root-kid-not-element',
  /** An element's `/Type` is present and not `StructElem` (R-14.7.2-19). It is still read as an element. */
  'element-type',
  /** An element's `/S` is absent or not a name (Table 355: required). */
  'structure-type',
  /** A `/K` item is neither an integer nor a dictionary (R-14.7.2-24). */
  'kid-type',
  /** A marked-content reference's `/MCID` is not an integer (Table 357: required). */
  'mcr-mcid',
  /** An object reference's `/Obj` is not an indirect reference (R-14.7.5.3-5). */
  'objr-obj',
  /** A `/Pg` is present and not an indirect reference (R-14.7.2-23, R-14.7.5.2-18, R-14.7.5.3-3). */
  'pg-not-indirect',
  /** A marked-content item has no `/Pg`, neither its own nor its element's (R-14.7.2-23, R-14.7.5.2-19). */
  'mcid-without-page',
] as const;

/** One of {@link STRUCT_TREE_ANOMALY_KINDS}. */
export type StructTreeAnomalyKind = (typeof STRUCT_TREE_ANOMALY_KINDS)[number];

/** One thing the walk found that Tables 354, 355, 357 and 358 do not allow. */
export interface StructTreeAnomaly {
  readonly kind: StructTreeAnomalyKind;
  /**
   * The reference that could not be followed, or the structure element the
   * finding is about. Null when that element is a direct object, or the
   * finding is about the structure tree root.
   */
  readonly ref: CosRef | null;
  /** The element's position in {@link StructTreeReading.elements}; null when the finding is not inside one. */
  readonly element: number | null;
  readonly message: string;
}

/** A marked-content sequence an element holds: an integer in `/K`, or a marked-content reference. */
export interface StructMarkedContentKid {
  readonly kind: 'mcid';
  /** The marked-content identifier. Null when a marked-content reference has no integer `/MCID`. */
  readonly mcid: number | null;
  /** The page the content is on. Null when neither the reference nor the element has a `/Pg`. */
  readonly page: CosRef | null;
  /** Where `page` was read from. An ancestor element is never the source. */
  readonly pageFrom: 'mcr' | 'element' | null;
  /**
   * `/Stm` exactly as the marked-content reference holds it: the content
   * stream the sequence is in when that is not the page's (R-14.7.5.2-22).
   * Null for an integer item and for a reference without `/Stm`.
   */
  readonly stream: CosObject | null;
  /** The marked-content reference dictionary; null for an integer item. */
  readonly mcr: CosDict | null;
}

/** A whole PDF object an element holds as a content item (§14.7.5.3). */
export interface StructObjectKid {
  readonly kind: 'object';
  /** `/Obj`. Null when it is not an indirect reference. */
  readonly object: CosRef | null;
  readonly page: CosRef | null;
  readonly pageFrom: 'objr' | 'element' | null;
  /** The object reference dictionary. */
  readonly objr: CosDict;
}

/** A child structure element, by its position in {@link StructTreeReading.elements}. */
export interface StructElementKid {
  readonly kind: 'element';
  readonly index: number;
}

/** One item of a structure element's `/K` (Table 355). */
export type StructKid = StructElementKid | StructMarkedContentKid | StructObjectKid;

/** One structure element, as the walk met it. */
export interface StructElementNode {
  /** Position in {@link StructTreeReading.elements}. */
  readonly index: number;
  /** The reference the element was reached through; null for a direct object. */
  readonly ref: CosRef | null;
  /** The parent element's position; null directly under the structure tree root. */
  readonly parent: number | null;
  /** 0 directly under the structure tree root. */
  readonly depth: number;
  /** One past the last descendant: the descendants are `elements[index + 1 .. end - 1]`. */
  readonly end: number;
  /** The element's dictionary, for everything this walk does not read (`/Alt`, `/ActualText`, `/Lang`, `/A`, `/C`, …). */
  readonly dict: CosDict;
  /** `/S`. Null when it is absent or not a name. */
  readonly structureType: string | null;
  /** The element's own `/Pg`. Never an ancestor's. */
  readonly page: CosRef | null;
  /** The items of `/K`, content items and child elements together, in the order `/K` holds them. */
  readonly kids: readonly StructKid[];
}

/** What {@link readStructTree} found. */
export interface StructTreeReading {
  /**
   * Whether there was a structure tree root dictionary to read. False for an
   * absent or unreadable root — nothing is claimed about a tree never seen.
   */
  readonly reached: boolean;
  /** Every structure element, in depth-first order: a parent before its children, siblings in `/K` order. */
  readonly elements: readonly StructElementNode[];
  readonly anomalies: readonly StructTreeAnomaly[];
}

/** {@link indexStructTreePages}: where the content of each element is, and which elements have content on each page. */
export interface StructTreePageIndex {
  /**
   * For each element, by position: the pages its own content items and those
   * of its descendants are on, each once, in the order first met.
   */
  readonly byElement: readonly (readonly CosRef[])[];
  /**
   * For each page ({@link structPageKey}): the elements that hold a content
   * item on it in their own `/K`, in depth-first order. Ancestors are not
   * listed.
   */
  readonly byPage: ReadonlyMap<string, readonly number[]>;
}

/** The key {@link StructTreePageIndex.byPage} files a page under. */
export function structPageKey(page: CosRef): string {
  return `${page.objectNumber} ${page.generationNumber}`;
}

const describe = (ref: CosRef | null): string =>
  ref === null ? 'a direct object' : `object ${ref.objectNumber} ${ref.generationNumber}`;

/** Mutable while the walk runs; handed out as {@link StructElementNode}. */
interface Building {
  index: number;
  ref: CosRef | null;
  parent: number | null;
  depth: number;
  end: number;
  dict: CosDict;
  structureType: string | null;
  page: CosRef | null;
  kids: StructKid[];
}

interface Frame {
  /** Null for the structure tree root. */
  readonly node: Building | null;
  readonly items: readonly CosObject[];
  next: number;
  /** `/Pg` is absent from the element (as opposed to present and malformed). */
  readonly pageAbsent: boolean;
  /** `mcid-without-page` has been recorded for this element. */
  noted: boolean;
}

/**
 * Read a structure tree from its root downward. `structTreeRoot` is the
 * catalog's `/StructTreeRoot` value, a reference or the dictionary itself.
 *
 * Never throws for what the file contains. A reference that cannot be read, a
 * structure element met a second time and a branch deeper than
 * {@link MAX_TREE_DEPTH} stop the walk at that point and are recorded; the
 * rest of the tree is still read.
 *
 * The walk keeps its own stack: S1000D Issue 4.2 has 202,559 elements, and a
 * file may nest them as deep as it likes.
 */
export async function readStructTree(
  reader: TreeResolver,
  structTreeRoot: CosObject | undefined,
): Promise<StructTreeReading> {
  const elements: Building[] = [];
  const anomalies: StructTreeAnomaly[] = [];
  const seen = new Set<string>();

  const note = (
    kind: StructTreeAnomalyKind,
    ref: CosRef | null,
    element: number | null,
    message: string,
  ): void => {
    anomalies.push({ kind, ref, element, message });
  };

  const root = await tryResolve(reader, structTreeRoot);
  if (root.state !== 'value' || root.value.kind !== 'dict') {
    if (root.state === 'unreadable') {
      const at = structTreeRoot?.kind === 'ref' ? structTreeRoot : null;
      note('unreadable-reference', at, null, 'the structure tree root could not be read');
    }
    return { reached: false, elements, anomalies };
  }

  /** `/K` as a list of items, each as the file holds it (references not followed). */
  const itemsOf = async (dict: CosDict, node: Building | null): Promise<readonly CosObject[]> => {
    const raw = dictGetRaw(dict, 'K');
    const got = await tryResolve(reader, raw);
    if (got.state === 'unreadable') {
      const at = raw?.kind === 'ref' ? raw : (node?.ref ?? null);
      note(
        'unreadable-reference',
        at,
        node?.index ?? null,
        `/K of ${where(node)} could not be read`,
      );
      return [];
    }
    if (got.state === 'absent') {
      return [];
    }
    // A single item is kept as written, so that a reference keeps its number.
    return got.value.kind === 'array' ? got.value.items : [raw as CosObject];
  };

  const where = (node: Building | null): string =>
    node === null ? 'the structure tree root' : `element ${node.index} (${describe(node.ref)})`;

  /** A `/Pg` entry: the reference, or why there is none. */
  const pageOf = (
    dict: CosDict,
    node: Building,
    owner: string,
  ): { page: CosRef | null; absent: boolean } => {
    const raw = dictGet(dict, 'Pg');
    if (raw === undefined) {
      return { page: null, absent: true };
    }
    if (raw.kind === 'ref') {
      return { page: raw, absent: false };
    }
    note(
      'pg-not-indirect',
      node.ref,
      node.index,
      `/Pg of ${owner} in ${where(node)} is a ${raw.kind}, not an indirect reference`,
    );
    return { page: null, absent: false };
  };

  const nameOf = async (value: CosObject | undefined): Promise<string | null> => {
    const got = await tryResolve(reader, value);
    return got.state === 'value' && got.value.kind === 'name' ? got.value.value : null;
  };

  const withoutPage = (frame: Frame, node: Building): void => {
    if (frame.noted) return;
    frame.noted = true;
    note(
      'mcid-without-page',
      node.ref,
      node.index,
      `${where(node)} holds marked content and has no /Pg for it`,
    );
  };

  /** Start an element: read what the walk reads of it and queue its `/K`. */
  const open = async (
    dict: CosDict,
    ref: CosRef | null,
    parent: Building | null,
    typeName: string | null,
    hasType: boolean,
  ): Promise<Frame> => {
    const node: Building = {
      index: elements.length,
      ref,
      parent: parent?.index ?? null,
      depth: parent === null ? 0 : parent.depth + 1,
      end: elements.length + 1,
      dict,
      structureType: null,
      page: null,
      kids: [],
    };
    elements.push(node);
    if (hasType && typeName !== 'StructElem') {
      note(
        'element-type',
        ref,
        node.index,
        `/Type of ${where(node)} is not StructElem; it is read as a structure element`,
      );
    }
    node.structureType = await nameOf(dictGetRaw(dict, 'S'));
    if (node.structureType === null) {
      note('structure-type', ref, node.index, `${where(node)} has no /S that is a name`);
    }
    const own = pageOf(dict, node, 'the element');
    node.page = own.page;
    return {
      node,
      items: await itemsOf(dict, node),
      next: 0,
      pageAbsent: own.absent,
      noted: false,
    };
  };

  const stack: Frame[] = [
    { node: null, items: await itemsOf(root.value, null), next: 0, pageAbsent: true, noted: false },
  ];

  while (stack.length > 0) {
    const frame = stack[stack.length - 1] as Frame;
    const node = frame.node;
    if (frame.next >= frame.items.length) {
      if (node !== null) node.end = elements.length;
      stack.pop();
      continue;
    }
    const item = frame.items[frame.next] as CosObject;
    frame.next += 1;
    const itemRef = item.kind === 'ref' ? item : null;

    const got = await tryResolve(reader, item);
    if (got.state === 'unreadable') {
      note(
        'unreadable-reference',
        itemRef ?? node?.ref ?? null,
        node?.index ?? null,
        `a /K item of ${where(node)} could not be read`,
      );
      continue;
    }
    if (got.state === 'absent') {
      // An undefined reference is the null object (R-7.3.10-13): no item.
      continue;
    }
    const value = got.value;

    if (value.kind === 'integer') {
      if (node === null) {
        note('root-kid-not-element', itemRef, null, 'the root /K holds an integer');
        continue;
      }
      node.kids.push({
        kind: 'mcid',
        mcid: value.value,
        page: node.page,
        pageFrom: node.page === null ? null : 'element',
        stream: null,
        mcr: null,
      });
      if (node.page === null && frame.pageAbsent) withoutPage(frame, node);
      continue;
    }

    if (value.kind !== 'dict') {
      if (node === null) {
        note('root-kid-not-element', itemRef, null, `the root /K holds a ${value.kind}`);
      } else {
        note(
          'kid-type',
          node.ref,
          node.index,
          `a /K item of ${where(node)} is a ${value.kind}, neither an integer nor a dictionary`,
        );
      }
      continue;
    }

    const typeRaw = dictGet(value, 'Type');
    const typeName = await nameOf(typeRaw);

    if (typeName === 'MCR' || typeName === 'OBJR') {
      if (node === null) {
        note(
          'root-kid-not-element',
          itemRef,
          null,
          `the root /K holds a /Type /${typeName} dictionary`,
        );
        continue;
      }
      const own = pageOf(
        value,
        node,
        typeName === 'MCR' ? 'a marked-content reference' : 'an object reference',
      );
      const page = own.page ?? node.page;
      const fromElement = own.page === null && node.page !== null;
      if (typeName === 'MCR') {
        const mcid = await tryResolve(reader, dictGetRaw(value, 'MCID'));
        const integer =
          mcid.state === 'value' && mcid.value.kind === 'integer' ? mcid.value.value : null;
        if (integer === null) {
          note(
            'mcr-mcid',
            node.ref,
            node.index,
            `a marked-content reference in ${where(node)} has no integer /MCID`,
          );
        }
        node.kids.push({
          kind: 'mcid',
          mcid: integer,
          page,
          pageFrom: own.page !== null ? 'mcr' : fromElement ? 'element' : null,
          stream: dictGet(value, 'Stm') ?? null,
          mcr: value,
        });
        if (page === null && own.absent && frame.pageAbsent) withoutPage(frame, node);
      } else {
        const object = dictGet(value, 'Obj');
        if (object?.kind !== 'ref') {
          note(
            'objr-obj',
            node.ref,
            node.index,
            `an object reference in ${where(node)} has no /Obj that is an indirect reference`,
          );
        }
        node.kids.push({
          kind: 'object',
          object: object?.kind === 'ref' ? object : null,
          page,
          pageFrom: own.page !== null ? 'objr' : fromElement ? 'element' : null,
          objr: value,
        });
      }
      continue;
    }

    // Any other dictionary is a structure element (R-14.7.2-26).
    if (itemRef !== null) {
      const key = `${itemRef.objectNumber} ${itemRef.generationNumber}`;
      if (seen.has(key)) {
        note(
          'repeated-reference',
          itemRef,
          node?.index ?? null,
          `${describe(itemRef)} was met a second time, in /K of ${where(node)}`,
        );
        continue;
      }
      seen.add(key);
    }
    const depth = node === null ? 0 : node.depth + 1;
    if (depth > MAX_TREE_DEPTH) {
      note(
        'depth-exceeded',
        itemRef,
        node?.index ?? null,
        `the structure tree is deeper than ${MAX_TREE_DEPTH} below ${where(node)}`,
      );
      continue;
    }
    const child = await open(value, itemRef, node, typeName, typeRaw !== undefined);
    if (node !== null) {
      node.kids.push({ kind: 'element', index: (child.node as Building).index });
    }
    stack.push(child);
  }

  return { reached: true, elements, anomalies };
}

/**
 * From a tree already read: the pages each element's content is on, its
 * descendants' included, and the elements that hold content on each page.
 *
 * Reads nothing — no `resolve`, no parent tree (§14.7.5.4). A content item
 * with no page ({@link StructMarkedContentKid.page} null) is in neither list.
 * What `byPage` gives for a page is therefore what the structure tree says is
 * on it, which is not always what the parent tree says: S1000D Issue 4.2 has
 * 3,028 content items claimed by an element the parent tree does not name.
 */
export function indexStructTreePages(tree: StructTreeReading): StructTreePageIndex {
  const { elements } = tree;
  const byElement: (readonly CosRef[])[] = new Array(elements.length);
  const byPage = new Map<string, number[]>();
  const empty: readonly CosRef[] = [];

  // A child always has a greater index than its parent, so going backward
  // meets every child before the element that holds it.
  for (let i = elements.length - 1; i >= 0; i--) {
    const node = elements[i] as StructElementNode;
    let pages: CosRef[] | null = null;
    let borrowed: readonly CosRef[] | null = null;
    let keys: Set<string> | null = null;
    let lastOwn: string | null = null;

    const add = (page: CosRef, key: string): void => {
      if (pages === null) {
        pages = borrowed === null ? [] : [...borrowed];
        keys = new Set(pages.map(structPageKey));
        borrowed = null;
      }
      if (!(keys as Set<string>).has(key)) {
        (keys as Set<string>).add(key);
        pages.push(page);
      }
    };

    for (const kid of node.kids) {
      if (kid.kind === 'element') {
        const below = byElement[kid.index] as readonly CosRef[];
        if (below.length === 0) continue;
        if (pages === null && borrowed === null) {
          // Most elements have their content on one child's pages: share the list.
          borrowed = below;
          continue;
        }
        for (const page of below) add(page, structPageKey(page));
        continue;
      }
      if (kid.page === null) continue;
      const key = structPageKey(kid.page);
      add(kid.page, key);
      if (key !== lastOwn) {
        lastOwn = key;
        const holders = byPage.get(key);
        if (holders === undefined) {
          byPage.set(key, [i]);
        } else if (holders[holders.length - 1] !== i) {
          holders.push(i);
        }
      }
    }
    byElement[i] = pages ?? borrowed ?? empty;
  }

  // Filled going backward; turn each list to depth-first order.
  for (const holders of byPage.values()) holders.reverse();
  return { byElement, byPage };
}
