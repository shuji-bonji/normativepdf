## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）

## 2. 受入テストを先に書く

- [x] 2.1 DOC-003・004 の Scenario をテストにする。describe / it の名前に仕様 ID と Scenario 名を書く。落ちることを確かめる

## 3. 実装

- [x] 3.1 `src/file/file-parser.ts`: 使用中のオブジェクトを値の終わりまで読む内部の関数（キャッシュに入れない）
- [x] 3.2 `src/doc/document.ts`: `#scanReferences` をそれに替える
- [x] 3.3 `src/doc/page-tree.ts`: `/Contents` の検査をストリームの中身を読まない形に
- [x] 3.4 CHANGELOG の `## [Unreleased]`
- [x] 3.5 実装を元に戻して、受入テストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 既存のテストがすべて通る
- [x] 4.2 `npx openspec validate --all --strict && npx spec-ids check` が通る
- [x] 4.3 pdf-writer-mcp の set_metadata・add_annotation・add_bookmarks・attach_file を 199 MiB の文書で測り、約 100 MiB に収まることを record.md に書く
- [x] 4.4 `openspec archive scan-without-stream-data --yes`
