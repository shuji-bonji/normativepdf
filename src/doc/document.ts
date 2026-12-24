/**
 * The document as something that can be changed and written back.
 *
 * `PdfDocument` reads; it is lazy, cached and immutable. This wraps it with a
 * layer holding only the objects that were touched, and two exits: rewrite the
 * whole file, or append an incremental update.
 *
 * **Why an overlay rather than a materialised object table.** Three reasons,
 * each of which is already an acceptance criterion somewhere:
 *
 *   1. `appendUpdate` asks for "the objects this update writes" (§7.5.6). An
 *      overlay *is* that set. Materialising everything means computing a
 *      difference afterwards, and a difference computed wrongly puts objects
 *      into a revision that never changed.
 *   2. ADR-0005 makes "the original bytes survive byte for byte" the first
 *      thing to measure about an update. An overlay never touches them.
 *   3. Laziness is about reach, not speed. The corpus holds specimens of
 *      several megabytes, and specimens whose `/Info` points at an object that
 *      does not exist. Reading everything up front would fail to open a file
 *      over an object nobody asked for.
 *
 * **What this deliberately does not do.** No `addPage`, no drawing, no layout:
 * DESIGN §5 keeps the authoring layer above the library, and ADR-0007 §1 draws
 * the line here. Page-tree semantics (`/Count`, inheritance, the duplicate and
 * `/Parent` rules of §7.7.3) arrive in the next step; this layer holds the
 * graph and the two exits.
 */

import type { CosDict, CosObject, CosRef } from '../cos/types.js';
import { dictGet } from '../cos/types.js';
import type { RandomBytes } from '../encrypt/standard-handler-writer.js';
import {
  headOf,
  type ObjectHead,
  PdfDocument,
  parsePdf,
  TruncatedHistoryError,
} from '../file/file-parser.js';
import type { WritableObject, WriteFileOptions } from '../serialize/file-writer.js';
import { collectObjects, writeFile } from '../serialize/file-writer.js';
import type {
  AppendUpdateInput,
  AppendUpdateResult,
  AppendUpdateSectionResult,
  AppendUpdateToOptions,
  DeletedObject,
} from '../serialize/incremental.js';
import { appendUpdateSection, appendUpdateTo } from '../serialize/incremental.js';
import type { ByteInput } from '../syntax/byte-source.js';
import type { PageEntry, PageTree } from './page-tree.js';
import {
  checkPageTree,
  countCorrections,
  inheritedAttribute,
  PageTreeError,
  readPageTree,
  withCount,
} from './page-tree.js';

/** Options of `PdfDocumentEditor.appendUpdate` and `appendUpdateSection`. */
export type EditorUpdateOptions = Pick<AppendUpdateInput, 'xref'> & {
  /**
   * Source of the initialization vectors for an encrypted document's update
   * (SPEC-NORMATIVEPDF-DOC-007). Without it an encrypted document is refused,
   * as before. It has no default: §7.6.3.3 wants random vectors, and DESIGN
   * §4.1 keeps the library's output independent of randomness it picked itself.
   */
  readonly random?: RandomBytes;
};

/**
 * Overlay key.
 *
 * 🔴 The generation belongs in the key. Measured over veraPDF-corpus
 * (2026-08-14): no page tree anywhere in it holds a reference whose generation
 * is not 0 — 15,834 references, all generation 0 — but the cross-reference
 * tables hold **12 in-use entries at generations 1 to 6, across two
 * specimens**. Keying by object number alone therefore looks correct on every
 * page-tree test and hands back the wrong object on those two files.
 */
type Key = `${number} ${number}`;
const keyOf = (objectNumber: number, generationNumber: number): Key =>
  `${objectNumber} ${generationNumber}`;

/** Object number the catalog takes in a document made by `create` (§7.7.2). */
const CREATED_CATALOG = 1;
/** Object number the root page-tree node takes in a document made by `create`. */
const CREATED_PAGES = 2;

