# record: append-update-section

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / normativepdf 0.12.0 → 0.13.0（案）/ Claude（claude.ai、モデル claude-opus-5-5）/ 2026-12-20 |
| きっかけ | shuji-bonji/pdf-agent-stack#74 の 2026-12-14 の決定（範囲ごとの読みへの切り替えを先に進める）。pdf-writer-mcp の増分更新が、元のファイル全体と、元のファイル＋追記分の全体を同時に持つ |
| PR の切り方 | 仕様 PR #17（`spec/append-update-section`）→ 承認・マージ（2026-12-20）→ 実装 PR（`feat/append-update-section`） |
| 人が判断した箇所 | 2026-12-20 00:00 JST: 4 点とも妥当（案 A・追記分だけを返す口と FILE-011 の修正・writer の /ByteRange の数え方・進める順）。FILE-011 には「追記分だけで書く経路は追記バイト列を返し、元のファイルの内容は変えない」を明記する（#17 の 2 つ目の commit） |
| 受入テスト | 変更の前は 709 件。`tests/append-update-section.test.ts` に 13 件（SERIALIZE-004 が 9 件: 4 つの検体 × xref の 2 形式 ＋ 拒否、005 が 1 件、DOC-002 が 2 件、FILE-011 が 1 件）。実装を外した状態（`src/` を main に戻す）で 13 件すべてが落ちることを確かめた |
| 実装の形 | `appendUpdate` の本体を `writeUpdateSection`（元のバイト列を書かず、オフセットを「元の長さ＋追記分の中の位置−origin」で数える）に移し、`appendUpdate` はその結果を元のバイト列の後ろにつなぐだけにした。2 つの経路が同じ追記分を書くので、ずれようがない。`findLastStartxref` は `lastIndexOfSequence` で末尾から探す形にした |
| 独立した実装での確認 | pikepdf 10.18.5: 相互参照表と相互参照ストリームのファイルに `appendUpdateSection` で 1 つ書き換えた結果を開き、書き換えた値を引けた。`check_pdf_syntax` の指摘は「ページが無い」だけ（検体にページを入れていないため）。qpdf の CLI はこの環境に無い |
| CI の一覧 | typecheck・test（722 件）・check（biome）・build・`docs:reference`・`openspec validate --all --strict`・`spec-ids check` |
| 測っていないもの | コーパスでの `corpus:survey`・`roundtrip:survey`（コーパスがこの環境に無い）。実署名の検体での署名の検証（pdf-writer-mcp の実装 PR で行う） |
