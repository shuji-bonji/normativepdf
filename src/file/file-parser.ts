/**
 * File-structure parser — ISO 32000-2 §7.5: header, classic
 * cross-reference table, trailer, startxref, and the Prev chain.
 *
 * Scope and stance:
 * - Strict layer (like the object parser): what §7.5 does not permit is an
 *   error. Recovery parsing of broken files is a separate stage-0 layer.
 * - Functional requirements are enforced (header present, table format,
 *   Size/Root available) because nothing works without them. Conformance
 *   checking beyond that is pdf-verify-mcp's job (DESIGN §4.2), not this
 *   parser's.
 * - Cross-reference streams (§7.5.8) and object streams (§7.5.7) are
 *   handled; their decoding makes `parsePdf` and `getObject` async
 *   (ADR-0003). Hybrid-reference files (XRefStm, §7.5.8.4) are read:
 *   the stream's entries fold in behind the table's own, per the search
 *   order the clause prescribes (section → XRefStm → Prev). Demand for
 *   this came from the first consumer (pdf-verify-mcp's revision diff),
 *   not from the corpus — veraPDF-corpus never exercised it.
 *
 * Clause anchors used throughout:
 * - §7.5.2: the file begins with %PDF– and "byte offsets shall be
 *   calculated from the PERCENT SIGN" — arbitrary bytes may precede the
 *   header, so every offset below is relative to `origin`.
 * - §7.5.4: each cross-reference entry is exactly 20 bytes; the 2-byte
 *   EOL is one of SP CR, SP LF, CR LF. Comments are not permitted between
 *   xref and trailer — hence this module reads raw bytes, not tokens.
 * - §7.5.5: trailer dictionary; Size and Root are required (Table 15);
 *   the file ends startxref / offset / %%EOF.
 * - §7.3.10: a reference to an undefined object reads as null
 *   (R-7.3.10-13/14) — applied here, in the resolver, not in the object
 *   parser.
 */

import type { CosDict, CosObject, CosRef } from '../cos/types.js';
import { COS_NULL, dictGet } from '../cos/types.js';
import type { DocumentDecryptor, EncryptionInfo } from '../encrypt/document-decryptor.js';
import type { DocumentEncryptor } from '../encrypt/document-encryptor.js';
import { buildDocumentDecryptor, type DecryptionOptions } from '../encrypt/encrypt-dictionary.js';
import { EncryptionError } from '../encrypt/standard-handler.js';
import type { RandomBytes } from '../encrypt/standard-handler-writer.js';
import { isWhitespace } from '../syntax/byte-classes.js';
import { ByteCursor } from '../syntax/byte-cursor.js';
import {
  type ByteInput,
  indexOfSequence,
  inputLength,
  isByteSource,
  lastIndexOfSequence,
} from '../syntax/byte-source.js';
import {
  ParseError,
  parseIndirectObject,
  parseIndirectObjectHead,
  parseObject,
} from '../syntax/object-parser.js';
import { TokenReader } from '../syntax/token-reader.js';
import { loadObjectStream, objectFromStream, type ParsedObjectStream } from './object-stream.js';
import { parseXrefStreamSection } from './xref-stream.js';

/** §7.5.4 — in-use entry: `nnnnnnnnnn ggggg n`. */
export interface XrefInUse {
  readonly type: 'in-use';
  /** Byte offset from the beginning of the PDF file (i.e. from `origin`). */
  readonly offset: number;
  readonly generation: number;
}

/** §7.5.4 — free entry: `nnnnnnnnnn ggggg f` (first field = next free object number). */
export interface XrefFree {
  readonly type: 'free';
  readonly nextFree: number;
  readonly generation: number;
}

/** §7.5.8.3 Table 18 type 2 — compressed object; generation is implicitly 0. */
export interface XrefCompressed {
  readonly type: 'compressed';
  /** Object number of the object stream holding this object. */
  readonly streamObjectNumber: number;
  /** Index of this object within the object stream (0..N-1). */
  readonly indexInStream: number;
}

/**
 * §7.5.8.3 — an entry type other than 0/1/2 "shall be interpreted as a
 * reference to the null object" (forward compatibility). Recorded so a
 * newer section's unknown entry correctly shadows an older definition.
 */
export interface XrefUnknown {
  readonly type: 'unknown';
  readonly rawType: number;
}

/** One cross-reference entry, discriminated by `type` (§7.5.4; §7.5.8.3 Table 18). */
export type XrefEntry = XrefInUse | XrefFree | XrefCompressed | XrefUnknown;

/**
 * One cross-reference section, kept apart from the others — the unit an
 * incremental update writes (§7.5.6). `parsePdf` merges the chain for
 * object resolution; consumers that need the revisions separated (e.g.
 * revision diffing) read the chain via `readXrefChain` instead.
 */
export interface XrefSection {
  /** Byte offset (from `origin`) this section was addressed at — the value startxref or Prev carried. */
  readonly offset: number;
  /**
   * 'table' = classic table (§7.5.4); 'stream' = cross-reference stream
   * (§7.5.8); 'hybrid' = table whose trailer carries XRefStm (§7.5.8.4) —
   * the stream's entries are folded in behind the table's own.
   */
  readonly kind: 'table' | 'stream' | 'hybrid';
  readonly entries: ReadonlyMap<number, XrefEntry>;
  readonly trailer: CosDict;
  /** Object number of the cross-reference stream itself ('stream'/'hybrid'), else undefined. */
  readonly selfObjectNumber: number | undefined;
}

