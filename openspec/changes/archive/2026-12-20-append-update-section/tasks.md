## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）

## 2. 受入テストを先に書く

- [x] 2.1 SERIALIZE-004・005、DOC-002、FILE-011 の Scenario をテストにする。describe / it の名前に仕様 ID と Scenario 名を書く。落ちることを確かめる

## 3. 実装

- [x] 3.1 `src/serialize/incremental.ts`: 追記分を書く部分を、元のバイト列を書かない形に切り出す。`appendUpdate`・`appendUpdateTo` はそれを使って今と同じ `bytes` を返す
- [x] 3.2 `appendUpdateSection`: 末尾の `startxref` と最後の 1 バイトを、読み口では末尾の塊だけから読む
- [x] 3.3 `src/doc/document.ts`: `PdfDocumentEditor.open(ByteInput)`、`appendUpdateSection()`
- [x] 3.4 `src/index.ts` の公開、README（英・日）、CHANGELOG の `## [Unreleased]`
- [x] 3.5 実装を元に戻して、受入テストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 既存のテストがすべて通る
- [x] 4.2 `npx openspec validate --all --strict && npx spec-ids check` が通る
- [x] 4.3 `openspec archive append-update-section --yes`
