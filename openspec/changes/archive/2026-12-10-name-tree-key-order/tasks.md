# Tasks

提案（proposal.md）の `approved` が埋まるまで、2 以降には入りません。

## 1. 提案

- [x] 1.1 条文を pdf-spec-mcp で読む（§7.9.6 は 2026-12-09、§7.9.2.2.1 は 2026-12-10）
- [x] 1.2 コーパスと S1000D Issue 4.2 の名前の木を、3 つの順で調べる
- [x] 1.3 pdf-writer-mcp 0.32.0 が書く、符号化の混ざった木を測る
- [x] 1.4 proposal.md と差分の `specs/struct/spec.md`（MODIFIED 003、ADDED 015・016）
- [x] 1.5 人の承認（「人が判断すること」8 点、`approved`・`pr`）

## 2. 受入テスト

- [x] 2.1 変更の前のテストの件数を測って記録する
- [x] 2.2 `tests/name-tree.test.ts` に STRUCT-015・016 の Scenario を足す。describe / it の名前に仕様 ID と Scenario 名を書く。期待値を仕様 ID のために変えない
- [x] 2.3 実装の前に 2.2 が落ち、STRUCT-003 の既存の 2 件が通ることを確かめる

## 3. 実装

- [x] 3.1 順の比べ方と、等しいかどうかを分ける（`tree-walk.ts` は変えず、`name-tree.ts` の `keysFor` で、渡された比べ方が 0 のときにバイト列の順を使う比べ方を組んだ。record.md）
- [x] 3.2 `name-tree.ts`: `NameTreeOptions`・`compareNameTreeKeysAsText`、4 つの関数の引数
- [x] 3.3 `src/index.ts` の export、TSDoc（`docs:reference` の warning 0）
- [x] 3.4 実装を 1 か所ずつ逆にして、対応するテストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 コーパス 2,914 件の名前の木を、引数なしと `compareNameTreeKeysAsText` の両方で読み、記録の件数を比べる
- [x] 4.2 pdf-writer-mcp 0.32.0 が書いた符号化の混ざった木に、`compareNameTreeKeysAsText` を渡して足し、pikepdf で 3 つの鍵が引けることと `qpdf --check` を確かめる
- [x] 4.3 Isartor test suite manual.pdf に、`compareNameTreeKeysAsText` を渡して ASCII の鍵を足し、pikepdf で 2 つの鍵が引けることを確かめる
- [x] 4.4 `npm test`、`corpus:survey`・`roundtrip:survey` が変更の前と同じ
- [x] 4.5 CHANGELOG（0.12.0 案）、ROADMAP、ADR-0011 への追記
- [x] 4.6 record.md
- [x] 4.7 `openspec archive` の後、`npx openspec validate --all && npx spec-ids check` が通る（警告の件数も読む）。`spec-ids pr-scope` は archive の後に回す