/**
 * Why the walk up the `/Prev` chain stopped.
 *
 * 🔴 **Three values, not two.** "Reached the end" and "could not go further"
 * are different facts, and collapsing them turns a file whose history is
 * unreadable into one that appears to have none. `dss-pades-5sigs-doctimestamp.pdf`
 * is the standing example: eight revisions and five signatures, with a trailer
 * carrying `/Prev 0`. Swallowing that zero reports one revision and a complete
 * chain; throwing on it refuses a file that is perfectly appendable. Both
 * answers are wrong in the same place, so the reason travels with the result.
 */
export type XrefChainStop =
  /** A trailer with no `/Prev`: the chain ended where it was meant to. */
  | { readonly kind: 'complete' }
  /** `/Prev 0` — no section begins at the origin, so this points nowhere. */
  | { readonly kind: 'prev-zero'; readonly offset: number }
  /** `/Prev` led somewhere that does not hold a cross-reference section. */
  | { readonly kind: 'unreadable'; readonly offset: number; readonly reason: string }
  /** `/Prev` led back to a section already read (§7.5.5 Table 15). */
  | { readonly kind: 'cyclic'; readonly offset: number }
  /** `/Prev` was not a direct integer (§7.5.5 Table 15). */
  | { readonly kind: 'malformed'; readonly offset: number };

/** A walked cross-reference chain, newest section first (§7.5.4/§7.5.6). */
export interface XrefChain {
  /** Byte index of the PERCENT SIGN of %PDF- — the offset origin (§7.5.2). */
  readonly origin: number;
  /** Header version as written (§7.5.2), before any catalog /Version upgrade. */
  readonly headerVersion: string;
  /** The offset the final startxref carried (§7.5.5). */
  readonly startxref: number;
  /** The sections that could be read, newest first. */
  readonly sections: readonly XrefSection[];
  /**
   * Why the walk ended. Anything other than `complete` means older revisions
   * exist that this parser could not read — the objects they define are
   * missing from `sections`, so the document is safe to append to and unsafe
   * to rewrite whole.
   */
  readonly stop: XrefChainStop;
}

/**
 * Raised when a whole-file rewrite is asked of a document whose history could
 * not be read to the end.
 *
 * The two exits differ here and the difference matters: appending leaves every
 * earlier revision byte for byte, so an unreadable one costs nothing, while
 * rewriting emits only the objects that were found. Refusing is the only
 * honest answer — the alternative is a smaller file that lost objects nobody
 * was told about.
 */
export class TruncatedHistoryError extends Error {
  readonly stop: XrefChainStop;

  constructor(stop: XrefChainStop) {
    const where = 'offset' in stop ? ` at offset ${stop.offset}` : '';
    super(
      `the /Prev chain could not be walked to the end (${stop.kind}${where}), so older revisions ` +
        'hold objects this document has not seen; rewriting the file whole would drop them. ' +
        'Append an incremental update instead (§7.5.6), which leaves the earlier revisions in place.',
    );
    this.name = 'TruncatedHistoryError';
    this.stop = stop;
  }
}

const HEADER = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const STARTXREF = [0x73, 0x74, 0x61, 0x72, 0x74, 0x78, 0x72, 0x65, 0x66]; // startxref
const EOF_MARKER = [0x25, 0x25, 0x45, 0x4f, 0x46]; // %%EOF

/**
 * Documents `parsePdf` is currently bootstrapping: the encryption
 * dictionary must be fetched before any decryptor can exist, so exactly
 * one fetch path runs with the trailer saying "encrypted" and no
 * decryptor attached. Every OTHER document in that state refuses
 * `getObject` by name (ADR-0008 decision 3) — two corpus specimens used
 * to hand ciphertext back as if it were plaintext through that gap.
 */
const BOOTSTRAP_DOCS = new WeakSet<PdfDocument>();

/**
 * A parsed PDF file: merged cross-reference information plus an object
 * resolver. Construction validates structure; it does not validate
 * conformance.
 */
export class PdfDocument {
  /**
   * What the document was opened from: the whole file, or a source to read it
   * from (SPEC-NORMATIVEPDF-FILE-010). Objects are parsed from here.
   */
  readonly input: ByteInput;
  #wholeFile: Uint8Array | undefined;
  /** Byte index of the PERCENT SIGN of %PDF- — the offset origin (§7.5.2). */
  readonly origin: number;
  /** Header version as written, e.g. "1.7" (§7.5.2) — before any catalog /Version upgrade. */
  readonly headerVersion: string;
  /**
   * Effective version: the catalog /Version if later than the header
   * (§7.7.2 Table 29; the mechanism for upgrading the version in an
   * incremental update, §7.5.2 NOTE 3), otherwise the header version.
   */
  readonly version: string;
  /** Trailer dictionary of the most recent cross-reference section (§7.5.5). */
  readonly trailer: CosDict;
  /** Merged cross-reference table — newest section wins per object number (§7.5.4/§7.5.6). */
  readonly xref: ReadonlyMap<number, XrefEntry>;
  /**
   * Why the walk up the `/Prev` chain stopped (§7.5.6).
   *
   * Anything other than `complete` means revisions exist below the ones read
   * here, and the objects they define are absent from `xref`. Appending to
   * such a file is safe — the old bytes stay where they are — while rewriting
   * it whole would drop what was never seen.
   */
  readonly chainStop: XrefChainStop;
  /**
   * Encryption facts when the document is encrypted and was opened
   * through `parsePdf` (§7.6) — undefined for unencrypted documents.
   * Observations only; conformance verdicts stay with pdf-verify-mcp.
   */
  readonly encryption: EncryptionInfo | undefined;

  readonly #cache = new Map<string, CosObject>();
  readonly #inFlight = new Set<string>();
  readonly #objStmCache = new Map<number, Promise<ParsedObjectStream>>();
  readonly #decryptor: DocumentDecryptor | undefined;

