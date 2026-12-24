/**
 * Incremental update — ISO 32000-2 §7.5.6.
 *
 * > When updating a PDF file incrementally, changes shall be appended to the
 * > end of the file, **leaving its original contents intact**.
 *
 * That sentence is the whole module. The original bytes are copied through
 * untouched and everything new goes after them; there is no code path here
 * that edits what came in. Why it matters is §12.8.1 NOTE 1: a signature's
 * ByteRange covers the original bytes, so preserving them is what lets a
 * signature made before the update still verify after it.
 *
 * What an update section carries (§7.5.6):
 * - "A cross-reference section for an incremental update shall contain entries
 *   only for objects that have been changed, replaced, or deleted." Changed
 *   object numbers are rarely contiguous, so the section is written as several
 *   subsections rather than one range covering every number in the file.
 * - "The added trailer shall contain all the entries except the Prev entry (if
 *   present) from the previous trailer, whether modified or not. In addition,
 *   the added trailer dictionary shall contain a Prev entry giving the
 *   location of the previous cross-reference section."
 * - "Each trailer shall be terminated by its own end-of-file (%%EOF) marker" —
 *   so the original's %%EOF stays where it is and a second one is added.
 *
 * Scope: the appended section is a classic cross-reference table. §7.5.6 does
 * not require an update to use the same mechanism as the section before it,
 * and following a `/Prev` from a table into a cross-reference stream is what
 * the parser already does. Whether other implementations accept that shape is
 * a measurement, not an assumption — see ADR-0005 §3.
 */

import type { CosDict, CosObject } from '../cos/types.js';
import { dictGetRaw } from '../cos/types.js';
import type { DocumentEncryptor } from '../encrypt/document-encryptor.js';
import { EncryptionError } from '../encrypt/standard-handler.js';
import type { PdfDocument } from '../file/file-parser.js';
import type { ByteInput, ByteSource } from '../syntax/byte-source.js';
import { inputLength, isByteSource, lastIndexOfSequence } from '../syntax/byte-source.js';
import type { WritableObject } from './file-writer.js';
import { ByteWriter, writeIndirectObject, writeObject } from './object-writer.js';
import type { XrefStreamEntry } from './xref-stream-writer.js';
import { buildXrefStream } from './xref-stream-writer.js';

/** An object number the update marks as deleted (§7.5.6). */
export interface DeletedObject {
  readonly objectNumber: number;
  /**
   * The generation to record. §7.5.4: when an object is deleted its entry's
   * generation "shall be incremented by 1 to indicate the generation number to
   * be used the next time an object with that object number is created", so
   * the caller supplies the incremented value rather than this module guessing
   * what the previous one was.
   */
  readonly generationNumber: number;
}

/** Input to `appendUpdate`: the original file plus what the update changes. */
export interface AppendUpdateInput {
  /** The file being updated, exactly as it was read. */
  readonly original: Uint8Array;
  /**
   * Byte offset of the cross-reference section this update follows — the value
   * the file's last `startxref` carried, which is what `/Prev` shall hold
   * (§7.5.5 Table 15). Measured from the `%PDF-` header (§7.5.2).
   */
  readonly previousXrefOffset: number;
  /** Trailer dictionary of the previous section; carried over minus `/Prev`. */
  readonly previousTrailer: CosDict;
  /** Objects this update writes. May be new numbers or replacements. */
  readonly objects: readonly WritableObject[];
  /** Objects this update marks as free. */
  readonly deleted?: readonly DeletedObject[];
  /**
   * Byte index of the `%PDF-` header in `original` (§7.5.2: every offset is
   * measured from the PERCENT SIGN). Defaults to 0.
   *
   * 🔴 This is not cosmetic. A file with bytes before its header has origin > 0,
   * and writing absolute offsets into the update's table would point every
   * entry past its object. The round-trip would not notice — it re-reads with
   * the same origin — which is exactly why ADR-0005 puts a signed specimen at
   * the end of the acceptance chain.
   */
  readonly origin?: number;
  /**
   * Which cross-reference form the appended section uses.
   *
   * §7.5.6 does not require an update to match the section before it, and a
   * `/Prev` leading from a table into a cross-reference stream is read the same
   * way either direction. Measured on `selfmade-pades-lta.pdf`, whose newest
   * section is a stream: appending a classic table leaves both signatures
   * VALID and qpdf silent. The option exists so an update can still match the
   * source's form, which is what PDF/A validation is expected to care about.
   */
  readonly xref?: 'table' | 'stream';
  /**
   * Object number to give the update's cross-reference stream. Required with
   * `xref: 'stream'`, because only the caller knows which numbers the whole
   * file — not just this update — has already used.
   */
  readonly xrefStreamObjectNumber?: number;
  /**
   * Encryptor for the objects this update writes
   * (SPEC-NORMATIVEPDF-SERIALIZE-006). Required when `previousTrailer` has an
   * `/Encrypt` entry — §7.6.2 makes every string and stream of such a document
   * ciphertext, the added ones included — and refused when it has none. Take
   * it from the document being updated (`PdfDocument.updateEncryptor`): one
   * made for another document encrypts with the wrong key, and nothing here
   * can tell.
   */
  readonly encryptor?: DocumentEncryptor;
}

