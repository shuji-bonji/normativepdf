# Tasks

## 0. 前提

- [x] 0.1 pdf-reader-mcp#59 の手順 0（`Proxy` の代役をコーパス 2,917 件と qpdf で作った 8 種類で回し、答えの差 0 件）
- [x] 0.2 読み口を同期にすること・`PdfDocument.bytes` の互換を保つこと・塊の保存は読み口の側で行うこと・版 0.10.0 を 2026-12-05 に決定
- [x] 0.3 `syntax`・`file` の初版起こし（#5・#6）

## 1. 受入テスト

- [x] 1.1 `tests/byte-source.test.ts`: SYNTAX-004 の 4 件（読んだ範囲を記録するテストの読み口を作る）
- [x] 1.2 同: FILE-010 の 4 件・FILE-011 の 3 件
- [x] 1.3 変更前の `src/` で 1.1・1.2 が落ちることを確かめる（型で落ちる場合は、`any` に逃がさず、落ちることを記録する）

## 2. 実装

- [x] 2.1 `src/syntax/byte-source.ts`: `ByteSource`・`ByteInput`
- [x] 2.2 `src/syntax/byte-cursor.ts`: 窓
- [x] 2.3 `src/file/file-parser.ts`: 2 つの探索・関数の引数の型・`PdfDocument.bytes` の getter と `input`
- [x] 2.4 `src/file/xref-stream.ts`: 引数の型
- [x] 2.5 `src/index.ts`: `ByteSource`・`ByteInput` を公開する

## 3. 確かめる

- [x] 3.1 `scripts/source-corpus.mjs`（`Uint8Array` と読み口の答えを比べる）。計器を壊すと差が出ることを先に確かめる
- [x] 3.2 pdf20examples・_wout を `blockSize` 1・7・65,536、veraPDF-corpus を 7・65,536 で回し、差 0 件
- [x] 3.3 `corpus:parse`・`corpus:survey`・`roundtrip-corpus.mjs` の基準線が変わらない
- [x] 3.4 CI の一覧（typecheck・test・lint・`openspec validate --all`・`spec-ids check`）が終了コード 0
- [x] 3.5 CHANGELOG・版（0.10.0）・README（英・日）の API の節

## 4. 承認と取り込み（人が判断する）

- [x] 4.1 人が `proposal.md` の front matter に `approved: YYYY-MM-DD` と `pr: N` を書く
- [x] 4.2 `openspec archive byte-source`