  constructor(
    bytes: ByteInput,
    origin: number,
    headerVersion: string,
    version: string,
    trailer: CosDict,
    xref: ReadonlyMap<number, XrefEntry>,
    chainStop: XrefChainStop = { kind: 'complete' },
    decryptor?: DocumentDecryptor,
  ) {
    this.input = bytes;
    this.#wholeFile = isByteSource(bytes) ? undefined : bytes;
    this.origin = origin;
    this.headerVersion = headerVersion;
    this.version = version;
    this.trailer = trailer;
    this.xref = xref;
    this.chainStop = chainStop;
    this.#decryptor = decryptor;
    this.encryption = decryptor?.info;
  }

  /**
   * The encryptor for objects an incremental update adds to this document
   * (SPEC-NORMATIVEPDF-ENCRYPT-002). It encrypts with the key the document
   * was opened with; the key itself is not exposed. `random` supplies every
   * initialization vector and has no default, so what an update writes is
   * decided by the caller (DESIGN §4.1).
   *
   * Throws {@link EncryptionError} for a document that is not encrypted, and
   * for encryption this library does not write in an update (ENCRYPT-003).
   */
  updateEncryptor(random: RandomBytes): DocumentEncryptor {
    if (this.#decryptor === undefined) {
      throw new EncryptionError(
        'this document is not encrypted (its trailer has no usable Encrypt entry, §7.5.5 Table 15), ' +
          'so there is nothing to encrypt an update with',
      );
    }
    return this.#decryptor.updateEncryptor(random);
  }

  /**
   * The whole file. For a document opened from a {@link ByteSource}, the first
   * use reads the entire file through `read(0, length)` and keeps it
   * (SPEC-NORMATIVEPDF-FILE-011) — appending an incremental update needs it.
   */
  get bytes(): Uint8Array {
    if (this.#wholeFile === undefined) {
      const source = this.input;
      this.#wholeFile = isByteSource(source) ? source.read(0, source.length).slice() : source;
    }
    return this.#wholeFile;
  }

  /**
   * Fetch the indirect object `objectNumber generationNumber`.
   * Undefined, free, unknown-typed (§7.5.8.3), or generation-mismatched
   * objects read as the null object (R-7.3.10-13/14, R-7.3.10-6).
   * Async because compressed objects live in filtered object streams.
   */
  async getObject(objectNumber: number, generationNumber = 0): Promise<CosObject> {
    // ADR-0008 decision 3: an encrypted document without a decryptor
    // never hands objects out. Before this guard, a classic-table
    // encrypted file (whose parse touches nothing that needs decoding)
    // returned every stream as ciphertext wearing a plaintext face —
    // two corpus specimens did exactly that (isartor-6-1-3-t02-fail-a,
    // PDF_A-2b 6-1-3-t02-fail-a). The one exception is the bootstrap
    // fetch of the encryption dictionary itself, which `parsePdf` marks.
    if (
      this.#decryptor === undefined &&
      !BOOTSTRAP_DOCS.has(this) &&
      dictGet(this.trailer, 'Encrypt') !== undefined
    ) {
      throw new EncryptionError(
        'encrypted PDF: objects cannot be handed out undecrypted (§7.6; ADR-0008). Open the document through parsePdf, which authenticates and attaches decryption',
      );
    }
    const key = `${objectNumber} ${generationNumber}`;
    const cached = this.#cache.get(key);
    if (cached !== undefined) {
      return cached;
    }

    const entry = this.xref.get(objectNumber);
    if (entry === undefined || entry.type === 'free' || entry.type === 'unknown') {
      return COS_NULL;
    }

    if (entry.type === 'in-use') {
      if (entry.generation !== generationNumber) {
        return COS_NULL;
      }
      return this.#parseInUse(key, objectNumber, generationNumber, entry);
    }

    // compressed: the generation number shall be implicitly 0 (§7.5.7)
    if (generationNumber !== 0) {
      return COS_NULL;
    }
    const objStm = await this.#objectStream(entry.streamObjectNumber);
    const object = objectFromStream(
      objStm,
      entry.indexInStream,
      objectNumber,
      entry.streamObjectNumber,
    );
    this.#cache.set(key, object);
    return object;
  }

  /**
   * The value of `objectNumber generationNumber` without the data of a stream
   * (SPEC-NORMATIVEPDF-DOC-003・004). For a stream, `value` is its dictionary
   * and `isStream` is true; the dictionary comes before the keyword `stream`
   * (§7.3.8.1), so the data is never read. Nothing read here is cached.
   *
   * Same answers as {@link getObject} for what it returns: free, unknown and
   * generation-mismatched objects are the null object, an encrypted document
   * without a decryptor refuses, and strings are decrypted. An object already
   * cached, or one inside an object stream (§7.5.7), comes from `getObject`.
   * The stream body is not checked, so a damaged body is not reported here.
   *
   * `PdfDocumentEditor` and `checkPageTree` use it; most callers want `getObject`.
   */
  async getObjectHead(objectNumber: number, generationNumber = 0): Promise<ObjectHead> {
    const key = `${objectNumber} ${generationNumber}`;
    const entry = this.xref.get(objectNumber);
    if (
      this.#cache.has(key) ||
      entry === undefined ||
      entry.type !== 'in-use' ||
      entry.generation !== generationNumber
    ) {
      return headOf(await this.getObject(objectNumber, generationNumber));
    }
    if (
      this.#decryptor === undefined &&
      !BOOTSTRAP_DOCS.has(this) &&
      dictGet(this.trailer, 'Encrypt') !== undefined
    ) {
      // the same refusal as getObject (ADR-0008 decision 3)
      return headOf(await this.getObject(objectNumber, generationNumber));
    }
    const cur = new ByteCursor(this.input);
    cur.seek(this.origin + entry.offset);
    const head = parseIndirectObjectHead(new TokenReader(cur));
    if (head.objectNumber !== objectNumber || head.generationNumber !== generationNumber) {
      throw new ParseError(
        `cross-reference table points object ${objectNumber} ${generationNumber} at a definition of ` +
          `${head.objectNumber} ${head.generationNumber} (§7.5.4: entries specify the byte offset of that object)`,
        this.origin + entry.offset,
      );
    }
    // §7.6.2 and Table 20: a cross-reference stream is not encrypted, its
    // dictionary included — the same exception DocumentDecryptor.transform makes
    // for a whole stream.
    const type = head.object.kind === 'dict' ? dictGet(head.object, 'Type') : undefined;
    const isXrefStream = head.isStream && type?.kind === 'name' && type.value === 'XRef';
    const value =
      this.#decryptor === undefined || isXrefStream
        ? head.object
        : this.#decryptor.transform(head.object, objectNumber, generationNumber);
    return { value, isStream: head.isStream };
  }