/** Options for creating a document from nothing (an empty catalog and page tree). */
export interface CreateOptions {
  /**
   * Header version to write, `1.n` or `2.n` (§7.5.2). Defaults to `"1.7"`
   * rather than the newest: a document says which version it needs, and a
   * container that has nothing in it yet needs none of 2.0.
   */
  readonly version?: string;
}

/**
 * The mutable layer over a parsed document — or over nothing, for a
 * document made by `create`. Changes are staged per object number; the
 * parsed `base` stays immutable, and the staged state is what the
 * serializers (full rewrite or incremental update, §7.5.6) read.
 */
export class PdfDocumentEditor {
  /** The file as read. Immutable, and shared with anything else reading it. */
  readonly base: PdfDocument;

  /**
   * Whether there is a file underneath. `false` for a document made by
   * `create`, whose `base` is an empty stand-in rather than something read.
   *
   * This is not bookkeeping: `appendUpdate` writes a revision *after* bytes
   * that already exist (§7.5.6), and there are none here.
   */
  readonly opened: boolean;

  readonly #changed = new Map<Key, WritableObject>();
  readonly #deleted = new Map<Key, DeletedObject>();
  /** Trailer entries this session set, laid over the ones that were read. */
  readonly #trailer = new Map<string, CosObject>();
  readonly #trailerRemoved = new Set<string>();
  /** Object numbers that are referenced anywhere, filled in on first allocate. */
  #referenced: Set<number> | null = null;
  #nextNumber: number | null = null;

  private constructor(base: PdfDocument, opened: boolean) {
    this.base = base;
    this.opened = opened;
  }

  /**
   * Open a file to edit: the whole file, or a source to read it from
   * (SPEC-NORMATIVEPDF-DOC-002). With a source, `appendUpdateSection` writes
   * an update without reading the whole file.
   */
  static async open(bytes: ByteInput): Promise<PdfDocumentEditor> {
    return new PdfDocumentEditor(await parsePdf(bytes), true);
  }

  /** Wrap a document that has already been read. */
  static of(base: PdfDocument): PdfDocumentEditor {
    return new PdfDocumentEditor(base, true);
  }

  /**
   * A document with nothing in it but the two objects §7.7 requires before
   * anything else can be attached: the catalog (§7.7.2 Table 29, `/Type
   * /Catalog` and `/Pages`) and the root page-tree node (§7.7.3.2 Table 30,
   * `/Type /Pages` with an empty `/Kids` and `/Count 0`).
   *
   * **Why an empty tree and not no tree.** `/Pages` is Required in Table 29,
   * so a catalog without one is already outside the specification; a container
   * that starts there would make the first thing every caller does be
   * repairing it. `/Count 0` is consistent with an empty `/Kids` — the state
   * R-7.7.3.2-8 asks a writer to maintain — so the empty document satisfies
   * `checkPageTree` before anyone touches it, and `save` on it writes a
   * readable zero-page file rather than throwing.
   *
   * **What this does not do.** No page is added, nothing is drawn, no font is
   * embedded: ADR-0007 §1 keeps the authoring layer (c) above the library.
   * This is the (a) graph container, reached from empty instead of from bytes.
   *
   * `appendUpdate` is refused on the result. §7.5.6 defines an update as a
   * section appended to the file it updates, and there is no such file here.
   */
  static create(options: CreateOptions = {}): PdfDocumentEditor {
    const version = options.version ?? '1.7';
    if (!/^[12]\.[0-9]$/.test(version)) {
      throw new RangeError(
        `file header shall be %PDF-1.n or %PDF-2.n with n a single digit (§7.5.2); got ${version}`,
      );
    }

    const root: CosRef = {
      kind: 'ref',
      objectNumber: CREATED_CATALOG,
      generationNumber: 0,
    };
    const trailer: CosDict = {
      kind: 'dict',
      entries: new Map<string, CosObject>([
        // Table 15 defines /Size as one greater than the highest object number
        // used in the file. `writeFile` recomputes it, but `allocate` reads it
        // as the floor, so it has to be right here too.
        ['Size', { kind: 'integer', value: CREATED_PAGES + 1 }],
        ['Root', root],
      ]),
    };

    // An empty stand-in: no bytes, no cross-reference entries, and a chain
    // that is complete because there is nothing below it. Every read falls
    // through to the overlay, which is where the two objects below live.
    const base = new PdfDocument(new Uint8Array(0), 0, version, version, trailer, new Map(), {
      kind: 'complete',
    });
    const editor = new PdfDocumentEditor(base, false);

    editor.set(CREATED_PAGES, {
      kind: 'dict',
      entries: new Map<string, CosObject>([
        ['Type', { kind: 'name', value: 'Pages' }],
        ['Kids', { kind: 'array', items: [] }],
        ['Count', { kind: 'integer', value: 0 }],
      ]),
    });
    editor.set(CREATED_CATALOG, {
      kind: 'dict',
      entries: new Map<string, CosObject>([
        ['Type', { kind: 'name', value: 'Catalog' }],
        ['Pages', { kind: 'ref', objectNumber: CREATED_PAGES, generationNumber: 0 }],
      ]),
    });
    return editor;
  }