/** §7.5.4 — one 20-byte entry. Shared shape with the full-file writer. */
function xrefEntry(first: number, generation: number, keyword: 'n' | 'f'): string {
  if (first > 9_999_999_999 || generation > 65_535) {
    throw new RangeError(
      `cross-reference entry does not fit its fixed width (§7.5.4): ${first} ${generation}`,
    );
  }
  return `${String(first).padStart(10, '0')} ${String(generation).padStart(5, '0')} ${keyword} \n`;
}

/**
 * Group sorted object numbers into the contiguous runs §7.5.4 calls
 * subsections: "Each cross-reference subsection shall contain entries for a
 * contiguous range of object numbers."
 */
function subsections(numbers: readonly number[]): { start: number; count: number }[] {
  const runs: { start: number; count: number }[] = [];
  for (const number of numbers) {
    const last = runs.at(-1);
    if (last !== undefined && number === last.start + last.count) {
      last.count += 1;
    } else {
      runs.push({ start: number, count: 1 });
    }
  }
  return runs;
}

/**
 * Build the trailer for an update section (§7.5.6).
 *
 * Everything from the previous trailer is carried over — "whether modified or
 * not" — with two exceptions the clause names: the old `/Prev` is dropped and
 * a new one is written. `/Size` is recomputed because Table 15 defines it over
 * "the combination of the original section and all update sections", so an
 * update that adds a higher object number has to raise it.
 */
function buildTrailer(previous: CosDict, previousXrefOffset: number, size: number): CosDict {
  const entries = new Map<string, CosObject>(previous.entries);
  entries.set('Size', { kind: 'integer', value: size });
  entries.set('Prev', { kind: 'integer', value: previousXrefOffset });
  // A hybrid-reference file's XRefStm (§7.5.8.4 Table 19) describes a stream
  // belonging to the *previous* section. Carrying it into this trailer would
  // claim the update has a cross-reference stream it did not write.
  entries.delete('XRefStm');
  return { kind: 'dict', entries };
}

/** What `appendUpdate` returns. */
export interface AppendUpdateResult {
  /** The complete updated file: the original bytes, then the update. */
  readonly bytes: Uint8Array;
  /** Offset of the update's `xref` keyword, for whatever appends next. */
  readonly xrefOffset: number;
}

/**
 * Append an incremental update, leaving the original bytes untouched.
 *
 * The result always starts with `input.original` byte for byte; that is the
 * first thing ADR-0005 asks to be measured, and it is asserted here as well so
 * a mistake cannot leave the module quietly.
 */
export function appendUpdate(input: AppendUpdateInput): AppendUpdateResult {
  const { original } = input;
  const { appended, xrefOffset } = writeUpdateSection(input, {
    length: original.length,
    lastByte: original.at(-1),
  });
  const out = new ByteWriter();
  out.bytes(original);
  out.bytes(appended);
  const bytes = out.toUint8Array();
  assertOriginalIntact(original, bytes);
  return { bytes, xrefOffset };
}

