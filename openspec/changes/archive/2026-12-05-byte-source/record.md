# record: byte-source

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / spec-ids 0.5.0 / normativepdf 0.9.1 → 0.10.0（2026-12-05 に人が決定）/ Claude（claude.ai、モデル claude-opus-5-5）/ 2026-12-05 |
| きっかけ | pdf-reader-mcp#59 の段階 4。reader が normativepdf と @normativepdf/recover を通るツールで、ファイル全体をメモリーに読んでいた |
| 前提の確認 | #59 の手順 0: normativepdf 0.9.1 を変えず、引いた 64 KiB の塊を記録する代役（`Proxy`）をコーパス 2,917 件と qpdf で作った 8 種類で回し、全体を渡したときと答えの差 0 件 |
| PR の切り方 | 3 本。初版起こし `spec-init/file`（#5）・`spec-init/syntax`（#6）→ 実装 PR `feat/byte-source`（#7、1 PR 運用） |
| 人が判断した箇所 | (1) 読み口を同期にする。(2) `PdfDocument.bytes` の互換を保つ。(3) 塊の保存は読み口の側（reader）。(4) 版 0.10.0。(5) `blockSize` を読み口の型に含める。(6) 初版起こしの範囲（ファイルを読む経路に絞る）。(7) `approved`・`pr` の記入 |
| 仕様の確認 | pdf-spec-mcp で R-7.5.5-1（「PDF processors should read a PDF file from its end.」）・R-7.5.5-3・R-7.5.2-1 を引いた。この変更は読むバイトの範囲を変えるだけで、解釈は変えない |
| 仕様と実装のずれ | 0 件 |
| エージェントが仕様に無い振る舞いを実装した件数 | 0 件。`PdfDocument.input`（受け取ったものを持つ）は design.md に書いたもの |
| テスト | `npm test` 607 → 618 件。受入テスト 11 件は変更前の `src/` で全件落ちた（理由は読み口からバイトを読めないこと: `no %PDF- header found`・`indirect object shall begin with a positive integer`）。計器の確認として、(a) 探索の塊の重なり（`seq.length − 1`）を外すと FILE-010・011 の 5 件が落ち、(b) `slice` が複製を返さないようにすると SYNTAX-004 の 1 件が落ちた |
| テストの検体 | ハイブリッド形式の組み立て（`buildHybrid`・`Builder`・`entry`）を `tests/xref-stream.test.ts` から `tests/helpers/xref-fixtures.ts` に移した（中身は変えていない。xref-stream の 10 件は移した後も通る） |
| コーパス | `scripts/source-corpus.mjs` を足した。veraPDF-corpus（ロックの commit `49de56cd`、2,907 件）で、`blockSize` 7 と 65,536 のどちらも差 0 件。pdf20examples と `_wout`（10 件）は 1・7・65,536 で差 0 件。読み口に渡すバイト列の末尾 4 KiB を 0 で埋めると 2,906/2,907 で差が出た |
| 既存の門番 | 変更前（main `b170f38`）と変更後で同じ: `corpus:parse` 7/7、`corpus:survey` 2886/2907（記録された基準線どおり）、`roundtrip-corpus.mjs` 7/7 |
| 速さ | `Uint8Array` の経路に関数呼び出しが 1 段増え、最初の形ではコーパス全体の `corpus:survey` が約 7% 遅くなった（1.87 秒 → 2.01 秒）。`peek` で窓の中なら関数を呼ばずに返す形にして、変更前 1.95〜1.97 秒・変更後 1.61〜1.98 秒（各 3 回）と、ばらつきの範囲に収まった |
| 公開 API | `dist/index.d.ts` に `ByteInput`・`ByteSource`・`DEFAULT_BLOCK_SIZE`・`isByteSource` が増えた。`PdfDocument` に `input` が増え、`bytes` が getter になった。引数の型が `Uint8Array` から `ByteInput` に広がった |
| CI の一覧 | check:engines・typecheck・test・check が終了コード 0。`openspec validate --all`・`spec-ids check` は archive の後に回す |
| 実装後に仕様を読み返した回数 | 1 回（SYNTAX-004 の「読む位置を含む塊だけ」をテストの閾値に写すとき） |