  /** Parse an uncompressed in-use object at its recorded offset (synchronous). */
  #parseInUse(
    key: string,
    objectNumber: number,
    generationNumber: number,
    entry: XrefInUse,
  ): CosObject {
    if (this.#inFlight.has(key)) {
      throw new ParseError(
        `cyclic indirect-object dependency at object ${objectNumber} ${generationNumber}`,
        this.origin + entry.offset,
      );
    }
    this.#inFlight.add(key);
    try {
      const cur = new ByteCursor(this.input);
      cur.seek(this.origin + entry.offset);
      const reader = new TokenReader(cur);
      const parsed = parseIndirectObject(reader, {
        resolveStreamLength: (ref: CosRef): number | undefined => this.#resolveLengthSync(ref),
      });
      if (parsed.objectNumber !== objectNumber || parsed.generationNumber !== generationNumber) {
        throw new ParseError(
          `cross-reference table points object ${objectNumber} ${generationNumber} at a definition of ` +
            `${parsed.objectNumber} ${parsed.generationNumber} (§7.5.4: entries specify the byte offset of that object)`,
          this.origin + entry.offset,
        );
      }
      // §7.6.2: strings and streams of an encrypted document are
      // ciphertext at rest — materialisation is where they become the
      // values the rest of the library works with. Objects inside object
      // streams are NOT re-transformed (`objectFromStream` path): the
      // clause excepts "strings that are inside streams", because the
      // container stream was decrypted as a whole.
      const object =
        this.#decryptor === undefined
          ? parsed.object
          : this.#decryptor.transform(parsed.object, objectNumber, generationNumber);
      this.#cache.set(key, object);
      return object;
    } finally {
      this.#inFlight.delete(key);
    }
  }

  /**
   * Synchronous /Length resolution for stream parsing. A Length object
   * stored *inside an object stream* would need async decoding mid-parse;
   * §7.5.7 forbids that placement only for object streams' own Length, so
   * it is conceivable for ordinary streams — rejected explicitly until a
   * real file demands it.
   */
  #resolveLengthSync(ref: CosRef): number | undefined {
    const cached = this.#cache.get(`${ref.objectNumber} ${ref.generationNumber}`);
    if (cached !== undefined) {
      return cached.kind === 'integer' ? cached.value : undefined;
    }
    const entry = this.xref.get(ref.objectNumber);
    if (entry === undefined || entry.type === 'free' || entry.type === 'unknown') {
      return undefined;
    }
    if (entry.type === 'compressed') {
      throw new ParseError(
        `stream Length ${ref.objectNumber} ${ref.generationNumber} R is stored inside an object stream — not supported yet`,
        this.origin,
      );
    }
    if (entry.generation !== ref.generationNumber) {
      return undefined;
    }
    const resolved = this.#parseInUse(
      `${ref.objectNumber} ${ref.generationNumber}`,
      ref.objectNumber,
      ref.generationNumber,
      entry,
    );
    return resolved.kind === 'integer' ? resolved.value : undefined;
  }

  /** Load and index an object stream once; concurrent requests share the promise. */
  #objectStream(streamObjectNumber: number): Promise<ParsedObjectStream> {
    const existing = this.#objStmCache.get(streamObjectNumber);
    if (existing !== undefined) {
      return existing;
    }
    const loading = (async (): Promise<ParsedObjectStream> => {
      // §7.5.5 Table 15: Encrypt is "required if document is encrypted"
      // (§7.6). Object streams in an encrypted file are encrypted as whole
      // streams; inflating the ciphertext would fail with a misleading
      // filter error (observed: veraPDF-corpus "7.16-t01-fail-a.pdf",
      // "6-1-3-t02-fail-a.pdf" reported "FlateDecode failed"). With a
      // decryptor attached, #parseInUse has already decrypted the
      // container stream; without one, name the real reason.
      if (this.#decryptor === undefined && dictGet(this.trailer, 'Encrypt') !== undefined) {
        throw new ParseError(
          'encrypted PDF: stream decryption is not attached (§7.6; trailer Encrypt entry, §7.5.5 Table 15). Open the document through parsePdf',
          this.origin,
        );
      }
      const entry = this.xref.get(streamObjectNumber);
      if (entry === undefined || entry.type !== 'in-use') {
        throw new ParseError(
          `object stream ${streamObjectNumber} shall be an ordinary in-use object (§7.5.7: stream objects shall not be stored in an object stream)`,
          this.origin,
        );
      }
      if (entry.generation !== 0) {
        throw new ParseError(
          `the generation number of an object stream shall be zero (§7.5.7), got ${entry.generation}`,
          this.origin,
        );
      }
      const obj = this.#parseInUse(`${streamObjectNumber} 0`, streamObjectNumber, 0, entry);
      if (obj.kind !== 'stream') {
        throw new ParseError(
          `object ${streamObjectNumber} is referenced as an object stream but is a ${obj.kind}`,
          this.origin,
        );
      }
      return loadObjectStream(obj, streamObjectNumber);
    })();
    this.#objStmCache.set(streamObjectNumber, loading);
    return loading;
  }

  /** If `value` is a reference, resolve it (undefined → null per R-7.3.10-13); otherwise identity. */
  async resolve(value: CosObject): Promise<CosObject> {
    return value.kind === 'ref'
      ? this.getObject(value.objectNumber, value.generationNumber)
      : value;
  }

  /** {@link resolve} without the data of a stream; see {@link getObjectHead}. */
  async resolveHead(value: CosObject): Promise<ObjectHead> {
    return value.kind === 'ref'
      ? this.getObjectHead(value.objectNumber, value.generationNumber)
      : headOf(value);
  }

  /** The document catalog — trailer Root resolved (Table 15: required, indirect). */
  async getCatalog(): Promise<CosObject> {
    const root = dictGet(this.trailer, 'Root');
    if (root === undefined) {
      throw new ParseError('trailer shall have a Root entry (§7.5.5 Table 15)', this.origin);
    }
    return this.resolve(root);
  }
}

