# record: allocate-large-xref

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / spec-ids 0.5.0 / normativepdf 0.10.0 → 0.10.1（案）/ Claude（claude.ai、モデル claude-opus-5-5）/ 2026-12-06 |
| きっかけ | #8。pdf-writer-mcp 0.30.1 の `add_annotation` を S1000D Issue 4.2（46,842,545 バイト・相互参照表 290,178 項目）にかけると `allocate` が `RangeError: Maximum call stack size exceeded` で落ちた |
| 原因 | 最大の番号を `Math.max(...xref.keys())` で求めていた。引数は呼び出しのスタックに積まれる。`src/doc/document.ts` の `#floor()` と、`src/serialize/incremental.ts` の `appendUpdateTo()`（相互参照ストリームの番号）の 2 箇所 |
| PR の切り方 | 1 本（`fix/allocate-large-xref`）。capability `doc`・`serialize` の初版は、この変更の 2 要求だけで起こす |
| 人が判断した箇所 | (1) 新しい capability を 2 つ起こすこと。(2) 版（案 0.10.1）。(3) `approved`・`pr` の記入 |
| 仕様の確認 | 返す番号の下限は trailer の `/Size`（ISO 32000-2 Table 15）。この変更は求め方だけを変え、返す番号は変えない |
| 仕様と実装のずれ | 0 件 |
| エージェントが仕様に無い振る舞いを実装した件数 | 0 件 |
| テスト | `npm test` 618 → 620 件。受入テスト 2 件は変更前の `src/` で 2 件とも `RangeError: Maximum call stack size exceeded` で落ちた。検体は `PdfDocumentEditor.create()` に 300,000 個のオブジェクトを書いて保存したもの（13.9 MB・作るのに約 1.4 秒） |
| 他の展開 | `src/` の引数の展開は、ほかに `md5(...parts)`（`src/encrypt/standard-handler.ts`、要素数が固定の配列）だけ |
| 実文書 | Issue 4.2 を `PdfDocumentEditor.open` して `allocate` すると 290178 を返した（開くのを含めて 2,794 ms、Linux x64、Node 22.23.5） |
| 既存の門番 | 変更前と同じ: `corpus:parse` 7/7、`corpus:survey` 2886/2907（記録された基準線どおり）、`roundtrip-corpus.mjs` 7/7 |
| 公開 API | 変わらない |
| CI の一覧 | check:engines・typecheck・test・check・`openspec validate --all`・`spec-ids check` が終了コード 0。`spec-ids pr-scope` は archive の後に回す |
| 実装後に仕様を読み返した回数 | 0 回 |
