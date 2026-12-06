# record: bytewriter-chunks

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / spec-ids 0.5.0 / normativepdf 0.10.1 → 0.10.2（案）/ Claude（claude.ai、モデル claude-opus-5-5）/ 2026-12-06 |
| きっかけ | #10（pdf-writer-mcp#39 の内訳）。Issue 7 の `delete_pages "1"` で、`save()` の途中のヒープが 1,871 MB まで増えた |
| 原因 | `ByteWriter` が `bytes()` の断片を 1 つずつ `Uint8Array` のまま持っていた。`writeName`・`writeLiteralString` は、そのまま書くバイトごとに `new Uint8Array([byte])` を作っていた |
| PR の切り方 | 1 本（`fix/bytewriter-chunks`、PR #11）。提案 → 承認 → 実装 → archive |
| 人が判断した箇所 | (1) 受入テストを断片の数（002）とヒープの上限（003）の両方にすること。(2) `bytes()` に渡した配列を後から書き換えたときの扱い（「書き換えてはならない」と文書に書き、どちらの振る舞いも保証しない）。(3) 版（案 0.10.2）。(4) `approved`・`pr` の記入 |
| 仕様の確認 | 書くバイト列を変えないので、ISO 32000-2 の要求には触れない。名前（§7.3.5）とリテラル文字列（§7.3.4.2）のエスケープの選び方は今のまま |
| 仕様と実装のずれ | 0 件 |
| エージェントが仕様に無い振る舞いを実装した件数 | 0 件。`ascii()` も 4 KiB 未満は塊に直接書くようにした（002 の範囲。`ascii()` は `bytes()` を通っていたので、同じ要求に入る） |
| 受入テスト | `tests/byte-writer-chunks.test.ts`。変更前の `src/` で 002 は断片 1,000,000 個、003 は子プロセスが `heap out of memory`（終了コード 134）で落ちた。003 の子プロセスは vite-node で `src/` を直接走らせる（Node 20 の CI でも動く。素の保存で vite-node 自身のヒープは約 31 MB）。ID の無いテストを 1 件足した（塊の境目・4 KiB ちょうど・大きな `ascii()` を混ぜて、つなげたバイト列と一致するか） |
| テスト | `npm test` 620 → 623 件 |
| 出力のバイト列 | corpus/ の下の 2,917 件（pdf20examples 7・veraPDF-corpus 2,907・作業用の `_wout` 3）を、0.10.1 とこの変更で、書き直し 3 形（表・相互参照ストリーム・オブジェクトストリーム）と増分更新 2 形（表・ストリーム）で書き、14,450 個の出力の SHA-256 がすべて一致。失敗する 59 個は両方で同じ失敗。計器が差を拾えることは、名前の `#xx` を小文字にした dist で 185 個の差が出ることで確かめた |
| 実文書 | pdf-writer-mcp 0.31.0 の `delete_pages "1"` を Issue 7 にかけた（normativepdf の dist を差し替え、Linux x64、Node 22.23.5、各 1 回）。`--trace-gc` が GC の直前に出したヒープの最大は 1,995 MB → 250 MB、時間は 6.4 秒 → 2.7 秒。ヒープの上限 256 MiB で、0.10.1 は落ち、この変更は通る。出力の SHA-256 は 3 回とも同一 |
| 測っていないもの | `corpus:survey`・`roundtrip-corpus.mjs` はこの変更の後に回していない（読み取りの側は変えていない。書く側は上の A/B で同一）。`encryptPdf` の出力は `npm test` の範囲だけ |
| 公開 API | 変わらない。`retainedChunkCount` は `src/serialize/object-writer.ts` からだけ出し、`src/index.ts` からは出さない |
| CI の一覧 | check:engines・typecheck・test・check・`openspec validate --all`・`spec-ids check` が終了コード 0。`spec-ids pr-scope` は archive の後に回す |
| 実装後に仕様を読み返した回数 | 1 回 |