/**
 * Walk the cross-reference chain (startxref → Prev → …), newest section
 * first, WITHOUT merging — the per-revision view (§7.5.4/§7.5.6). Prev
 * works identically for tables (Table 15) and streams (Table 17); a
 * hybrid section's XRefStm (§7.5.8.4 Table 19) is folded into its own
 * section, and the chain follows the table trailer's Prev (an XRefStm's
 * own Prev "is not meaningful in hybrid-reference files", Table 17).
 * Strict: an unreadable or cyclic chain is an error, not a shorter chain.
 */
export async function readXrefChain(bytes: ByteInput): Promise<XrefChain> {
  const origin = indexOfSequence(bytes, HEADER, 0);
  if (origin < 0) {
    throw new ParseError('no %PDF- header found (§7.5.2)', 0);
  }
  const headerVersion = readHeaderVersion(bytes, origin);
  const startxref = readStartxref(bytes);

  const sections: XrefSection[] = [];
  const visited = new Set<number>();
  let offset: number | undefined = startxref;
  let stop: XrefChainStop = { kind: 'complete' };

  while (offset !== undefined) {
    if (visited.has(offset)) {
      stop = { kind: 'cyclic', offset };
      break;
    }
    visited.add(offset);

    let section: XrefSection;
    try {
      section = await parseSection(bytes, origin, offset);
    } catch (error) {
      // The newest section is the file. Without it there is no document to
      // hand back, so that one still refuses. An older one failing means the
      // history is unreadable, which is a fact about the file, not a reason to
      // refuse it: writer 0.19.0 appends to ten such specimens today by
      // reading the newest section alone.
      if (sections.length === 0) {
        throw error;
      }
      stop = {
        kind: 'unreadable',
        offset,
        reason: error instanceof Error ? error.message : String(error),
      };
      break;
    }

    sections.push(section);
    const prev = dictGet(section.trailer, 'Prev');
    if (prev === undefined) {
      offset = undefined;
    } else if (prev.kind === 'integer' && prev.value > 0) {
      offset = prev.value;
    } else if (prev.kind === 'integer' && prev.value === 0) {
      // §7.5.2 puts the header at the origin, so offset 0 never addresses a
      // cross-reference section. The entry says "there is more history" and
      // fails to say where.
      stop = { kind: 'prev-zero', offset };
      break;
    } else {
      stop = { kind: 'malformed', offset };
      break;
    }
  }
  return { origin, headerVersion, startxref, sections, stop };
}

/**
 * Parse the single cross-reference section addressed at `offset` (a value
 * a startxref or Prev carried). `origin` defaults to the %PDF- header
 * position (§7.5.2). Exposed for consumers that walk the file themselves
 * with their own recovery policy (first consumer: pdf-verify-mcp's
 * revision diff, which tries older startxref targets when the newest is
 * unreadable — a policy this library deliberately does not own).
 */
export async function readXrefSectionAt(
  bytes: ByteInput,
  offset: number,
  origin?: number,
): Promise<XrefSection> {
  const at = origin ?? indexOfSequence(bytes, HEADER, 0);
  if (at < 0) {
    throw new ParseError('no %PDF- header found (§7.5.2)', 0);
  }
  return parseSection(bytes, at, offset);
}

/** Options for {@link parsePdf}. Only encrypted documents read any of them (§7.6). */
export type ParsePdfOptions = DecryptionOptions;

