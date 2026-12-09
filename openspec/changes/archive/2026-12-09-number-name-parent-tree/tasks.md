# Tasks

提案（proposal.md）の `approved` が埋まるまで、2 以降には入りません。

## 1. 提案

- [x] 1.1 条文を pdf-spec-mcp で読む（§7.9.6・§7.9.7・§14.7.5.4・Table 354・Table 32）
- [x] 1.2 コーパスと S1000D Issue 4.2 で、数の木・名前の木の形を数える
- [x] 1.3 proposal.md と差分の `specs/struct/spec.md`（STRUCT-001〜014）
- [x] 1.4 人の承認（「人が判断すること」10 点、`approved`・`pr`）

## 2. 受入テスト

- [x] 2.1 `tests/helpers/key-trees.ts` に、数の木・名前の木・親ツリーの検体を組む関数（根が `/Nums`、深さ 2、STRUCT-004〜008 の各形）
- [x] 2.2 `tests/number-tree.test.ts`: STRUCT-001・002・004〜011。describe / it の名前に仕様 ID と Scenario 名を書く
- [x] 2.3 `tests/name-tree.test.ts`: STRUCT-003 と、名前の木での 008〜011 の Scenario
- [x] 2.4 `tests/parent-tree.test.ts`: STRUCT-012〜014
- [ ] 2.5 実装の前に 2.2〜2.4 が落ちることを確かめる（**していない。実装を先に書いた。** 代わりに 3.4 で、実装を 1 か所ずつ逆にした 48 通りのすべてでテストが落ちることを確かめた。record.md）

## 3. 実装

- [x] 3.1 `src/struct/tree-walk.ts`（歩き方は 1 つ）・`number-tree.ts`・`name-tree.ts`（鍵の型と比べ方を差し替える）
- [x] 3.2 `src/struct/parent-tree.ts`
- [x] 3.3 `src/index.ts` の export、TSDoc（`docs:reference` の warning 0）
- [x] 3.4 検出を 1 つずつ逆にして、対応するテストが落ちることを確かめる（GUARDS T-3。48 通り）

## 4. 確かめる

- [x] 4.1 コーパスを実装した関数で読み直し、木の数・項目の数・記録の件数が proposal.md の表と一致する（クラウドの作業環境の 2,914 件。作業用の 3 件は無いので、構造木の根は 590 件、`/ParentTreeNextKey` があるのは 438 件）
- [x] 4.2 S1000D Issue 4.2 に `addToParentTree` を当てて保存し、項目 12,896・節 429・`/ParentTreeNextKey` 13327・書き換え 3 オブジェクトを確かめる
- [x] 4.3 Isartor test suite manual.pdf の `/EmbeddedFiles` に `insertIntoNameTree` で 1 項目足し、項目 2 件・根が `/Kids` だけを確かめる（鍵の符号化で qpdf の結果が変わる。record.md）
- [x] 4.4 4.2・4.3 の出力を pikepdf（qpdf）の `NumberTree`・`NameTree` で列挙し、`qpdf --check` を通す
- [x] 4.5 `npm test`、`corpus:survey`・`roundtrip:survey` が変更の前と同じ
- [ ] 4.6 pdf-writer-mcp の `struct-annot.ts` を仮に乗り換えた dist で、S1000D Issue 4.2 に `add_annotation` をかける（していない。pdf-writer-mcp の変更で行う。コアの関数を直接当てた結果は 4.2）
- [x] 4.7 CHANGELOG（0.11.0 案。`package.json` の版は上げない）、ROADMAP
- [x] 4.7b ADR-0011 をこの PR に入れる（2026-12-09 の判断）。状態を Accepted にし、1 段目の実装で分かったこと・受入の状態・「測っていないこと」を更新
- [x] 4.8 record.md
- [x] 4.9 `openspec archive` の後、`openspec/specs/struct/spec.md` の先頭に front matter（`spec_id: NORMATIVEPDF`・`approved`・`pr`・`introduced_by: number-name-parent-tree`）と Purpose・「できないこと」を書き足す（OpenSpec 1.14.1 は差分の front matter を写さない）
- [x] 4.10 `npx openspec validate --all && npx spec-ids check` が通る。`spec-ids pr-scope` は archive の後に回す