  /** The reference naming the catalog of a document made by `create`. */
  static get catalogRef(): CosRef {
    return { kind: 'ref', objectNumber: CREATED_CATALOG, generationNumber: 0 };
  }

  /** The reference naming the root page-tree node of a document made by `create`. */
  static get rootPagesRef(): CosRef {
    return { kind: 'ref', objectNumber: CREATED_PAGES, generationNumber: 0 };
  }

  // -------------------------------------------------------------- reading

  /**
   * The object as it stands now: the overlay if it was touched, otherwise the
   * file. A deleted object reads as the null object, which is what §7.3.10
   * says a reference to a free entry means.
   */
  async get(objectNumber: number, generationNumber = 0): Promise<CosObject> {
    const key = keyOf(objectNumber, generationNumber);
    if (this.#deleted.has(key)) {
      return { kind: 'null' };
    }
    const overlaid = this.#changed.get(key);
    if (overlaid !== undefined) {
      return overlaid.object;
    }
    return this.base.getObject(objectNumber, generationNumber);
  }

  /** Follow an indirect reference through the overlay; other objects pass through. */
  async resolve(value: CosObject): Promise<CosObject> {
    if (value.kind !== 'ref') {
      return value;
    }
    return this.get(value.objectNumber, value.generationNumber);
  }

  /**
   * {@link resolve} without the data of a stream (SPEC-NORMATIVEPDF-DOC-004):
   * for a stream, `value` is its dictionary and `isStream` is true. An object
   * set or deleted in this session is read from the overlay.
   */
  async resolveHead(value: CosObject): Promise<ObjectHead> {
    if (value.kind !== 'ref') {
      return headOf(value);
    }
    const key = keyOf(value.objectNumber, value.generationNumber);
    if (this.#deleted.has(key)) {
      return { value: { kind: 'null' }, isStream: false };
    }
    const overlaid = this.#changed.get(key);
    if (overlaid !== undefined) {
      return headOf(overlaid.object);
    }
    return this.base.getObjectHead(value.objectNumber, value.generationNumber);
  }

  /** The document catalog (§7.7.2), reached through `/Root` as Table 15 requires. */
  async getCatalog(): Promise<CosObject> {
    // Read through the overlay: a caller that replaced /Root means the new one.
    const root = dictGet(this.trailer(), 'Root');
    if (root === undefined) {
      throw new Error('trailer has no /Root, so the catalog cannot be reached (§7.5.5 Table 15)');
    }
    return this.resolve(root);
  }

  // -------------------------------------------------------------- page tree

  /** The page tree as it stands now, walked through the overlay (§7.7.3). */
  async pageTree(): Promise<PageTree> {
    return readPageTree(this);
  }

  /** The pages in tree order. */
  async pages(): Promise<readonly PageEntry[]> {
    return (await this.pageTree()).pages;
  }