/** Parse a complete PDF file (classic tables, cross-reference streams, hybrid files). */
export async function parsePdf(bytes: ByteInput, options?: ParsePdfOptions): Promise<PdfDocument> {
  const { origin, headerVersion: version, startxref, sections, stop } = await readXrefChain(bytes);

  const newest = sections[0];
  if (newest === undefined) {
    throw new ParseError('no cross-reference section found (§7.5.4)', startxref);
  }

  const sizeValue = dictGet(newest.trailer, 'Size');
  if (sizeValue === undefined || sizeValue.kind !== 'integer' || sizeValue.value < 1) {
    throw new ParseError(
      'trailer shall have an integer Size entry (§7.5.5 Table 15; shall not be an indirect reference)',
      startxref,
    );
  }
  const size = sizeValue.value;

  // Merge: the newest entry for each object number wins; entries with a
  // number greater than Size are "ignored and defined to be missing by a
  // PDF reader" (Table 15, Size).
  const merged = new Map<number, XrefEntry>();
  for (const section of sections) {
    for (const [num, entry] of section.entries) {
      if (num > size) {
        continue;
      }
      if (!merged.has(num)) {
        merged.set(num, entry);
      }
    }
  }

  // §7.6: an Encrypt entry in the trailer means strings and streams are
  // ciphertext. The encryption dictionary itself has to be fetched before
  // any decryptor exists — that one fetch runs on a bootstrap document
  // marked in BOOTSTRAP_DOCS; everything after runs decrypted. Order
  // matters: the catalog /Version read below may live in an encrypted
  // object stream, so the decryptor must exist first.
  const encryptEntry = dictGet(newest.trailer, 'Encrypt');
  let decryptor: DocumentDecryptor | undefined;
  if (encryptEntry !== undefined) {
    const boot = new PdfDocument(bytes, origin, version, version, newest.trailer, merged, stop);
    BOOTSTRAP_DOCS.add(boot);
    const encryptDict = await boot.resolve(encryptEntry);
    decryptor = buildDocumentDecryptor(
      encryptDict,
      encryptEntry.kind === 'ref' ? encryptEntry.objectNumber : undefined,
      readIdFirst(newest.trailer),
      options,
    );
  }

  const doc = new PdfDocument(
    bytes,
    origin,
    version,
    version,
    newest.trailer,
    merged,
    stop,
    decryptor,
  );

  // §7.7.2 Table 29 Version: "The version of the PDF specification to which
  // the document conforms … if later than the version specified in the
  // file's header. If the header specifies a later version, or if this
  // entry is absent, the document shall conform to the version specified
  // in the header." This is how an incremental update upgrades the version
  // (§7.5.2 NOTE 3) — the pdf20examples incremental-save specimen carries
  // header 1.7 and catalog /Version /2.0.
  const catalogVersion = await readCatalogVersion(doc);
  if (catalogVersion !== undefined && isLaterVersion(catalogVersion, version)) {
    return new PdfDocument(
      bytes,
      origin,
      version,
      catalogVersion,
      newest.trailer,
      merged,
      stop,
      decryptor,
    );
  }
  return doc;
}

/**
 * First element of the trailer /ID as bytes (§7.5.5 Table 15: "required
 * if an Encrypt entry is present"; its values are excepted from
 * encryption by §7.6.2 and shall be direct). Undefined when absent or
 * not the shape Table 15 describes — the caller decides whether the
 * revision in play can live without it.
 */
function readIdFirst(trailer: CosDict): Uint8Array | undefined {
  const id = dictGet(trailer, 'ID');
  if (id === undefined || id.kind !== 'array') {
    return undefined;
  }
  const first = id.items[0];
  return first !== undefined && first.kind === 'string' ? first.bytes : undefined;
}

/**
 * Read the catalog /Version if present. Table 29: "The value of this entry
 * shall be a name object, not a number" — a non-name value is an error.
 * A missing or non-dict catalog is not this function's concern (Root
 * problems surface via getCatalog), so it reads as "no entry".
 */
async function readCatalogVersion(doc: PdfDocument): Promise<string | undefined> {
  const root = dictGet(doc.trailer, 'Root');
  if (root === undefined) {
    return undefined;
  }
  const catalog = await doc.resolve(root);
  if (catalog.kind !== 'dict') {
    return undefined;
  }
  const value = dictGet(catalog, 'Version');
  if (value === undefined) {
    return undefined;
  }
  const resolved = await doc.resolve(value);
  if (resolved.kind !== 'name' || !/^[12]\.[0-9]$/.test(resolved.value)) {
    throw new ParseError(
      'catalog Version shall be a name object of the form 1.n or 2.n (§7.7.2 Table 29; §7.5.2)',
      doc.origin,
    );
  }
  return resolved.value;
}

/** Numeric comparison of "M.n" version strings (§7.5.2 grammar guarantees the shape). */
function isLaterVersion(a: string, b: string): boolean {
  const [aMajor = 0, aMinor = 0] = a.split('.').map(Number);
  const [bMajor = 0, bMinor = 0] = b.split('.').map(Number);
  return aMajor !== bMajor ? aMajor > bMajor : aMinor > bMinor;
}

/**
 * §7.5.2 — "%PDF–1.n" or "%PDF–2.n" (n a single digit) followed by a
 * single EOL marker.
 */
function readHeaderVersion(bytes: ByteInput, origin: number): string {
  const cur = new ByteCursor(bytes, origin + HEADER.length);
  const major = cur.next();
  const dot = cur.next();
  const minor = cur.next();
  if ((major !== 0x31 && major !== 0x32) || dot !== 0x2e || minor < 0x30 || minor > 0x39) {
    throw new ParseError(
      'file header shall be %PDF-1.n or %PDF-2.n with n a single digit (§7.5.2)',
      origin,
    );
  }
  if (!cur.tryConsumeEol()) {
    throw new ParseError('file header shall be followed by a single EOL marker (§7.5.2)', cur.pos);
  }
  return `${String.fromCharCode(major)}.${String.fromCharCode(minor)}`;
}

/**
 * §7.5.5 — from the end of the file: %%EOF on the last line, preceded by
 * the byte offset and the keyword startxref, one per line.
 */
