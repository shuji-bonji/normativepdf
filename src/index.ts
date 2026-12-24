/**
 * normativepdf — clause-driven PDF library.
 * Stage 0 surface: COS object model + lexical layer.
 */

export type {
  ConformanceLevel,
  Declaration,
  DeclarationEvidence,
  DocumentFacts,
  UnmetRequirement,
} from './conformance/declare.js';
export { DeclarationRefused, declareConformance } from './conformance/declare.js';
export type { ContentContext } from './content/content-stream.js';
export { ContentStreamBuilder, ContentStreamError } from './content/content-stream.js';
export type {
  CosArray,
  CosBoolean,
  CosDict,
  CosInteger,
  CosName,
  CosNull,
  CosObject,
  CosReal,
  CosRef,
  CosStream,
  CosString,
} from './cos/types.js';
export { COS_FALSE, COS_NULL, COS_TRUE, dictGet, dictGetRaw } from './cos/types.js';
export type { CreateOptions, EditorUpdateOptions } from './doc/document.js';
export { PdfDocumentEditor } from './doc/document.js';
export type {
  FieldReader,
  FieldWalkStop,
  FieldWalkStopKind,
  InheritedFieldAttribute,
} from './doc/field-tree.js';
export { FIELD_INHERITABLE, inheritedFieldAttribute, MAX_FIELD_DEPTH } from './doc/field-tree.js';
export type {
  NodeEntry,
  PageEntry,
  PageTree,
  PageTreeReader,
  PageTreeViolation,
} from './doc/page-tree.js';
export {
  checkPageTree,
  countCorrections,
  INHERITABLE,
  inheritedAttribute,
  PageTreeError,
  readPageTree,
  withCount,
} from './doc/page-tree.js';
export {
  aesGcmDecryptIvPrefixed,
  aesGcmEncryptIvPrefixed,
} from './encrypt/aes-gcm.js';
export type { EncryptionInfo } from './encrypt/document-decryptor.js';
export { DocumentDecryptor } from './encrypt/document-decryptor.js';
export { DocumentEncryptor } from './encrypt/document-encryptor.js';
export type { DecryptionOptions } from './encrypt/encrypt-dictionary.js';
export { buildDocumentDecryptor } from './encrypt/encrypt-dictionary.js';
export type {
  AuthenticationResult,
  CryptMethod,
  StandardEncryptParams,
} from './encrypt/standard-handler.js';
export { EncryptionError, StandardSecurityHandler } from './encrypt/standard-handler.js';
export type {
  EncryptDictValues,
  Permissions,
  RandomBytes,
  WriteMethod,
} from './encrypt/standard-handler-writer.js';
export { deriveEncryptDictValues, encryptBytes } from './encrypt/standard-handler-writer.js';
export type {
  ObjectHead,
  ParsePdfOptions,
  XrefChain,
  XrefChainStop,
  XrefCompressed,
  XrefEntry,
  XrefFree,
  XrefInUse,
  XrefSection,
  XrefUnknown,
} from './file/file-parser.js';
export {
  PdfDocument,
  parsePdf,
  readXrefChain,
  readXrefSectionAt,
  TruncatedHistoryError,
} from './file/file-parser.js';
export type { ParsedObjectStream } from './file/object-stream.js';
export { loadObjectStream, objectFromStream } from './file/object-stream.js';
export { type DecodeOptions, decodeStream } from './filter/decode.js';
export { type EncodedStream, type EncodeFilter, encodeStream } from './filter/encode.js';
export { FilterError } from './filter/error.js';
export { inflate } from './filter/inflate.js';
export {
  applyPredictor,
  DEFAULT_PREDICTOR_PARMS,
  type PredictorParms,
} from './filter/predictor.js';
export type {
  BuiltType0Font,
  FontNote,
  FontObjectSink,
  FontProgram,
  FontProgramFormat,
  Type0FontSpec,
} from './font/embedded-font.js';
export {
  buildType0Font,
  FontProgramError,
  fontFileEntry,
  sniffFontProgram,
  subsetTag,
} from './font/embedded-font.js';
export type { EncryptPdfOptions } from './serialize/encrypt-writer.js';
export { encryptPdf } from './serialize/encrypt-writer.js';
export type { WritableObject, WriteFileOptions } from './serialize/file-writer.js';
export { collectObjects, rewrite, writeFile } from './serialize/file-writer.js';
export type {
  AppendUpdateInput,
  AppendUpdateResult,
  AppendUpdateSectionResult,
  AppendUpdateToOptions,
  DeletedObject,
} from './serialize/incremental.js';
export { appendUpdate, appendUpdateSection, appendUpdateTo } from './serialize/incremental.js';
export type { BuiltObjectStream, CompressedPlacement } from './serialize/object-stream-writer.js';
export { buildObjectStream, partitionForObjectStream } from './serialize/object-stream-writer.js';
export { ByteWriter, writeIndirectObject, writeObject } from './serialize/object-writer.js';
export type { BuiltXrefStream, XrefStreamEntry } from './serialize/xref-stream-writer.js';
export { buildXrefStream } from './serialize/xref-stream-writer.js';
export type { NameTree, NameTreeOptions } from './struct/name-tree.js';
export {
  compareNameTreeKeys,
  compareNameTreeKeysAsText,
  insertIntoNameTree,
  lookupNameTree,
  NameTreeError,
  readNameTree,
  removeFromNameTree,
} from './struct/name-tree.js';
export type { NumberTree } from './struct/number-tree.js';
export {
  insertIntoNumberTree,
  lookupNumberTree,
  NumberTreeError,
  readNumberTree,
  removeFromNumberTree,
} from './struct/number-tree.js';
export type {
  ParentLookup,
  ParentTree,
  ParentTreeAddition,
  ParentTreeAnomaly,
  ParentTreeAnomalyKind,
  ParentTreeEdit,
  ParentTreeQuery,
} from './struct/parent-tree.js';
export {
  addToParentTree,
  lookupParentTree,
  PARENT_TREE_ANOMALY_KINDS,
  ParentTreeError,
  readParentTree,
  removeFromParentTree,
} from './struct/parent-tree.js';
export type {
  BuiltStructTree,
  StructElementOptions,
  StructObjectSink,
} from './struct/struct-tree.js';
export {
  StructElement,
  StructTreeBuilder,
  StructTreeError,
  TaggedStream,
} from './struct/struct-tree.js';
export type {
  StructElementKid,
  StructElementNode,
  StructKid,
  StructMarkedContentKid,
  StructObjectKid,
  StructTreeAnomaly,
  StructTreeAnomalyKind,
  StructTreePageIndex,
  StructTreeReading,
} from './struct/struct-tree-reading.js';
export {
  indexStructTreePages,
  readStructTree,
  STRUCT_TREE_ANOMALY_KINDS,
  structPageKey,
} from './struct/struct-tree-reading.js';
export type {
  KeyTree,
  TreeAnomaly,
  TreeAnomalyKind,
  TreeEdit,
  TreeEntry,
  TreeLookup,
  TreeResolver,
} from './struct/tree-walk.js';
export { MAX_TREE_DEPTH, TREE_ANOMALY_KINDS } from './struct/tree-walk.js';
export {
  EOF,
  hexValue,
  isDelimiter,
  isDigit,
  isHexDigit,
  isNewline,
  isOctalDigit,
  isRegular,
  isWhitespace,
} from './syntax/byte-classes.js';
export { ByteCursor } from './syntax/byte-cursor.js';
export type { ByteInput, ByteSource } from './syntax/byte-source.js';
export { DEFAULT_BLOCK_SIZE, isByteSource } from './syntax/byte-source.js';
export type { Token } from './syntax/lexer.js';
export { isTokenBoundary, LexError, nextToken } from './syntax/lexer.js';
export type { IndirectObject, ParseObjectOptions } from './syntax/object-parser.js';
export { ParseError, parseIndirectObject, parseObject } from './syntax/object-parser.js';
export { TokenReader } from './syntax/token-reader.js';
export type { PdfDate } from './text/date.js';
export { formatPdfDate, parsePdfDate } from './text/date.js';
export {
  pdfDocDecode,
  pdfDocEncode,
  TABLE_D3_DEFECTS,
  UNDEFINED_CODES,
} from './text/pdfdoc-encoding.js';
export {
  decodeTextString,
  encodeTextString,
  stripLanguageEscape,
} from './text/text-string.js';