  /**
   * An inheritable attribute of a page (§7.7.3.4): the page's own value, else
   * the nearest ancestor that has one, taken whole and never merged.
   */
  async pageAttribute(index: number, key: string): Promise<CosObject | undefined> {
    const pages = await this.pages();
    const page = pages[index];
    if (page === undefined) {
      throw new RangeError(`the document has ${pages.length} page(s); asked for index ${index}`);
    }
    return inheritedAttribute(page, key);
  }

  // -------------------------------------------------------------- writing

  /** Put an object in place of whatever that number and generation held. */
  set(objectNumber: number, object: CosObject, generationNumber = 0): void {
    if (objectNumber < 1) {
      throw new RangeError(`object number shall be positive (§7.3.10); got ${objectNumber}`);
    }
    const key = keyOf(objectNumber, generationNumber);
    this.#deleted.delete(key);
    this.#changed.set(key, { objectNumber, generationNumber, object });
    this.#referenced?.add(objectNumber);
  }

  /**
   * Store a new object and return the reference that names it.
   *
   * **The number has to clear references as well as definitions.** Taking
   * "highest defined number + 1" is the obvious rule and it is wrong: a file
   * may refer to an object it never defines, and giving that number to
   * something new makes the dangling reference resolve to it. Measured over
   * veraPDF-corpus (2026-08-14) this happens in **one specimen out of 2,890** —
   * `6-2-11-4-1-t01-fail-a.pdf`, which refers to object 21 while the highest
   * the file defines is 20. One specimen, and the failure is silent, so the
   * scan is worth its cost: pdf-writer-mcp shipped the cheap rule and qpdf
   * answered `operation for dictionary attempted on object of type stream`.
   *
   * The scan happens here rather than in `open`, so a session that only reads
   * or only replaces existing objects never pays for it.
   *
   * 🔴 **Numbers this session already wrote with `set` are covered too**, but
   * not by this loop — `#scanReferences` adds every `#changed` object number
   * to the set, and `set` keeps adding once the set exists. A document built
   * from `create()` writes everything with `set`, so this is the path that
   * keeps `allocate` from handing back a number it already holds.
   */
  async allocate(object: CosObject): Promise<CosRef> {
    if (this.#referenced === null) {
      this.#referenced = await this.#scanReferences();
    }
    let number = this.#nextNumber ?? this.#floor();
    while (this.#referenced.has(number) || this.base.xref.has(number)) {
      number += 1;
    }
    this.#nextNumber = number + 1;
    this.set(number, object, 0);
    return { kind: 'ref', objectNumber: number, generationNumber: 0 };
  }

