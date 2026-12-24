# Tasks

提案（proposal.md）の `approved` が埋まるまで、2 以降には入りません。

## 1. 提案

- [x] 1.1 条文を pdf-spec-mcp で読む（§14.7.2 Table 354・355、§14.7.5.1〜§14.7.5.4 Table 357・358、§14.8.2.5）
- [x] 1.2 コーパスと S1000D Issue 4.2 で、構造木の形を数える
- [x] 1.3 proposal.md と差分の `specs/struct/spec.md`（STRUCT-017〜022）
- [x] 1.4 人の承認（「人が判断すること」7 点、`approved`・`pr`）

## 2. 受入テスト

- [x] 2.1 `tests/helpers/struct-trees.ts` に、構造木の検体を組む関数（STRUCT-020・021 の各形はコーパスに 0 件なので、手で組む）
- [x] 2.2 `tests/struct-tree-reading.test.ts`: STRUCT-017〜022。describe / it の名前に仕様 ID と Scenario 名を書く
- [ ] 2.3 実装の前に 2.2 が落ちることを確かめる（**していない。実装を先に書いた。** 代わりに 3.3 で、実装を 1 か所ずつ逆にした 28 通りのうち 27 通りでテストが落ちることを確かめた。残る 1 通りは結果が変わらない書き換え。record.md）

## 3. 実装

- [x] 3.1 `src/struct/struct-tree-reading.ts`: `readStructTree`・`indexStructTreePages`、記録の種類の一覧。再帰ではなく積んで歩く
- [x] 3.2 `src/index.ts` の export、TSDoc（`docs:reference` の warning 0）
- [x] 3.3 検出を 1 つずつ逆にして、対応するテストが落ちることを確かめる（GUARDS T-3）

## 4. 確かめる

- [x] 4.1 コーパスと S1000D Issue 4.2 を `readStructTree` で読み直し、要素の数・内容項目の数・記録の件数が proposal.md の表と一致する
- [x] 4.2 S1000D Issue 4.2 での所要時間とメモリーを測り、record.md に書く
- [x] 4.3 `npm test`（767 件）、`corpus:survey`（2886/2907）・`roundtrip:survey`（2881。`--qpdf` なし）が変更の前と同じ、`dependencies: 0`
- [x] 4.4 CHANGELOG（0.15.0 案。`package.json` の版は上げない）、ROADMAP、ADR-0011（2 段目の状態・「測っていないこと」の更新）
- [x] 4.5 record.md
- [x] 4.6 `openspec archive`、`npx openspec validate --all --strict && npx spec-ids check`
