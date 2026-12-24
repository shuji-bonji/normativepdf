# Changelog

All notable changes to `normativepdf` are recorded here. The corpus pass
rate is the measurement; `corpus.lock.json` is its source of truth.

## [0.16.0] — 2026-12-25 (proposed)

### Added

- **Incremental updates on encrypted documents** (ISO 32000-2 §7.5.6, §7.6.2;
  `SPEC-NORMATIVEPDF-ENCRYPT-001`–`004`, `SERIALIZE-006`–`007`, `DOC-007`; OpenSpec change
  `encrypted-append-update`, #25, #26; shuji-bonji/pdf-writer-mcp#95).
  - `PdfDocument.updateEncryptor(random)` returns a `DocumentEncryptor` that encrypts with the
    key the document was opened with. The key itself is not exposed. `random` supplies every
    initialization vector and has no default.
  - `appendUpdate`, `appendUpdateTo` and `appendUpdateSection` accept `encryptor`; the objects
    the update writes are encrypted first. The trailer's `Encrypt` is carried unchanged, and a
    cross-reference stream written by the update is not encrypted (§7.5.8.2).
  - `PdfDocumentEditor.appendUpdate` and `appendUpdateSection` accept `random` and use it only
    for an encrypted document.
  - `PdfDocument.encryption.p` is the `P` entry of the encryption dictionary (§7.6.4.2
    Table 21), as the signed 32-bit integer the file carries. The bits of Table 22 are not
    interpreted: which operations to allow is the caller's decision.
- `StandardEncryptParams.embeddedFileMethod` (Table 20 `EFF`, when present).

### What is written, and what is refused

- Written: `Filter` `Standard`, `V` 5, `R` 6, with `StmF` and `StrF` both AESV3 (Algorithm 1.A).
  Anything else — `V` 4 and below, AESV4, `Identity` for strings or streams, an `EFF` that is
  not AESV3 — is refused with an `EncryptionError` naming the entry.
- Not encrypted, as §7.6.2 excepts them: the `Contents` of a signature dictionary, the metadata
  stream when `EncryptMetadata` is false, and cross-reference streams.
- Refused in an update: a stream whose `Filter` names `Crypt`, a stream with an `F` entry
  (external file), and an update that rewrites or deletes the encryption dictionary.
- Unchanged: an encrypted document without `encryptor` (or, in the editor, without `random`)
  is refused exactly as before; `save()` still refuses encrypted documents.

### Measured

- 12 specimens encrypted by pikepdf 10.19.0 and signed by pyHanko 0.38.2 (five `P` values;
  classic table and cross-reference stream): after an update that rewrites a form field and
  adds a stream, `qpdf --check` (11.9.0) reports no error, `qpdf --decrypt` recovers the added
  string and stream, and the signature is still valid for poppler `pdfsig` and
  pdf-verify-mcp 0.47.1 `verify_signatures`. The added text does not occur in the appended bytes.
- Not measured: Acrobat. AESV4 updates are not written because no independent reader checks them.

## [0.15.0] — 2026-12-24 (proposed)

### Added

- **`readStructTree(reader, structTreeRoot)`** reads an existing structure tree downward
  (ISO 32000-2 §14.7.2) — the second stage of ADR-0011 (`SPEC-NORMATIVEPDF-STRUCT-017`–`021`;
  OpenSpec change `struct-tree-reading`, #23; shuji-bonji/pdf-reader-mcp#77).
  - It returns every structure element in depth-first order (R-14.8.2.5.1-2) as one flat list.
    Each element carries its position, its reference, its parent's position, its depth, `end`
    (one past its last descendant), its dictionary, `/S`, its own `/Pg`, and the items of `/K`
    in the order `/K` holds them.
  - `/K` items are told apart as Table 355 has them: an integer is an MCID, `/Type /MCR` a
    marked-content reference, `/Type /OBJR` an object reference, any other dictionary a structure
    element (a dictionary without `/Type` is one, R-14.7.2-26).
  - A content item's page is the `/Pg` of the MCR or OBJR when it has one, otherwise the `/Pg` of
    the element holding it (R-14.7.5.2-19, R-14.7.5.3-4); `pageFrom` says which. **An ancestor's
    `/Pg` is never applied** — no sentence of §14.7.2, §14.7.5.2 or §14.7.5.3 passes it down. An
    MCR's `/Stm` is returned as the file holds it.
  - It never throws for what the file contains. `STRUCT_TREE_ANOMALY_KINDS` lists what it records
    and reads past: an unreadable reference, a structure element met a second time (a cycle, or
    an element two parents hold — it is listed once), a branch deeper than 256, a root `/K` item
    that is not an element, a `/Type` that is not `StructElem`, a missing `/S`, a `/K` item that
    is neither an integer nor a dictionary, an MCR without an integer `/MCID`, an OBJR without an
    indirect `/Obj`, a `/Pg` that is not an indirect reference, and marked content with no `/Pg`.
    Nothing is filled in.
  - `reader` is `{ resolve }`, as for `readParentTree`, so a `PdfDocument`, a `PdfDocumentEditor`
    or a document opened by `@normativepdf/recover` can be passed. The walk keeps its own stack.
- **`indexStructTreePages(tree)`** builds, from a tree already read and without resolving
  anything, the pages each element's content and its descendants' content are on, and the
  elements that hold content on each page (`SPEC-NORMATIVEPDF-STRUCT-022`). `structPageKey`
  gives the key a page is filed under.
- **Measured** (2026-12-24): over 2,913 corpus files (591 with a structure tree root, 3,553
  elements) and S1000D Issue 4.2 (202,559 elements, 121,903 integer MCIDs, 473 MCRs, 9,406 OBJRs)
  nothing is recorded — every shape above occurs zero times, so only the fixtures in
  `tests/helpers/struct-trees.ts` show the detectors fire. pikepdf 10.19.0 counts the same
  elements and content items in S1000D Issue 4.2. Reading that tree takes about 0.7 s once the
  document's objects are loaded (1.6 s on a first read), and about 146 MiB of heap; the page
  index takes a further 0.09 s.
- **Not included:** decoding `/Alt`, `/ActualText`, `/Lang` or attributes (the element dictionary
  is handed back for that), caching, comparing the structure tree with the parent tree or `/P`
  with the parent the walk came from (verdicts, pdf-verify-mcp's), and reading upward from one
  page through the parent tree. pdf-reader-mcp, pdf-constraints and pdf-verify-mcp still use
  their own walks until they move to this one.

## [0.14.0] — 2026-12-21 (proposed)

### Added

- **`inheritedFieldAttribute(reader, node, key)`** reads an interactive form field's inheritable
  entries by walking `/Parent` upward (`SPEC-NORMATIVEPDF-DOC-005`, `DOC-006`; OpenSpec change
  `field-inheritance`, #21; shuji-bonji/pdf-verify-mcp#48).
  - It returns `{ value, holder, stops }`: the value as the nearest dictionary holds it (not
    resolved, never merged), that dictionary, and where the walk stopped early.
  - Only the entries the tables mark inheritable are inherited: `FT`, `Ff`, `V` and `DV`
    (Table 226, exported as `FIELD_INHERITABLE`). Any other key returns the node's own value or
    nothing, so a field is never handed its parent's `TU` or `AA`.
  - `Opt` is inherited only when the `FT` read the same way is `Btn`: Table 230 marks it
    inheritable for check boxes and radio buttons, Table 234 does not for choice fields.
  - It never throws for what the file contains. An unreadable `/Parent`, a reference met a second
    time and a chain deeper than 256 (`MAX_FIELD_DEPTH`, the bound number and name trees use)
    stop the walk and are recorded in `stops` (`unreadable-parent`, `repeated-reference`,
    `depth-exceeded`). A `/Parent` that resolves to null (an undefined reference, §7.3.10) or to
    anything that is not a dictionary is no parent and is not recorded.
  - `reader` is `{ resolve }`, as for `readPageTree`, so a `PdfDocument` or a `PdfDocumentEditor`
    can be passed.
- **Not included:** reading the field tree downward from `/AcroForm /Fields` (fully qualified
  names, telling fields from widgets), and entries inherited from the interactive form dictionary
  (`DA`, `Q`, `DS`, `RV`; §12.7.4.3 Table 228, not yet read in the original).

## [0.13.1] — 2026-12-20 (proposed)

### Changed

- **`allocate` and the page-tree check before a save no longer read stream data**
  (`SPEC-NORMATIVEPDF-DOC-003`, `DOC-004`; OpenSpec change `scan-without-stream-data`, #19;
  shuji-bonji/pdf-agent-stack#74).
  - `PdfDocumentEditor.allocate()` collects every referenced object number. Up to 0.13.0 it
    loaded every object with `getObject`, stream data included, and the cache kept them, so a
    document opened from a `ByteSource` was read whole. It now reads each uncompressed object up
    to the end of its value (for a stream, the end of its dictionary, §7.3.8.1), keeps nothing,
    and returns the same number. Objects inside object streams are read as before.
  - The page-tree check before `save`, `appendUpdate` and `appendUpdateSection` resolved each
    page's `/Contents` to see whether it is an empty array (R-7.7.3.3-26), which read the content
    stream. It now reads only the stream dictionary; objects set in the editor are read from the
    overlay. The violations it reports are the same.
  - New: `PdfDocument.getObjectHead` / `resolveHead`, `PdfDocumentEditor.resolveHead`, the type
    `ObjectHead` (`{ value, isStream }`; for a stream, `value` is its dictionary) and the optional
    `resolveHead` of `PageTreeReader`. `getObject` is unchanged.
  - Measured with pdf-writer-mcp (preserveSignatures, a 199 MiB signed file of 2,000 images and a
    157 MiB signed file with one 150 MiB content stream): set_metadata, add_annotation,
    add_bookmarks and attach_file peak at 101–108 MiB on both, against about 500 MiB on 0.13.0.
    stamp_page_numbers, add_watermark and ensure_tagged rewrite the content stream (444–473 MiB on
    the second file), and ensure_pdfa reads the whole file (456–543 MiB).
  - Behaviour change: a stream whose body is damaged (a bad `/Length`, no end-of-line after
    `stream`) no longer makes `allocate` or the update throw `ParseError`; the error appears when
    that object is read. Over the veraPDF corpus (2,907 files) and pdf20examples, `allocate` plus
    `appendUpdateSection` gave the same number and the same bytes as 0.13.0 for every file but
    six, all of them this case (isartor-6-1-7-t01-fail-a, 6-1-7-1-t01-fail-a/-b,
    6-1-7-1-t03-fail-a, PDF/A-4 6-1-6-1-t01-fail-a, 6-2-2-t04-fail-a).

## [0.13.0] — 2026-12-20 (proposed)

### Added

- **An incremental update can be written without the original file** (`SPEC-NORMATIVEPDF-SERIALIZE-004`,
  `005`, `DOC-002`, `FILE-011` modified; OpenSpec change `append-update-section`, #17;
  shuji-bonji/pdf-agent-stack#74).
  - `appendUpdateSection(doc, objects, deleted?, options?)` returns `{ appended, originalLength,
    xrefOffset }`: only the bytes to append after the file (objects, cross-reference section,
    trailer, `startxref`, `%%EOF`). The original file followed by `appended` is, byte for byte,
    what `appendUpdateTo` returns for the same arguments, and the same updates are refused
    (encrypted document, empty update, object number 0, a number given twice).
  - It never reads `doc.bytes`. §7.5.6 leaves the original contents intact, so an update needs
    only the file's length, its last `startxref` (the new `/Prev`) and its last byte (whether
    `%%EOF` ended its line, §7.5.5). For a document opened from a `ByteSource` these are read at
    the end of the file: appending to a file with an 8 MiB stream reads less than 1 MiB.
  - `PdfDocumentEditor.open` accepts a `ByteSource`, and `PdfDocumentEditor.appendUpdateSection()`
    does what `appendUpdate()` does (same refusals, same page-tree settling) and returns the
    appended part.
  - Writing the bytes after the file is the caller's job; the library stays free of Node-only
    APIs. pdf-writer-mcp is the first user (copy the file, append `appended`).
  - Unchanged: `appendUpdate`, `appendUpdateTo` and `PdfDocumentEditor.appendUpdate` keep their
    arguments and results, and still read the whole file. `appendUpdate` is now the original
    followed by the same appended part, so the two paths cannot drift apart.
  - Read back with pikepdf 10.18.5 (qpdf): a table and a cross-reference-stream file, each with
    one object replaced through `appendUpdateSection`, resolve the new value and report no
    cross-reference error.

## [0.12.0] — 2026-12-10 (proposed)

### Added

- **The name-tree functions accept the order of keys** (`SPEC-NORMATIVEPDF-STRUCT-015`, `016`,
  OpenSpec change `name-tree-key-order`, #13).
  - `readNameTree`, `lookupNameTree`, `insertIntoNameTree` and `removeFromNameTree` take an
    optional last argument, `options.compareKeys`. When given, it decides what is recorded
    about order, overlap and `/Limits`, which node `/Limits` admits a key into, and where a new
    pair goes. Without it nothing changes: byte order, as in 0.11.0.
  - `compareNameTreeKeysAsText` decodes both keys as text strings (§7.9.2.2.1) and compares
    them by Unicode code point, the shorter first when one begins the other.
  - Equality stays byte equality whatever is passed (R-7.9.6-12). Two keys the comparison calls
    equal and whose bytes differ — `(A)` and `<FEFF0041>` — are two keys, kept in byte order.
    qpdf and PDFium do not tell those two apart; a caller who wants to avoid the pair has to
    look before adding.
  - Why: §7.9.6 does not define "lexically", and qpdf 11.9.0 and PDFium compare decoded text.
    The orders agree while every key of a tree uses one encoding, and they cannot always be made
    to: a file name outside PDFDocEncoding sits beside an ASCII one. pdf-writer-mcp 0.32.0
    writes such trees in decoded order — attaching `invoice.xml` and then `2026請求書.pdf` gives
    a tree 0.11.0 records as out of order and refuses to add to, and in which pikepdf finds
    both names.
  - Measured 2026-12-10: adding `zzz.xml` and `aaa.xml` to that file with
    `compareNameTreeKeysAsText` leaves all four names findable by pikepdf 10.16.0
    (`key in NameTree`), and `qpdf --check` passes. Adding an ASCII key the same way to
    "Isartor test suite manual.pdf" (one UTF-16BE key) leaves both findable; in byte order
    pikepdf finds neither.
  - The corpus cannot show this change at work: none of its 183 name trees mixes encodings, and
    reading each with and without the text order gives the same pairs, node counts and records.
    PDFium was read, not run. Acrobat and pdf.js were not checked.
  - Nothing in the library decodes a name-tree key unless `compareNameTreeKeysAsText` is passed:
    §7.9.6 does not say the keys are text strings (R-7.9.6-11).

## [0.11.0] — 2026-12-09 (proposed)

### Added

- **Number trees, name trees and the structural parent tree can be read and edited in place**
  (`SPEC-NORMATIVEPDF-STRUCT-001`〜`014`, OpenSpec change `number-name-parent-tree`, ADR-0011
  stage 1, pdf-writer-mcp#41).
  - `readNumberTree` / `readNameTree` walk `/Kids` from the root to every leaf and return every
    pair in the order the tree holds it, with the node count, leaf count, depth and least and
    greatest key. `lookupNumberTree` / `lookupNameTree` descend only where `/Limits` admits the
    key (§7.9.6 Table 36, §7.9.7 Table 37).
  - What the tables do not allow is recorded, not thrown and not repaired: unreadable and
    repeated references, depth over 256, `/Limits` that do not match the keys below, keys out of
    order or repeated, overlapping leaves, and nodes of the wrong shape (`TREE_ANOMALY_KINDS`).
  - `insertInto…` / `removeFrom…` return the objects to replace and write nothing. Leaves are
    not split; `/Limits` is corrected up to, and not including, the root; an emptied leaf leaves
    its parent's `/Kids`. A tree for which anything was recorded is refused
    (`NumberTreeError` / `NameTreeError`, §6.3.2.1), except a root that is an empty dictionary.
  - Name-tree keys are the bytes of the string objects, compared byte by byte as unsigned
    values, the shorter first when one begins the other (R-7.9.6-10, R-7.9.6-12;
    `compareNameTreeKeys`).
  - `readParentTree` / `lookupParentTree` find the parent structure element from
    `/StructParents` and an MCID, or from `/StructParent` (§14.7.5.4). `addToParentTree` takes
    the key from `/ParentTreeNextKey` and increments it (R-14.7.5.4-10/-11); a file without one
    (Table 354: optional — 152 of the 590 corpus files with a structure tree root) gets the
    greatest key plus one, and the result says so. A `/ParentTreeNextKey` that is not greater
    than every key is refused (`ParentTreeError`, R-14.7.5.4-9).
  - Why: pdf-writer-mcp read only the root's `/Nums`, so adding one annotation to S1000D
    Issue 4.2 replaced a parent tree of 12,895 entries in 429 nodes with a tree of one entry, with
    no warning (pdf-writer-mcp#41). No corpus file has a parent tree with `/Kids`, so no
    regression run could have shown it.
  - Measured on S1000D Issue 4.2 (46.8 MB): `addToParentTree` rewrites three objects (the last
    leaf, its parent, the structure tree root); the saved file has 12,896 entries in 429 nodes and
    `/ParentTreeNextKey` 13327, by this library and by pikepdf 10.16.0 (qpdf 11.9.0) alike, and
    `qpdf --check` reports nothing.
  - Measured on the corpus (2,914 files): the new readers find the same trees as the count made
    before the change (590 parent trees, none with `/Kids`; 98 `/IDTree`; 54 `/EmbeddedFiles`),
    and record nothing but nine roots that are empty dictionaries. `corpus:survey` (2886/2907)
    and `roundtrip:survey` (2881, qpdf) match their baselines.
  - 🔴 **qpdf orders name-tree keys differently.** qpdf 11.9.0 compares keys after decoding them
    to Unicode. For keys in one encoding the two orders agree in practice; in a tree that mixes
    PDFDocEncoding and UTF-16BE keys they do not, and qpdf then fails to find keys that are
    there (measured: adding an ASCII key to the UTF-16BE `/EmbeddedFiles` of "Isartor test suite
    manual.pdf" made `key in NameTree` false for both keys, while listing still returned both).
    R-7.9.6-11 allows any encoding "as long as it is self-consistent": a caller adding a key
    should encode it as the tree's existing keys are encoded. This library does not decode keys
    and cannot check that.

## [0.10.2] — 2026-12-06 (proposed)

### Fixed

- **Writing a large document no longer needs heap many times the size of the output**
  (`SPEC-NORMATIVEPDF-SERIALIZE-002`, `SPEC-NORMATIVEPDF-SERIALIZE-003`, OpenSpec change
  `bytewriter-chunks`, #10).
  - Symptom: pdf-writer-mcp's `delete_pages "1"` on the S1000D Issue 7 specification (56.1 MB,
    3,700 pages, 64.2 MB written) reached 1,995 MB of heap inside `save()` and ran out of memory
    with a 256 MiB heap limit (pdf-writer-mcp#39). A document holding 4 MiB of literal strings
    needed more than 512 MiB.
  - Cause: `ByteWriter` held every piece passed to `bytes()` as its own `Uint8Array`, and names
    and literal strings passed one array per byte written as itself. A small `Uint8Array` costs
    about 219 bytes of heap. Writing Issue 7 called `bytes()` 7,581,891 times.
  - Now writes under 4 KiB are packed into 64 KiB blocks; writes of 4 KiB or more are still held
    as the array passed (so an incremental update does not copy the original file). Names and
    literal strings pass the bytes written as themselves in runs. The bytes written and
    `ByteWriter.length` are unchanged.
  - Measured (Linux x64, Node 22.23.5, one run each, the highest heap `--trace-gc` reported
    before a collection): Issue 7 `delete_pages "1"` went from 1,995 MB and 6.4 s to 250 MB and
    2.7 s, and passes with a 256 MiB heap limit. The output is byte-identical.
  - Bytes unchanged across the corpus: every pdf20examples (7) and veraPDF-corpus (2,907) specimen,
    plus 3 working files was rewritten three ways (cross-reference table, stream, object streams) and
    given an incremental update two ways (table, stream) with 0.10.1 and with this change;
    all 14,450 outputs are identical (SHA-256), and the 59 that fail fail the same way on both.
  - `bytes()` now documents that the caller shall not change an array after passing it.
  - Why it was not caught: tests checked the bytes written, not the memory used to write them,
    and no fixture was large enough for the difference to show.

## [0.10.1] — 2026-12-06

### Fixed

- **`PdfDocumentEditor.allocate()` and `appendUpdateTo(…, { xref: 'stream' })` no longer throw
  on documents with large cross-reference tables** (`SPEC-NORMATIVEPDF-DOC-001`,
  `SPEC-NORMATIVEPDF-SERIALIZE-001`, OpenSpec change `allocate-large-xref`, #8).
  - Symptom: `RangeError: Maximum call stack size exceeded`. The S1000D Issue 4.2 specification
    (46.8 MB, 290,178 cross-reference entries) could not receive a single new object, so
    pdf-writer-mcp's `add_annotation` failed on it.
  - Cause: the highest object number was computed as `Math.max(...xref.keys())`. Spread
    arguments are placed on the call stack, which runs out at a few hundred thousand entries.
    Both places now compare the numbers in a loop. The returned numbers are unchanged.
  - Why it was not caught: no test or corpus specimen had more than a few thousand objects.
    `tests/large-xref.test.ts` now writes 300,000 objects and reopens them.

## [0.10.0] — 2026-12-05

### Added

- **`parsePdf` reads through a `ByteSource`** (`SPEC-NORMATIVEPDF-SYNTAX-004`,
  `SPEC-NORMATIVEPDF-FILE-010`, `SPEC-NORMATIVEPDF-FILE-011`, OpenSpec change `byte-source`).
  `parsePdf`, `readXrefChain`, `readXrefSectionAt`, `PdfDocument` and `ByteCursor` accept, in
  addition to the whole file as a `Uint8Array`, a source with `length`, a synchronous
  `read(start, end)` and an optional `blockSize`. Objects were already parsed only when asked
  for, so on an intact file only the header, the end of the file, the cross-reference sections
  and the fetched objects are read; the caller no longer has to hold the whole file in memory
  first (pdf-reader-mcp#59). `ByteCursor` keeps one block of the source at a time; `%PDF-` and
  `startxref` are searched block by block with an overlap so a match across a boundary is not
  missed. The library still does not know how bytes are fetched, and does not cache blocks —
  the source does. Reading is synchronous because object parsing is.
- `ByteSource`, `ByteInput`, `DEFAULT_BLOCK_SIZE` and `isByteSource` are exported.
- `PdfDocument.input` holds what the document was opened from.
- `scripts/source-corpus.mjs` opens every corpus specimen from the `Uint8Array` and from a source
  and compares the version, origin, merged cross-reference table, trailer, `chainStop` and every
  listed object. Across veraPDF-corpus: **2907/2907 identical** at block sizes 7 and 65,536;
  pdf20examples and `_wout` also at block size 1. With the last 4 KiB of what the source serves
  zeroed, 2906/2907 differ — the instrument can see a difference.

### Changed

- `PdfDocument.bytes` is a getter. For a document opened from a `Uint8Array` it returns that array,
  as before. For a document opened from a source it reads the whole file on first use
  (`read(0, length)`) and keeps it; appending an incremental update needs the whole file.

### Unchanged

- Everything a `Uint8Array` caller sees: the corpus gates stay at 7/7 (pdf20examples) and
  2886/2907 (veraPDF-corpus), the round trip at 7/7, and parsing the whole veraPDF-corpus takes
  the same time within run-to-run noise (1.95–1.97 s before, 1.61–1.98 s after, three runs each).

## [0.9.1] — 2026-11-03

### Fixed

- **`decodeTextString` reads an unpaired UTF-16 surrogate as U+FFFD** (`SPEC-NORMATIVEPDF-TEXT-012`,
  OpenSpec change `text-malformed-unicode`). §7.9.2.2.1 does not say how to read ill-formed
  UTF-16BE or UTF-8; 0.9.0 answered in three ways — an odd trailing byte became U+FFFD, bytes
  the UTF-8 decoder could not read became U+FFFD, but a high surrogate with no low surrogate
  after it (or a low one with no high one before it) was returned as is. JavaScript strings can
  hold such a code unit, so the caller received a string that changed when it was next encoded
  (`TextEncoder` turns it into U+FFFD) — what a reader returned and what a screen showed were
  not the same text. Each unpaired surrogate now reads as U+FFFD, one code unit at a time;
  a surrogate pair still reads as one character. None of the three cases had a test; all three
  now do. Across the veraPDF-corpus and pdf20examples (2,899 files parsed, 36,834 string
  objects, 272 of them UTF-16BE and 16 UTF-8), `decodeTextString` returns the same text before
  and after the change for every string — no specimen carries an unpaired surrogate. The public
  API is unchanged. Writing (`encodeTextString` given a lone surrogate) is not covered.

## [0.9.0] — 2026-08-27

The §7.9 text-string layer: decoding a string object into readable text, and
reading and writing dates. The requirement came from consumers — four of them
were implementing the same thing four different ways.

### Added — text strings (§7.9.2)

- `decodeTextString(bytes)` reads a text string in any of the three encodings
  R-7.9.2.2.1-2 allows, told apart by what the bytes begin with: `FE FF` for
  UTF-16BE (R-7.9.2.2.1-3), `EF BB BF` for UTF-8 (R-7.9.2.2.1-4, PDF 2.0), and
  PDFDocEncoding otherwise. Supplementary characters survive
  (R-7.9.2.2.1-5).
- `encodeTextString(text)` writes PDFDocEncoding when every character has a
  code point in Table D.3, and UTF-16BE with a byte order mark otherwise. The
  caller does not choose: choosing leaves a path where a string is written in
  an encoding that cannot hold it. A string whose PDFDocEncoded bytes would
  begin `FE FF` or `EF BB BF` also goes to UTF-16BE, because it would be read
  back as a different encoding (NOTE 3 and NOTE 4 of §7.9.2.2.1).
- `stripLanguageEscape(text)` removes language escape sequences (§7.9.2.2.2).
  The clause says they may appear *anywhere* in a Unicode text string, so this
  is not limited to the start. It is not applied to PDFDocEncoded strings:
  PDFDocEncoding has no ESCAPE — byte 0x1B is U+02D9 DOT ABOVE — so the
  sequence cannot be written in one, and removing it there would delete text.
- `pdfDocDecode` / `pdfDocEncode` / `UNDEFINED_CODES` / `TABLE_D3_DEFECTS`
  (§7.9.2.3, Annex D.3). The table is transcribed from Table D.3, not from
  another library: 232 defined code points and 24 undefined ones.

### Added — dates (§7.9.4)

- `parsePdfDate(value)` returns the fields (`PdfDate`) or `null`. Every rule
  the clause states is enforced: the `D:` prefix and the year are required and
  every later field needs its predecessors (R-7.9.4-12); the APOSTROPHE needs
  the hour offset (R-7.9.4-14) and the minute offset needs the APOSTROPHE
  (R-7.9.4-15); MM and DD default to 01 and the rest to zero (R-7.9.4-16); no
  UT information means GMT (R-7.9.4-17). The terminating APOSTROPHE of PDF 1.7
  and earlier is accepted (NOTE 2 of §7.9.4).
- `formatPdfDate(when)` writes the ISO 32000-2 form in UT, **without** a
  terminating APOSTROPHE. That character belongs to PDF 1.7 and earlier; NOTE 2
  recommends accepting it on input, not writing it.

### Measured

- **Differential oracle against pdf-lib** (`scripts/text-oracle.mjs`; pdf-lib is
  not a dependency — install it for the run). Over the corpus, 2,916 of 2,917
  files read: **2,606 of 2,612 text strings are byte-identical**. All six
  differences are the UTF-8 byte order mark, which pdf-lib 1.x does not handle;
  the clause is right, so the difference is recorded as an improvement.
  **938 of 941 dates are read alike** (against the regular expression
  `@shuji-bonji/pdf-constraints` uses today), and three are read by neither —
  two of those are dates behind a UTF-8 byte order mark, which this library
  reads once the string has been decoded (938 → 940), and one is written in
  ISO 8601, which is not the form §7.9.4 defines.
- **T-3, seven ways, all of them turn tests red**: removing the UTF-16BE mark
  check (10 tests), removing the UTF-8 mark check (4), not removing language
  escapes (7), folding a supplementary character into one code unit (2), not
  avoiding a PDFDocEncoding that collides with a mark (1), making the date
  APOSTROPHE optional (1), and allowing undefined code points to be written (1).
- Round trip over four axes plus all 232 defined bytes. The language-escape axis
  is deliberately not the identity: decoding removes the sequence.

### Note — Table D.3 contradicts itself in three rows

Recorded in `TABLE_D3_DEFECTS`. All three are rows the Notes column marks `U`
(undefined in PDFDocEncoding), so no conforming string reaches them:

- 0x16 — the Unicode column says U+0017 while the name says "(SYNCRONOUS
  IDLE)", which is U+0016; 0x16 and 0x17 are given the same code point.
  pdf-lib 1.x has the same defect, transcribed from the same table.
- 0x04 — named "(END OF TEXT)", which is 0x03.
- 0x38 — named "DIGIT EIGJT".

The Unicode column is followed, since that is the column a decoder reads.
Separately, the glyph names in NOTE 4 of §7.9.2.2.1 do not match the code
points of Table D.3: the first of "dieresis, guillemotright, questiondown" is
U+00A8, which is byte 0xA8, not the byte 0xEF the note is about.

### Gates

Unchanged: 2886/2907 parsed, 2881 round-tripped, `qpdf --check` 2881/2881
introducing nothing new, inflate differential oracle byte-identical over 1,395
and 1,386 comparisons.

## [0.8.0] — 2026-08-24

Phase 4 (encryption, ADR-0008) — read and write sides of the standard
security handler.

### Added — reading (§7.6)

- Standard security handler decryption: RC4 (V 1/2, R 2–4), AES-128-CBC
  (AESV2, V 4), AES-256-CBC (AESV3, V 5/R 6), and AES-GCM (AESV4, V 6/R 7 —
  ISO/TS 32003). Key derivation Algorithms 2, 2.A, 2.B; user and owner
  password authentication (Algorithms 6/7, 11/12); the R 6 Perms "adb"
  check. Crypto primitives (MD5, RC4, SHA-256/384/512, AES-CBC/ECB,
  AES-GCM) are pure TS with clause/RFC anchors; the tests replay every one
  through node:crypto (RC4 through RFC 6229 vectors) as a differential
  oracle.
- `parsePdf(bytes, { password })` decrypts strings and streams on
  materialisation, applying the §7.6.2 exceptions (trailer /ID, the
  encryption dictionary, signature /Contents under /ByteRange, and — for
  cross-reference streams — the whole object). `PdfDocument.encryption`
  exposes the observed facts.
- An encrypted document without a decryptor now refuses `getObject` by
  name (ADR-0008 decision 3): ciphertext is never returned wearing a
  plaintext face. Two corpus specimens used to do exactly that.

### Added — writing (§7.6, ISO/TS 32003)

- `encryptPdf(objects, trailer, options)` writes a standard-security-handler
  PDF at revision 6 (AES-256-CBC, AESV3) or revision 7 (AES-GCM, AESV4 —
  ISO/TS 32003). Encryption-dictionary derivation Algorithms 8/9/10; the
  file key is used directly (no per-object key for R 6/7). AES-GCM is pure
  TS (CTR + GHASH); the random source is `globalThis.crypto.getRandomValues`
  by default and injectable for reproducible tests.

### Measurements

- Corpus parse gate **2884 → 2886/2907** (the two AES-GCM/AES-256 specimens
  that were named errors are now read decrypted); every *pass* specimen
  parses; round-trip **2881/2881** unchanged (encrypted specimens stay
  not-measurable — write-side encryption is not a round trip). Inflate
  differential oracle 1,395 comparisons, all byte-identical.
- Write-side acceptance is two-sided: an AESV3 document is decrypted whole
  by qpdf 11.9.0 (`--decrypt`; `--check` clean); an AESV4 document is
  decrypted per object by node:crypto (qpdf 11.9.0 refuses R 7/V 6).

### Deferred

- ISO/TS 32004 (MAC / integrity protection) — a CMS/ASN.1 layer with no
  independent verifier available (qpdf and veraPDF do not implement it) and
  no demand. It will be built requirement-driven (ADR-0008 decision 4).

## [0.7.0] — 2026-08-22

- Own-implementation inflate (RFC 1950/1951, pure TS); the interim native
  path becomes a differential oracle (ADR-0003). Phases 0–3 implementation
  items closed. First Trusted Publisher release (npm OIDC) with provenance.
