# Tasks

提案（proposal.md）の `approved` が埋まるまで、2 以降には入りません。

## 1. 提案

- [x] 1.1 条文を pdf-spec-mcp で読む（§7.9.6・§7.9.7・§14.7.5.4・Table 354・Table 32）
- [x] 1.2 コーパスと S1000D Issue 4.2 で、数の木・名前の木の形を数える
- [x] 1.3 proposal.md と差分の `specs/struct/spec.md`（STRUCT-001〜014）
- [x] 1.4 人の承認（「人が判断すること」10 点、`approved`・`pr`）

## 2. 受入テスト

- [ ] 2.1 `tests/helpers/` に、数の木・名前の木・親ツリーの検体を組む関数（根が `/Nums`、深さ 2、STRUCT-004〜008 の各形）
- [ ] 2.2 `tests/number-tree.test.ts`: STRUCT-001・002・004〜011。describe / it の名前に仕様 ID と Scenario 名を書く
- [ ] 2.3 `tests/name-tree.test.ts`: STRUCT-003 と、名前の木での 008・011 の Scenario
- [ ] 2.4 `tests/parent-tree.test.ts`: STRUCT-012〜014
- [ ] 2.5 実装の前に 2.2〜2.4 が落ちることを確かめる。期待値を仕様 ID のために変えない

## 3. 実装

- [ ] 3.1 `src/struct/number-tree.ts`・`name-tree.ts`（歩き方は 1 つ。鍵の型と比べ方を差し替える）
- [ ] 3.2 `src/struct/parent-tree.ts`
- [ ] 3.3 `src/index.ts` の export、TSDoc（`docs:reference` の warning 0）
- [ ] 3.4 検出を 1 つずつ逆にして、対応するテストが落ちることを確かめる（GUARDS T-3）

## 4. 確かめる

- [ ] 4.1 コーパス 2,917 件を実装した関数で読み直し、木の数・項目の数・記録の件数が proposal.md の表と一致する
- [ ] 4.2 S1000D Issue 4.2 に `addToParentTree` を当てて保存し、項目 12,896・節 429・`/ParentTreeNextKey` 13327・書き換え 3 オブジェクトを確かめる
- [ ] 4.3 Isartor test suite manual.pdf の `/EmbeddedFiles` に `insertIntoNameTree` で 1 項目足し、項目 2 件・根が `/Kids` だけを確かめる
- [ ] 4.4 4.2・4.3 の出力を pikepdf（qpdf）の `NumberTree`・`NameTree` で列挙し、`qpdf --check` を通す
- [ ] 4.5 `npm test`、`corpus:survey`・`roundtrip:survey` が変更の前と同じ
- [ ] 4.6 pdf-writer-mcp の `struct-annot.ts` を仮に乗り換えた dist で、S1000D Issue 4.2 に `add_annotation` をかけ、親ツリーの項目が 12,896 になることを確かめる（乗り換えそのものは pdf-writer-mcp の変更）
- [ ] 4.7 CHANGELOG（0.11.0 案）、ROADMAP、ADR-0011 の「測っていないこと」の更新
- [ ] 4.8 record.md
- [ ] 4.9 `openspec archive` の後、`openspec/specs/struct/spec.md` の先頭に front matter（`spec_id: NORMATIVEPDF`・`approved`・`pr`・`introduced_by: number-name-parent-tree`）と Purpose・「できないこと」を書き足す（OpenSpec 1.14.1 は差分の front matter を写さない）
- [ ] 4.10 `npx openspec validate --all && npx spec-ids check` が通る。`spec-ids pr-scope` は archive の後に回す
