# Tasks

## 1. 受入テスト

- [x] 1.1 `tests/large-xref.test.ts`: DOC-001（300,000 個のオブジェクトを書いて開き直した文書に `allocate`）
- [x] 1.2 同: SERIALIZE-001（同じ文書に `xref: 'stream'` で増分更新）
- [x] 1.3 変更前の `src/` で 1.1・1.2 が落ちることを確かめる

## 2. 実装

- [x] 2.1 `src/doc/document.ts` の `#floor()`: 最大の番号を順に比べて求める
- [x] 2.2 `src/serialize/incremental.ts` の `appendUpdateTo()`: 同じ
- [x] 2.3 `src/` に、項目の数に比例する引数の展開がほかに残っていないことを確かめる

## 3. 確かめる

- [x] 3.1 S1000D Issue 4.2 で `allocate` が番号を返す
- [x] 3.2 `corpus:parse`・`corpus:survey`・`roundtrip-corpus.mjs` の基準線が変わらない
- [x] 3.3 CI の一覧（check:engines・typecheck・test・check・`openspec validate --all`・`spec-ids check`）が終了コード 0
- [x] 3.4 CHANGELOG（0.10.1 案。`package.json` の版は上げない）
- [x] 3.5 archive の後、`openspec/specs/doc/spec.md`・`openspec/specs/serialize/spec.md` に front matter と Purpose を書く（人）
