# Tasks

提案（proposal.md）の `approved` が埋まるまで、2 以降には入りません。

## 1. 提案

- [x] 1.1 条文を pdf-spec-mcp で読む（§14.7.2 Table 354・355、§14.7.5.1〜§14.7.5.4 Table 357・358、§14.8.2.5）
- [x] 1.2 コーパスと S1000D Issue 4.2 で、構造木の形を数える
- [x] 1.3 proposal.md と差分の `specs/struct/spec.md`（STRUCT-017〜022）
- [ ] 1.4 人の承認（「人が判断すること」7 点、`approved`・`pr`）

## 2. 受入テスト

- [ ] 2.1 `tests/helpers/struct-trees.ts` に、構造木の検体を組む関数（STRUCT-020・021 の各形はコーパスに 0 件なので、手で組む）
- [ ] 2.2 `tests/struct-tree-reading.test.ts`: STRUCT-017〜022。describe / it の名前に仕様 ID と Scenario 名を書く
- [ ] 2.3 実装の前に 2.2 が落ちることを確かめる

## 3. 実装

- [ ] 3.1 `src/struct/struct-tree-reading.ts`: `readStructTree`・`indexStructTreePages`、記録の種類の一覧。再帰ではなく積んで歩く
- [ ] 3.2 `src/index.ts` の export、TSDoc（`docs:reference` の warning 0）
- [ ] 3.3 検出を 1 つずつ逆にして、対応するテストが落ちることを確かめる（GUARDS T-3）

## 4. 確かめる

- [ ] 4.1 コーパスと S1000D Issue 4.2 を `readStructTree` で読み直し、要素の数・内容項目の数・記録の件数が proposal.md の表と一致する
- [ ] 4.2 S1000D Issue 4.2 での所要時間とメモリーを測り、record.md に書く
- [ ] 4.3 `npm test`、`corpus:survey`・`roundtrip:survey` が変更の前と同じ、`dependencies: 0`
- [ ] 4.4 CHANGELOG（`[Unreleased]`）、ROADMAP、ADR-0011（2 段目の状態・「測っていないこと」の更新）
- [ ] 4.5 record.md
- [ ] 4.6 `openspec archive`、`npx openspec validate --all --strict && npx spec-ids check`