/** What the appended section needs to know about the file it follows. */
interface UpdateBase {
  /** Length of the file being updated, in bytes. */
  readonly length: number;
  /** Its last byte, to decide whether %%EOF ended its line (§7.5.5). */
  readonly lastByte: number | undefined;
}

/** The appended part of an update, and the offset of its cross-reference section. */
interface UpdateSection {
  readonly appended: Uint8Array;
  readonly xrefOffset: number;
}

/**
 * Write the part an incremental update appends — objects, cross-reference
 * section, trailer, `startxref`, `%%EOF` — without the original bytes
 * (SPEC-NORMATIVEPDF-SERIALIZE-004). Offsets are measured as if the section
 * followed a file of `base.length` bytes, which is where §7.5.6 puts it.
 */
function writeUpdateSection(
  input: Omit<AppendUpdateInput, 'original'>,
  base: UpdateBase,
): UpdateSection {
  const { previousXrefOffset, previousTrailer, objects, deleted = [] } = input;
  const origin = input.origin ?? 0;

  // §7.6.2: in an encrypted document every string and stream is
  // encrypted — including the ones an update section adds. Without an
  // encryptor this module writes the supplied objects as plaintext, so
  // appending to a document whose trailer (carried into the update trailer
  // by §7.5.6) declares /Encrypt would produce a revision that violates the
  // declaration it itself repeats. Refused by name (ADR-0008 decision 3);
  // with an encryptor the objects are encrypted first
  // (SPEC-NORMATIVEPDF-SERIALIZE-006).
  const { encryptor } = input;
  const encryptEntry = dictGetRaw(previousTrailer, 'Encrypt');
  if (encryptEntry !== undefined && encryptor === undefined) {
    throw new EncryptionError(
      'appending to an encrypted document is not supported (§7.6.2; ADR-0008): the update would add ' +
        'plaintext strings and streams to a document whose trailer declares them encrypted',
    );
  }
  if (encryptEntry === undefined && encryptor !== undefined) {
    throw new EncryptionError(
      'an encryptor was supplied, but the trailer has no Encrypt entry (§7.5.5 Table 15): the update would add ' +
        'ciphertext to a document that declares none',
    );
  }
  if (encryptEntry?.kind === 'ref') {
    // The encryption dictionary is what every revision's /Encrypt names
    // (§7.6.2: it should be identical in all trailers). Rewriting or freeing
    // it changes how the whole file is read; that is re-encryption, not an
    // update.
    for (const { objectNumber } of [...objects, ...deleted]) {
      if (objectNumber === encryptEntry.objectNumber) {
        throw new EncryptionError(
          `object ${objectNumber} is the encryption dictionary (trailer Encrypt, §7.6.2); ` +
            'an update shall not rewrite or delete it',
        );
      }
    }
  }

  if (objects.length === 0 && deleted.length === 0) {
    throw new RangeError(
      'an incremental update shall contain entries for the objects it changed (§7.5.6); nothing was supplied',
    );
  }

  const changed = new Map<number, { generation: number; offset: number | null }>();
  for (const { objectNumber } of [...objects, ...deleted]) {
    if (objectNumber < 1) {
      // NOTE 3 of §7.5.4: "cross reference subsections of incremental updates
      // can never have an object number of zero".
      throw new RangeError(
        `an incremental update shall not write object number ${objectNumber} (§7.5.4 NOTE 3)`,
      );
    }
  }

  const out = new ByteWriter();
  // Offsets are measured from the header of the whole file (§7.5.2), and the
  // section starts where the original ends.
  const at = (): number => base.length + out.length - origin;
  // §7.5.5 requires %%EOF on a line of its own; if the original did not end
  // with an EOL the appended object would continue that line.
  const lastByte = base.lastByte;
  if (lastByte !== 0x0a && lastByte !== 0x0d) {
    out.ascii('\n');
  }

  for (const { objectNumber, generationNumber, object } of objects) {
    if (changed.has(objectNumber)) {
      throw new RangeError(
        `object ${objectNumber} was supplied twice in one update — an object number identifies one object (R-7.3.10-6)`,
      );
    }
    // Offsets are measured from the header, not from byte 0 (§7.5.2).
    changed.set(objectNumber, { generation: generationNumber, offset: at() });
    writeIndirectObject(
      out,
      objectNumber,
      generationNumber,
      encryptor === undefined ? object : encryptor.transform(object),
    );
  }
  for (const { objectNumber, generationNumber } of deleted) {
    if (changed.has(objectNumber)) {
      throw new RangeError(
        `object ${objectNumber} is both written and deleted in one update (§7.5.6)`,
      );
    }
    changed.set(objectNumber, { generation: generationNumber, offset: null });
  }

  const numbers = [...changed.keys()].sort((a, b) => a - b);

  // Table 15: Size is "1 greater than the highest object number defined in the
  // PDF file" across the original and every update section.
  const previousSize = dictGetRaw(previousTrailer, 'Size');
  const previousHighest = previousSize?.kind === 'integer' ? previousSize.value : 0;

  if (input.xref === 'stream') {
    const streamNumber = input.xrefStreamObjectNumber;
    if (streamNumber === undefined) {
      throw new RangeError(
        'xref: "stream" needs xrefStreamObjectNumber — only the caller knows which numbers the whole file has used',
      );
    }
    if (changed.has(streamNumber)) {
      throw new RangeError(
        `object ${streamNumber} is both updated and used for the update's cross-reference stream (R-7.3.10-6)`,
      );
    }
    return finishWithXrefStream({
      out,
      at,
      changed,
      numbers,
      streamNumber,
      size: Math.max(previousHighest, (numbers.at(-1) ?? 0) + 1, streamNumber + 1),
      previousTrailer,
      previousXrefOffset,
    });
  }

  const xrefOffset = at();
  out.ascii('xref\n');
  for (const { start, count } of subsections(numbers)) {
    out.ascii(`${start} ${count}\n`);
    for (let number = start; number < start + count; number += 1) {
      const entry = changed.get(number);
      if (entry === undefined) {
        throw new Error(`subsection covers object ${number} but it was not collected`);
      }
      out.ascii(
        entry.offset === null
          ? // §7.5.4: a free entry's first field is the next free object; 0
            // links back to the head of the list.
            xrefEntry(0, entry.generation, 'f')
          : xrefEntry(entry.offset, entry.generation, 'n'),
      );
    }
  }

  const size = Math.max(previousHighest, (numbers.at(-1) ?? 0) + 1);

  out.ascii('trailer\n');
  writeObject(out, buildTrailer(previousTrailer, previousXrefOffset, size));
  out.ascii(`\nstartxref\n${xrefOffset}\n%%EOF\n`);

  return { appended: out.toUint8Array(), xrefOffset };
}