function readStartxref(bytes: ByteInput): number {
  const sxPos = lastIndexOfSequence(bytes, STARTXREF);
  if (sxPos < 0) {
    throw new ParseError('no startxref keyword found (§7.5.5)', inputLength(bytes));
  }
  const cur = new ByteCursor(bytes, sxPos + STARTXREF.length);
  if (!cur.tryConsumeEol()) {
    throw new ParseError('startxref shall be on its own line (§7.5.5)', cur.pos);
  }
  const offset = readIntegerLine(cur, 'startxref offset');
  if (!cur.matches(EOF_MARKER)) {
    throw new ParseError('the last line of the file shall contain %%EOF (§7.5.5)', cur.pos);
  }
  cur.advance(EOF_MARKER.length);
  // §7.5.5 says "the last line of the file shall contain only the end-of-file
  // marker, %%EOF", and bytes after it violate that. **It is not enforced
  // here**, for the same reason R-7.5.4-31 is not: it is a conformance rule,
  // not a functional one. Nothing about locating `startxref` depends on what
  // follows %%EOF, so a file with trailing bytes still functions — qpdf reads
  // veraPDF-corpus "6-1-3-t03-fail-a.pdf" (which ends `%%EOF\nSomeData`)
  // without complaint, and that specimen is a *PDF/A* failure, which is
  // pdf-verify-mcp's verdict to give (DESIGN §4.2).
  //
  // 🔴 Measured demand, from the second consumer rather than the corpus:
  // pdf-writer-mcp's incremental-update fixtures append a marker comment after
  // %%EOF, and enforcing this rule made **13 of its tests fail** on files it
  // had always handled. The corpus had already flagged the same thing twice
  // (isartor-6-1-3-t03-fail-a, veraPDF 6-1-3-t03-fail-a) and both were
  // dismissed as "intentionally broken" without asking whether the breakage
  // was one a *reader* should tolerate.
  return offset;
}

/** Dispatch one cross-reference section: classic table (§7.5.4), stream (§7.5.8), or hybrid (§7.5.8.4). */
async function parseSection(
  bytes: ByteInput,
  origin: number,
  offset: number,
): Promise<XrefSection> {
  const cur = new ByteCursor(bytes, origin + offset);
  // Measured recovery (ROADMAP: 嘘の startxref, first live case): §7.5.5
  // requires the offset of the section itself, but veraPDF-corpus
  // "6-6-2-3-2-t01-pass-c.pdf" — a PDF/A *pass* specimen — points startxref
  // at the EOL immediately before the xref keyword. Leading white-space is
  // functionally unambiguous (§7.2.3: white-space separates syntactic
  // constructs), so it is skipped before dispatching; anything else at the
  // offset is still an error.
  while (isWhitespace(cur.peek())) {
    cur.advance();
  }
  if (cur.matches(XREF_KEYWORD)) {
    const table = parseXrefSection(bytes, origin, cur.pos - origin, offset);
    return foldXrefStm(bytes, origin, table);
  }
  const b = cur.peek();
  if (b >= 0x30 && b <= 0x39) {
    // "N G obj" — the startxref offset shall point at the cross-reference
    // stream object itself (§7.5.8.1).
    return parseXrefStreamSection(bytes, origin, cur.pos - origin, offset);
  }
  throw new ParseError(
    'cross-reference section shall begin with the keyword xref (§7.5.4) or be a cross-reference stream object (§7.5.8.1)',
    cur.pos,
  );
}

/**
 * §7.5.8.4 (hybrid-reference files) — if a table's trailer carries XRefStm
 * (Table 19), read that cross-reference stream and fold its entries in
 * BEHIND the table's own: "if an entry is not found in any given standard
 * cross-reference section, the search shall proceed to a cross-reference
 * stream specified by the XRefStm entry before looking in the previous
 * cross-reference section". So within the combined section the table
 * entry wins, and the whole combined section shadows everything older —
 * which is exactly how the hidden objects' free entries in the previous
 * section get ignored ("shall ignore the free entry in the previous
 * section"). The chain keeps following the TABLE trailer's Prev.
 */
async function foldXrefStm(
  bytes: ByteInput,
  origin: number,
  table: XrefSection,
): Promise<XrefSection> {
  const xrefStm = dictGet(table.trailer, 'XRefStm');
  if (xrefStm === undefined) {
    return table;
  }
  if (xrefStm.kind !== 'integer' || xrefStm.value < 0) {
    throw new ParseError(
      'XRefStm shall be an integer byte offset of a cross-reference stream (§7.5.8.4 Table 19)',
      origin + table.offset,
    );
  }
  const stream = await parseXrefStreamSection(bytes, origin, xrefStm.value, xrefStm.value);
  const entries = new Map(table.entries);
  for (const [num, entry] of stream.entries) {
    if (!entries.has(num)) {
      entries.set(num, entry);
    }
  }
  return {
    offset: table.offset,
    kind: 'hybrid',
    entries,
    trailer: table.trailer,
    selfObjectNumber: stream.selfObjectNumber,
  };
}

const XREF_KEYWORD = [0x78, 0x72, 0x65, 0x66]; // xref

/**
 * §7.5.4 — one cross-reference section: the keyword xref, one or more
 * subsections of fixed 20-byte entries, then the trailer dictionary.
 * Raw-byte reading is deliberate: comments are not permitted here, and
 * the entry format is fixed, so the token layer must not be involved.
 */
