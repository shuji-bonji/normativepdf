# record: name-tree-key-order

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。提案の段階の記録で、実装の後に書き足します。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / spec-ids 0.5.0 / normativepdf 0.11.0 → 0.12.0（案）/ Claude（claude.ai、モデル claude-fable-5-2）/ 2026-12-10 |
| きっかけ | pdf-writer-mcp の `attach_file` を名前の木の関数に乗り換える前の調査で、鍵の順が実装によって違うことが分かった（normativepdf はバイト列の順、qpdf・PDFium・pdf-writer-mcp は解いた後の順） |
| PR の切り方 | 1 本（#13、`feat/name-tree-key-order`）。提案 → 承認 → 受入テスト → 実装 → archive |
| 人が判断した箇所 | 提案の前（2026-12-10）: 既定の順は変えず、比べ方を渡す引数を足す（案 2）。0.11.0 は待たずに公開する。提案の 8 点は、proposal.md のとおり承認（commit `03e035c`）。`approved:` の日付は 2026-12-06 と書かれている（提案を書いたのは 2026-12-10） |
| 仕様の確認 | pdf-spec-mcp（`iso32000-2`）で §7.9.2.2.1 の要求の一覧を読んだ。§7.9.6・§7.7.4 Table 32 は 2026-12-09 に読んだ。名前の木の鍵がテキスト文字列であると定めた文は、読んだ範囲に無かった |
| 提案の前の測定 | (1) コーパス 2,914 件と S1000D Issue 4.2 の名前の木 184 件のうち、鍵が 2 つ以上ある 51 件は、バイト列の順・解いた後の符号位置の順・JavaScript の文字列の順のどれでも昇順。符号化の混ざった木は 0 件。(2) pdf-writer-mcp 0.32.0 で `invoice.xml`・`2026請求書.pdf` の順に添付すると、`/Names` は `2026請求書.pdf`・`invoice.xml` の順。normativepdf 0.11.0 の `readNameTree` は `keys-not-ascending` を記録し、`insertIntoNameTree` は `NameTreeError`。pikepdf 10.16.0 は 2 つとも引ける。(3) PDFium の `cpdf_nametree.cpp`（main）は、鍵と `/Limits` を `GetUnicodeText` で解いてから比べる |
| 受入テスト | 変更の前は 698 件。`tests/name-tree.test.ts` に 11 件足して 709 件（STRUCT-015 が 7 件、016 が 4 件。仕様の Scenario 7 つに、足す位置が間になる場合・外す場合・0 を返す鍵が逆のバイト順で並ぶ場合・前方一致の 4 件を加えた）。**実装の前に落ちることを 2 回確かめた。** (a) 何も実装しない状態: 10 件が落ち、1 件（0 を返す鍵が逆のバイト順）が通った。(b) `compareNameTreeKeysAsText` だけを足し、4 つの関数は引数を無視する状態: 015 の 5 件が落ち、「比べ方が 0 を返しても別の鍵」と「逆のバイト順」の 2 件は通った（提案に書いた見込みどおり）。この 2 件は、下の「tie-break を外す」で落ちることを確かめた。STRUCT-003 の既存の 5 件は、どの段階でも通った。テストの誤り 1 件: `toMatchObject` を `Map` を持つ辞書に使って落ちた。`/Limits` を直接比べる形に直した（実装は変えていない） |
| 実装を逆にした確認 | 10 か所。すべて、対応するテストが落ちた。tie-break を外す（2 件）、渡した比べ方を無視（5 件）、順を逆に（5 件）、read・lookup・insert・remove がそれぞれ引数を無視（4・1・2・1 件）、符号位置でなく符号単位で比べる（1 件）、長いほうを先にする（1 件）、鍵を解かない（9 件） |
| 仕様と実装のずれ | (1) tasks 3.1 は `tree-walk.ts` を変える計画だったが、変えていない。`name-tree.ts` で「渡された比べ方が負でも正でもないときは、バイト列の順を返す」比べ方を組むと、結果が 0 になるのはバイト列が同じときだけになり、`tree-walk.ts` の `=== 0` の判定がそのままバイト列の等しさになる。(2) 仕様に書いていない振る舞い 2 件。渡した比べ方が NaN を返したときは 0 と同じに扱う。`/Limits` の値と下の鍵が合うかどうかは、バイト列で比べる（`/Limits [(A) (A)]` の下の鍵が `<FEFF0041>` だけなら「Limits が合わない」を記録する。PDFium は `/Limits` も解いて比べる） |
| 独立した実装での確認 | pikepdf 10.16.0 / qpdf 11.9.0。(1) pdf-writer-mcp 0.32.0 が書いた PDF（`2026請求書.pdf`・`invoice.xml`）: 引数なしは `NameTreeError` のまま。`compareNameTreeKeysAsText` を渡して `zzz.xml`、続けて `aaa.xml` を足すと、木の並びは `2026請求書.pdf`・`aaa.xml`・`invoice.xml`・`zzz.xml`、pikepdf の `key in NameTree` は 4 つとも True、`qpdf --check` は 2 回とも終了コード 0。(2) Isartor test suite manual.pdf: 引数なしで `invoice.xml` を足すと並びは `invoice.xml`・`Press Quality.joboptions` で、pikepdf は 2 つとも False。`compareNameTreeKeysAsText` を渡すと並びは逆になり、2 つとも True、`qpdf --check` は終了コード 0 |
| 変わらないこと | コーパス 2,914 件の名前の木 183 件と S1000D Issue 4.2 の 1 件を、引数なしと `compareNameTreeKeysAsText` で読み、項目・節の数・記録・鍵の並びが違う木は 0 件。記録はどちらも `no-kids-no-entries` 9 件。各木の先頭 3 つの鍵を `compareNameTreeKeysAsText` で引いて、引けなかった鍵は 0 件。`corpus:survey` 2886/2907、`roundtrip:survey` 2881/2881 は基準と同じ |
| CI の一覧 | check:engines・typecheck・test（709 件）・check（biome）・build・`docs:reference`（warning 0）・`openspec validate --all`・`spec-ids check` |
| 測っていないもの | Acrobat・pdf.js の比べ方。PDFium での実際の動き（コードを読んだだけ）。Windows の PDFium（`wchar_t` が 16 ビット）が、BMP の外の文字を含む鍵をどう並べるか |
| 実装後に仕様を読み返した回数 | 1 回（差分の specs/struct/spec.md。直した所は無い） |