/**
 * Finish an update whose cross-reference section is a stream (§7.5.8).
 *
 * The stream dictionary is the trailer, so the `xref` and `trailer` keywords
 * are not written (R-7.5.8.1-3) and `startxref` points at the stream object
 * (R-7.5.8.1-2). `/Prev` still names the previous section exactly as §7.5.6
 * requires — the mechanism changes, the chain does not.
 */
function finishWithXrefStream(input: {
  out: ByteWriter;
  /** Offset from the header of the byte `out` writes next. */
  at: () => number;
  changed: ReadonlyMap<number, { generation: number; offset: number | null }>;
  numbers: readonly number[];
  streamNumber: number;
  size: number;
  previousTrailer: CosDict;
  previousXrefOffset: number;
}): UpdateSection {
  const { out, at, changed, numbers, streamNumber, size } = input;

  const entries = new Map<number, XrefStreamEntry>();
  for (const number of numbers) {
    const entry = changed.get(number);
    if (entry === undefined) {
      continue;
    }
    entries.set(
      number,
      entry.offset === null
        ? { type: 'free', nextFree: 0, generation: entry.generation }
        : { type: 'in-use', offset: entry.offset, generation: entry.generation },
    );
  }

  // The stream needs an entry for itself (R-7.5.8.3-5), so its offset is taken
  // before it is written.
  const xrefOffset = at();
  entries.set(streamNumber, { type: 'in-use', offset: xrefOffset, generation: 0 });

  const trailerEntries = new Map<string, CosObject>(input.previousTrailer.entries);
  trailerEntries.set('Prev', { kind: 'integer', value: input.previousXrefOffset });
  trailerEntries.delete('XRefStm');
  const { stream } = buildXrefStream(entries, size, { kind: 'dict', entries: trailerEntries });
  writeIndirectObject(out, streamNumber, 0, stream);
  out.ascii(`startxref\n${xrefOffset}\n%%EOF\n`);

  return { appended: out.toUint8Array(), xrefOffset };
}