  /**
   * The lowest number `allocate` may consider.
   *
   * 🔴 `/Size` is not decoration here. Table 15 defines it as "1 greater than
   * the highest object number used in the file", **the whole file** — every
   * revision, not the ones this parser managed to read. On a document whose
   * history is truncated the two differ enormously: the five-signature
   * specimen's newest section names eight objects (1, 107, 109, 110, 151–153)
   * while `/Size` is 154. Starting from what was read hands out object 3,
   * which an unread revision already defines, and the incremental update then
   * silently replaces it. Starting from `/Size` cannot.
   */
  #floor(): number {
    const size = dictGet(this.base.trailer, 'Size');
    const declared = size?.kind === 'integer' ? size.value : 1;
    // 🔴 `Math.max(...keys)` にしない。引数は呼び出しのスタックに積まれるので、項目が
    // 十数万の文書（S1000D Issue 4.2 の 290,178）で RangeError になる（#8）
    let floor = Math.max(1, declared);
    for (const number of this.base.xref.keys()) if (number > floor) floor = number;
    return floor;
  }

  /**
   * Mark an object free (§7.5.6). §7.5.4 requires the recorded generation to
   * be "incremented by 1 to indicate the generation number to be used the next
   * time an object with that object number is created", so the caller names
   * the generation being retired and this adds the one.
   */
  delete(objectNumber: number, generationNumber = 0): void {
    const key = keyOf(objectNumber, generationNumber);
    this.#changed.delete(key);
    this.#deleted.set(key, { objectNumber, generationNumber: generationNumber + 1 });
  }

  /**
   * Set a trailer entry (§7.5.5 Table 15).
   *
   * **Why this is here at all.** L2 deliberately left the trailer alone: its
   * acceptance was "load, change nothing, save", which needs no trailer edit,
   * and a half-built one that worked on `save` but not on `appendUpdate` would
   * be worse than none. The generation path is what forced it — a document
   * built from nothing has to write its own `/Info` and `/ID`, both of which
   * live in the trailer, and `/ID` is Required in PDF 2.0.
   *
   * So it is here for both exits: `save` merges these over the trailer that was
   * read, and `appendUpdate` carries the merged result into the appended
   * section, which is how §7.5.6 says `/Root`, `/Info` and `/ID` change.
   *
   * Two keys are refused rather than accepted and then ignored:
   *
   * - `/Size` is derived. Table 15 defines it over "the combination of the
   *   original section and all update sections", and both writers recompute it.
   *   Accepting a value here would let a caller believe theirs was written.
   * - `/Prev` names the offset of the previous section, which is a fact about
   *   where bytes landed. `save` writes a single section and drops it;
   *   `appendUpdate` sets it from the offset it just measured.
   */
  setTrailerEntry(key: string, value: CosObject): void {
    if (key === 'Size' || key === 'Prev') {
      throw new RangeError(
        `/${key} is derived by the writer, not set by the caller (§7.5.5 Table 15); ` +
          (key === 'Size'
            ? 'it is recomputed over every section of the file'
            : 'it is the offset of the previous section, known only once the bytes are placed'),
      );
    }
    this.#trailer.set(key, value);
    this.#trailerRemoved.delete(key);
  }

  /**
   * Remove a trailer entry (§7.5.5 Table 15).
   *
   * `setTrailerEntry` can only overwrite. Writing `null` is not the same act:
   * §7.3.7 says a dictionary entry whose value is null is treated as absent,
   * but the key is still there in the bytes, and a reader that asks whether the
   * key is present — as a PDF/A-4 checker does for the document information
   * dictionary — sees it. Removing it has to remove it.
   *
   * Three keys are refused, for the same reason `setTrailerEntry` refuses two:
   *
   * - `/Root` is Required (Table 15). A file without it has no catalog and
   *   cannot be read at all.
   * - `/Size` is Required and derived; both writers recompute it.
   * - `/Prev` is the offset of the previous section, written by `appendUpdate`
   *   from the offset it measured. `save` drops it on its own.
   *
   * Removing a key that is not there is not an error: the post-condition is
   * "the trailer does not carry this key", and it already holds.
   */
  removeTrailerEntry(key: string): void {
    if (key === 'Root' || key === 'Size' || key === 'Prev') {
      throw new RangeError(
        `/${key} cannot be removed from the trailer (§7.5.5 Table 15): ` +
          (key === 'Root'
            ? 'it is Required — without it the file has no catalog'
            : key === 'Size'
              ? 'it is Required and recomputed by the writer over every section'
              : 'it is the offset of the previous section, written by appendUpdate'),
      );
    }
    this.#trailer.delete(key);
    this.#trailerRemoved.add(key);
  }

  /** The trailer as it stands: what was read, with anything set laid over it. */
  trailer(): CosDict {
    if (this.#trailer.size === 0 && this.#trailerRemoved.size === 0) {
      return this.base.trailer;
    }
    const entries = new Map(this.base.trailer.entries);
    for (const key of this.#trailerRemoved) entries.delete(key);
    for (const [key, value] of this.#trailer) entries.set(key, value);
    return { kind: 'dict', entries };
  }

  /** Everything the overlay holds, in object-number order. */
  changed(): readonly WritableObject[] {
    return [...this.#changed.values()].sort((a, b) => a.objectNumber - b.objectNumber);
  }

  /** Everything marked free, in object-number order. */
  deleted(): readonly DeletedObject[] {
    return [...this.#deleted.values()].sort((a, b) => a.objectNumber - b.objectNumber);
  }

  /** Whether anything has been touched. */
  get dirty(): boolean {
    // A trailer-only change counts. §7.5.6 describes an update as a section
    // naming what changed, and replacing /Info or /ID is a change even when no
    // indirect object moved — refusing it as "nothing happened" would be wrong.
    return (
      this.#changed.size > 0 ||
      this.#deleted.size > 0 ||
      this.#trailer.size > 0 ||
      this.#trailerRemoved.size > 0
    );
  }

  // -------------------------------------------------------------- exits

  /**
   * Write the whole file again as a single revision.
   *
   * The header version defaults to the file's *header* version rather than its
   * effective one, for the reason `writeFile` gives: a catalog `/Version` that
   * raised the effective version travels with the catalog, so deriving the
   * header from it would upgrade the file without being asked.
   */
  async save(options: WriteFileOptions = {}): Promise<Uint8Array> {
    // 🔴 A file whose /Prev chain could not be walked to the end still holds
    // revisions below the ones that were read, and the objects they define are
    // not in `xref`. Writing the whole file again would drop them without
    // saying so — the references pointing at them would resolve to nothing.
    // `appendUpdate` has no such problem: the old bytes stay where they are.
    // Ten specimens are in this position (2026-08-14), the five-signature
    // `dss-pades-5sigs-doctimestamp.pdf` among them.
    const stop = this.base.chainStop;
    if (stop.kind !== 'complete') {
      throw new TruncatedHistoryError(stop);
    }
    await this.#settlePageTree();
    const objects = new Map<number, WritableObject>();
    for (const object of await collectObjects(this.base)) {
      objects.set(object.objectNumber, object);
    }
    for (const { objectNumber } of this.#deleted.values()) {
      objects.delete(objectNumber);
    }
    for (const object of this.#changed.values()) {
      objects.set(object.objectNumber, object);
    }
    const ordered = [...objects.values()].sort((a, b) => a.objectNumber - b.objectNumber);
    return writeFile(ordered, this.trailer(), {
      version: this.base.headerVersion,
      ...options,
    });
  }

  /**
   * Append what changed as an incremental update (§7.5.6), leaving the
   * original bytes in place.
   *
   * Refuses an empty update rather than writing a revision that says nothing:
   * §7.5.6 describes a section that names the objects the update changed, and
   * a section naming none of them is a revision claiming a change that did not
   * happen.
   */
  async appendUpdate(options: EditorUpdateOptions = {}): Promise<AppendUpdateResult> {
    await this.#prepareUpdate();
    return appendUpdateTo(this.base, this.changed(), this.deleted(), this.#updateOptions(options));
  }
  /**
   * Append what changed as an incremental update, returning only the bytes to
   * add after the file (SPEC-NORMATIVEPDF-DOC-002, SERIALIZE-004). The file
   * followed by `appended` is what `appendUpdate` returns; the file itself is
   * not read in full and not changed. Refuses the same updates `appendUpdate`
   * refuses.
   */
  async appendUpdateSection(options: EditorUpdateOptions = {}): Promise<AppendUpdateSectionResult> {
    await this.#prepareUpdate();
    return appendUpdateSection(
      this.base,
      this.changed(),
      this.deleted(),
      this.#updateOptions(options),
    );
  }

  /**
   * What the two update entry points pass on (SPEC-NORMATIVEPDF-DOC-007).
   * `random` matters only for an encrypted document, where it yields the
   * encryptor; elsewhere it is not used, so the bytes do not depend on it.
   */
  #updateOptions(options: EditorUpdateOptions): AppendUpdateToOptions {
    const { random, ...rest } = options;
    return {
      ...rest,
      trailer: this.trailer(),
      ...(random !== undefined && this.base.encryption !== undefined
        ? { encryptor: this.base.updateEncryptor(random) }
        : {}),
    };
  }

  /** The checks and page-tree settling both update entry points share. */
  async #prepareUpdate(): Promise<void> {
    if (!this.opened) {
      throw new RangeError(
        'an incremental update is a section appended to the file it updates (§7.5.6), and a ' +
          'document made by create() has no such file; use save()',
      );
    }
    // The test is objects, not `dirty`. §7.5.6 describes the appended section by
    // the objects it names, so a section naming none is a revision claiming a
    // change that did not happen — and a trailer edit on its own produces
    // exactly that. It is a real state (replacing /Root or /Info with a
    // reference to an object that already exists changes no object), so it gets
    // its own sentence rather than falling through to a confusing inner error.
    if (this.#changed.size === 0 && this.#deleted.size === 0) {
      throw new RangeError(
        this.#trailer.size === 0 && this.#trailerRemoved.size === 0
          ? 'nothing was changed, so there is no incremental update to append (§7.5.6)'
          : 'only trailer entries were set or removed, so the appended cross-reference section would name ' +
              'no objects (§7.5.6: entries only for objects that have been changed, replaced or ' +
              'deleted). Write the object the entry points at in the same update, or use save()',
      );
    }
    // Deliberately allowed on a truncated history, unlike `save`: the earlier
    // revisions stay exactly where they are, so nothing that was not read can
    // be lost.
    await this.#settlePageTree();
  }

  // -------------------------------------------------------------- internals

  /**
   * Bring the page tree into the state §7.7.3 requires, or refuse to write.
   *
   * Two different things, in the order the specification puts them:
   *
   *   - `/Count` is **recomputed**. R-7.7.3.2-8 makes it the writer's job, and
   *     a node is only rewritten when the value actually differs, so a file
   *     whose counts are already right comes out byte for byte as before.
   *   - everything else is **checked**, and a tree that breaks a rule is
   *     refused. Repairing quietly would leave the caller believing they built
   *     a tree they did not build.
   *
   * A tree that could not be reached is neither corrected nor blamed
   * (ADR-0007 §6): nothing can be said about what was never seen.
   */
  async #settlePageTree(): Promise<void> {
    const tree = await readPageTree(this);
    if (!tree.reached) {
      return;
    }
    const violations = await checkPageTree(this, tree);
    if (violations.length > 0) {
      throw new PageTreeError(violations);
    }
    for (const [objectNumber, { dict, count }] of await countCorrections(this, tree)) {
      this.set(objectNumber, withCount(dict, count));
    }
  }

  /**
   * Every object number referenced anywhere in the file. This is the one
   * operation that reads every object, which is why it is not done on open.
   * It reads each object up to the end of its value — for a stream, up to the
   * end of the dictionary — and not the stream data (SPEC-NORMATIVEPDF-DOC-003).
   */
  async #scanReferences(): Promise<Set<number>> {
    const found = new Set<number>();
    const visit = (value: CosObject): void => {
      switch (value.kind) {
        case 'ref':
          found.add(value.objectNumber);
          return;
        case 'array':
          for (const item of value.items) visit(item);
          return;
        case 'dict':
          for (const item of value.entries.values()) visit(item);
          return;
        case 'stream':
          for (const item of value.dict.entries.values()) visit(item);
          return;
        default:
      }
    };

    visit(this.base.trailer);
    for (const [objectNumber, entry] of this.base.xref) {
      if (objectNumber === 0 || entry.type === 'free' || entry.type === 'unknown') {
        continue;
      }
      const generation = entry.type === 'in-use' ? entry.generation : 0;
      // SPEC-NORMATIVEPDF-DOC-003: references are never inside stream data,
      // so the dictionary of a stream is enough, and nothing read is kept.
      visit((await this.base.getObjectHead(objectNumber, generation)).value);
    }
    for (const object of this.#changed.values()) {
      visit(object.object);
      found.add(object.objectNumber);
    }
    return found;
  }
}
