# record: name-tree-key-order

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。提案の段階の記録で、実装の後に書き足します。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / spec-ids 0.5.0 / normativepdf 0.11.0 → 0.12.0（案）/ Claude（claude.ai、モデル claude-fable-5-2）/ 2026-12-10 |
| きっかけ | pdf-writer-mcp の `attach_file` を名前の木の関数に乗り換える前の調査で、鍵の順が実装によって違うことが分かった（normativepdf はバイト列の順、qpdf・PDFium・pdf-writer-mcp は解いた後の順） |
| PR の切り方 | 未定（案は 1 本。`feat/name-tree-key-order`） |
| 人が判断した箇所 | 提案の前（2026-12-10）: 既定の順は変えず、比べ方を渡す引数を足す（案 2）。0.11.0 は待たずに公開する。提案の 8 点は未 |
| 仕様の確認 | pdf-spec-mcp（`iso32000-2`）で §7.9.2.2.1 の要求の一覧を読んだ。§7.9.6・§7.7.4 Table 32 は 2026-12-09 に読んだ。名前の木の鍵がテキスト文字列であると定めた文は、読んだ範囲に無かった |
| 提案の前の測定 | (1) コーパス 2,914 件と S1000D Issue 4.2 の名前の木 184 件のうち、鍵が 2 つ以上ある 51 件は、バイト列の順・解いた後の符号位置の順・JavaScript の文字列の順のどれでも昇順。符号化の混ざった木は 0 件。(2) pdf-writer-mcp 0.32.0 で `invoice.xml`・`2026請求書.pdf` の順に添付すると、`/Names` は `2026請求書.pdf`・`invoice.xml` の順。normativepdf 0.11.0 の `readNameTree` は `keys-not-ascending` を記録し、`insertIntoNameTree` は `NameTreeError`。pikepdf 10.16.0 は 2 つとも引ける。(3) PDFium の `cpdf_nametree.cpp`（main）は、鍵と `/Limits` を `GetUnicodeText` で解いてから比べる |
| 測っていないもの | Acrobat・pdf.js の比べ方。PDFium での実際の動き（コードを読んだだけ） |
| 仕様と実装のずれ | 未 |
| 受入テスト | 未 |
| 実装後に仕様を読み返した回数 | 未 |