/**
 * §7.5.6 — "leaving its original contents intact".
 *
 * Checked here rather than only in tests: this is the property the whole
 * module exists to provide, and a caller has no way to tell it was violated
 * short of comparing the bytes itself.
 */
function assertOriginalIntact(original: Uint8Array, produced: Uint8Array): void {
  if (produced.length < original.length) {
    throw new Error(
      `an incremental update shall append (§7.5.6); the result is ${produced.length} bytes, shorter than the ${original.length} it started from`,
    );
  }
  for (let i = 0; i < original.length; i += 1) {
    if (original[i] !== produced[i]) {
      throw new Error(
        `an incremental update shall leave the original contents intact (§7.5.6); byte ${i} changed from ${original[i]} to ${produced[i]}`,
      );
    }
  }
}

/** Options shared by `appendUpdateTo` and `appendUpdateSection`. */
export type AppendUpdateToOptions = Pick<AppendUpdateInput, 'xref' | 'encryptor'> & {
  /**
   * Trailer to carry into the appended section, in place of the one that was
   * read. §7.5.6 lets an update's trailer differ from the previous one — that
   * is how `/Root`, `/Info` and `/ID` change — so a caller that edited those
   * entries passes the result here rather than having them silently dropped.
   */
  readonly trailer?: CosDict;
};

/**
 * Append an update to a parsed document, taking the previous section's offset
 * and trailer from it.
 *
 * The document must have been produced from `original`; the offsets recorded
 * in it are meaningless against any other bytes. This reads the whole file
 * (`doc.bytes`, SPEC-NORMATIVEPDF-FILE-011); `appendUpdateSection` does not.
 */
export function appendUpdateTo(
  doc: PdfDocument,
  objects: readonly WritableObject[],
  deleted?: readonly DeletedObject[],
  options: AppendUpdateToOptions = {},
): AppendUpdateResult {
  const original = doc.bytes;
  return appendUpdate({
    original,
    ...updateInputFor(doc, findLastStartxref(original), objects, deleted, options),
  });
}

/** What `appendUpdateSection` returns. */
export interface AppendUpdateSectionResult {
  /**
   * The bytes to append to the file, and only those. The file followed by
   * these bytes is the updated file; the file itself is not changed (§7.5.6).
   */
  readonly appended: Uint8Array;
  /** Length of the file the section follows, in bytes. */
  readonly originalLength: number;
  /** Offset of the update's cross-reference section, measured from the header. */
  readonly xrefOffset: number;
}

/**
 * Write only the part an incremental update appends to `doc`'s file
 * (SPEC-NORMATIVEPDF-SERIALIZE-004・005).
 *
 * The original file followed by `appended` is, byte for byte, what
 * `appendUpdateTo` returns for the same arguments. It never reads `doc.bytes`:
 * §7.5.6 leaves the original contents intact, so all an update needs from them
 * is the file's length, its last `startxref` (the new `/Prev`) and its last
 * byte (whether %%EOF ended its line, §7.5.5) — all at the end of the file.
 * A document opened from a {@link ByteSource} is read only there; writing the
 * bytes after the file is the caller's job.
 */
