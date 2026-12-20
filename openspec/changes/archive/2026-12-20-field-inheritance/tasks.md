## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）

## 2. 受入テストを先に書く

- [x] 2.1 DOC-005・006 の Scenario をテストにする（`tests/field-tree.test.ts`）。describe / it の名前に仕様 ID と Scenario 名を書く

## 3. 実装

- [x] 3.1 `src/doc/field-tree.ts`: `inheritedFieldAttribute`・`FIELD_INHERITABLE`・`MAX_FIELD_DEPTH`
- [x] 3.2 `src/index.ts` から公開する

## 4. 確認

- [x] 4.1 typecheck・test・check（biome）・build・`openspec validate --all --strict`・`spec-ids check`