function parseXrefSection(
  bytes: ByteInput,
  origin: number,
  offset: number,
  addressedAt: number,
): XrefSection {
  const cur = new ByteCursor(bytes, origin + offset);

  if (cur.matches(XREF_KEYWORD)) {
    cur.advance(4);
  } else {
    throw new ParseError(
      'cross-reference section shall begin with the keyword xref (§7.5.4)',
      cur.pos,
    );
  }
  if (!cur.tryConsumeEol()) {
    throw new ParseError('keyword xref shall be on a line of its own (§7.5.4)', cur.pos);
  }

  const entries = new Map<number, XrefEntry>();
  for (;;) {
    // White-space is a separator here per the general rule of §7.2.3;
    // what §7.5.4 prohibits between xref and trailer is *comments* — so
    // Table 1 white-space is skipped, '%' is not. (The PDF Association's
    // own incremental-save example puts a blank line before `trailer`.)
    while (isWhitespace(cur.peek())) {
      cur.advance();
    }
    const b = cur.peek();
    if (b >= 0x30 && b <= 0x39) {
      readSubsection(cur, entries);
      continue;
    }
    break;
  }

  if (!cur.matches([0x74, 0x72, 0x61, 0x69, 0x6c, 0x65, 0x72])) {
    throw new ParseError(
      'cross-reference section shall be followed by the keyword trailer (§7.5.5); comments are not permitted between xref and trailer (§7.5.4)',
      cur.pos,
    );
  }
  cur.advance(7);

  const reader = new TokenReader(cur);
  const trailer = parseObject(reader);
  if (trailer.kind !== 'dict') {
    throw new ParseError('keyword trailer shall be followed by a dictionary (§7.5.5)', cur.pos);
  }

  // R-7.5.4-31 ("the first entry in the table shall be free with generation
  // 65,535") is deliberately NOT enforced here. It is a conformance rule,
  // not a functional one: a free entry's generation plays no part in object
  // resolution (free → null either way), and this parser enforces only what
  // is needed for the file to function (module header; DESIGN §4.2 puts
  // conformance checking on pdf-verify-mcp). Measured demand: veraPDF-corpus
  // "TWG test suite A029-pdfa2-pass-b/-d.pdf" are PDF/A *pass* specimens
  // whose free-list head reads `0000000019 00000 f`. For cross-reference
  // streams no such rule exists at all — a width-0 third field defaults the
  // generation to 0 (§7.5.8.2 Table 17 W; §7.5.8.3 Table 18 "Default
  // value: 0"), which veraPDF-corpus writes as /W [1 2 0] in 493 of 2907
  // specimens.
  return { offset: addressedAt, kind: 'table', entries, trailer, selfObjectNumber: undefined };
}

/**
 * §7.5.4 — subsection: "two integers separated by a SPACE and terminated
 * by an end-of-line marker", then exactly `count` 20-byte entries.
 */
function readSubsection(cur: ByteCursor, entries: Map<number, XrefEntry>): void {
  const first = readDigits(cur, 'subsection first object number');
  if (cur.next() !== 0x20) {
    throw new ParseError(
      'subsection header integers shall be separated by a single SPACE (§7.5.4)',
      cur.pos - 1,
    );
  }
  const count = readDigits(cur, 'subsection entry count');
  if (!cur.tryConsumeEol()) {
    throw new ParseError(
      'subsection header shall be terminated by an EOL marker (§7.5.4)',
      cur.pos,
    );
  }

  for (let i = 0; i < count; i += 1) {
    const objectNumber = first + i;
    const entry = readEntry(cur);
    if (entries.has(objectNumber)) {
      throw new ParseError(
        `object number ${objectNumber} shall not have an entry in more than one subsection within a single section (§7.5.4)`,
        cur.pos - 20,
      );
    }
    entries.set(objectNumber, entry);
  }
}

/**
 * §7.5.4 — one entry, exactly 20 bytes:
 * 10 digits, SP, 5 digits, SP, keyword n or f, then a 2-character EOL
 * that is one of SP CR, SP LF, CR LF.
 */
function readEntry(cur: ByteCursor): XrefEntry {
  const start = cur.pos;
  const firstField = readFixedDigits(cur, 10);
  if (cur.next() !== 0x20) {
    throw new ParseError('xref entry fields shall be separated by a single SPACE (§7.5.4)', start);
  }
  const generation = readFixedDigits(cur, 5);
  if (cur.next() !== 0x20) {
    throw new ParseError('xref entry fields shall be separated by a single SPACE (§7.5.4)', start);
  }
  const keyword = cur.next();
  if (keyword !== 0x6e && keyword !== 0x66) {
    throw new ParseError('xref entry keyword shall be n or f (§7.5.4)', start);
  }
  const e1 = cur.next();
  const e2 = cur.next();
  const eolOk =
    (e1 === 0x20 && e2 === 0x0d) || (e1 === 0x20 && e2 === 0x0a) || (e1 === 0x0d && e2 === 0x0a);
  if (!eolOk) {
    throw new ParseError(
      'xref entry shall end with a 2-character EOL: SP CR, SP LF, or CR LF (§7.5.4; entries are exactly 20 bytes)',
      start,
    );
  }

  if (keyword === 0x6e) {
    return { type: 'in-use', offset: firstField, generation };
  }
  return { type: 'free', nextFree: firstField, generation };
}

function readFixedDigits(cur: ByteCursor, width: number): number {
  let value = 0;
  for (let i = 0; i < width; i += 1) {
    const b = cur.next();
    if (b < 0x30 || b > 0x39) {
      throw new ParseError(
        `expected a ${width}-digit zero-padded number in xref entry (§7.5.4)`,
        cur.pos - 1,
      );
    }
    value = value * 10 + (b - 0x30);
  }
  return value;
}

function readDigits(cur: ByteCursor, what: string): number {
  let value = 0;
  let seen = false;
  for (;;) {
    const b = cur.peek();
    if (b < 0x30 || b > 0x39) {
      break;
    }
    seen = true;
    value = value * 10 + (b - 0x30);
    cur.advance();
  }
  if (!seen) {
    throw new ParseError(`expected digits for ${what} (§7.5.4)`, cur.pos);
  }
  return value;
}

/** Integer on a line of its own (startxref offset, §7.5.5). */
function readIntegerLine(cur: ByteCursor, what: string): number {
  const value = readDigits(cur, what);
  if (!cur.tryConsumeEol()) {
    throw new ParseError(`${what} shall be on a line of its own (§7.5.5)`, cur.pos);
  }
  return value;
}

/**
 * An indirect object without the data of a stream: the value itself, or, for
 * a stream, its dictionary (`isStream` true). See `PdfDocument.getObjectHead`.
 */
export interface ObjectHead {
  readonly value: CosObject;
  readonly isStream: boolean;
}

/** A resolved value as an {@link ObjectHead}. Not exported from the package. */
export function headOf(object: CosObject): ObjectHead {
  return object.kind === 'stream'
    ? { value: object.dict, isStream: true }
    : { value: object, isStream: false };
}