export function appendUpdateSection(
  doc: PdfDocument,
  objects: readonly WritableObject[],
  deleted?: readonly DeletedObject[],
  options: AppendUpdateToOptions = {},
): AppendUpdateSectionResult {
  const input = doc.input;
  const length = inputLength(input);
  const lastByte =
    length === 0
      ? undefined
      : isByteSource(input)
        ? input.read(length - 1, length)[0]
        : input.at(-1);
  const { appended, xrefOffset } = writeUpdateSection(
    updateInputFor(doc, findLastStartxref(input), objects, deleted, options),
    { length, lastByte },
  );
  return { appended, originalLength: length, xrefOffset };
}

/** The `appendUpdate` input both entry points derive from a parsed document. */
function updateInputFor(
  doc: PdfDocument,
  startxref: number | null,
  objects: readonly WritableObject[],
  deleted: readonly DeletedObject[] | undefined,
  options: AppendUpdateToOptions,
): Omit<AppendUpdateInput, 'original'> {
  if (startxref === null) {
    throw new Error(
      'no startxref found, so the previous cross-reference section cannot be named (§7.5.5)',
    );
  }
  // The stream's own object number has to clear everything the file already
  // uses, including numbers that are only referenced (see file-writer's
  // highestReferencedNumber for what happens when it does not).
  // 🔴 引数に展開しない（`Math.max(...doc.xref.keys())` は項目が十数万で RangeError。#8）
  let highest = 0;
  for (const number of doc.xref.keys()) if (number > highest) highest = number;
  for (const o of objects) if (o.objectNumber > highest) highest = o.objectNumber;
  for (const o of deleted ?? []) if (o.objectNumber > highest) highest = o.objectNumber;
  if (options.encryptor !== undefined && options.trailer !== undefined) {
    // §7.5.6 carries Encrypt into the appended trailer; a replacement trailer
    // that names another dictionary would describe ciphertext it cannot open.
    const before = dictGetRaw(doc.trailer, 'Encrypt');
    const after = dictGetRaw(options.trailer, 'Encrypt');
    const same =
      before?.kind === 'ref' && after?.kind === 'ref'
        ? before.objectNumber === after.objectNumber &&
          before.generationNumber === after.generationNumber
        : before === after;
    if (!same) {
      throw new EncryptionError(
        'the trailer supplied for the update does not carry the Encrypt entry of the document being updated (§7.5.6)',
      );
    }
  }
  return {
    previousXrefOffset: startxref,
    previousTrailer: options.trailer ?? doc.trailer,
    objects,
    ...(deleted === undefined ? {} : { deleted }),
    origin: doc.origin,
    ...(options.xref === undefined ? {} : { xref: options.xref }),
    ...(options.xref === 'stream' ? { xrefStreamObjectNumber: highest + 1 } : {}),
    ...(options.encryptor === undefined ? {} : { encryptor: options.encryptor }),
  };
}

/** `startxref` as bytes; the module stays free of Node-only globals. */
const STARTXREF = [0x73, 0x74, 0x61, 0x72, 0x74, 0x78, 0x72, 0x65, 0x66];

/**
 * The value the file's last `startxref` carries (§7.5.5). The keyword is
 * searched for from the end, so a source is read only near its end.
 */
function findLastStartxref(input: ByteInput): number | null {
  const at = lastIndexOfSequence(input, STARTXREF);
  if (at < 0) {
    return null;
  }
  const length = inputLength(input);
  const from = at + STARTXREF.length;
  const bytes = isByteSource(input) ? input.read(from, length) : input.subarray(from);

  let i = 0;
  for (; i < bytes.length; i += 1) {
    const byte = bytes[i];
    if (byte !== 0x20 && byte !== 0x0a && byte !== 0x0d) {
      break;
    }
  }
  let value = 0;
  let seen = false;
  for (; i < bytes.length; i += 1) {
    const byte = bytes[i];
    if (byte === undefined || byte < 0x30 || byte > 0x39) {
      break;
    }
    seen = true;
    value = value * 10 + (byte - 0x30);
  }
  return seen ? value : null;
}
