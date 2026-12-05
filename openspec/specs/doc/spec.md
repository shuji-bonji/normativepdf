---
spec_id: NORMATIVEPDF
approved: 2026-12-06
pr: 9
introduced_by: allocate-large-xref
---
# doc

## Purpose

`src/doc/` の層（`PdfDocumentEditor`・`readPageTree`・`checkPageTree`）が、`PdfDocument` で読んだ文書の上に変更したオブジェクトだけを重ね、新しい番号を割り当て、ファイル全体の書き直しか増分更新として書き戻す方法を定めます。
元のバイト列には手を付けず、変更は重ねた層だけが持ちます（ADR-0005）。割り当てる番号の下限は trailer の `/Size`（ISO 32000-2 §7.5.5 Table 15）です。

この初版は、change `allocate-large-xref`（#8）の要求 1 件（DOC-001）だけで起こしたものです。
起こした範囲は `tests/large-xref.test.ts` の `allocate` の 1 件です。ページツリーの読み取り（§7.7.3）と、ほかの `PdfDocumentEditor` の振る舞いは、まだ起こしていません。
§7.5.5 Table 15 は pdf-spec-mcp（`iso32000-2`）で原文を確かめました。

## できないこと

- ページの追加・描画・レイアウト（DESIGN §5・ADR-0007 §1。作る層はライブラリの上に置く）

## Requirements

### Requirement: SPEC-NORMATIVEPDF-DOC-001 allocate は、相互参照表の項目の数にかかわらず番号を返す

`PdfDocumentEditor.allocate()` は、相互参照表の項目の数にかかわらず、例外を投げずに新しい番号を返す（SHALL）。返す番号は、trailer の `/Size`（ISO 32000-2 Table 15: ファイル全体で使われている最大の番号より 1 大きい）と、読めた相互参照表の番号のすべてと、参照されている番号のすべてより大きい（SHALL）。最大の番号を求めるのに、項目の数に比例する数の引数を 1 つの関数呼び出しに渡さない（SHALL）。

#### Scenario: 項目が 30 万ある文書でも番号を返す

- **WHEN** 300,000 個のオブジェクトを書いて保存し、開き直した文書に `allocate` を呼ぶ
- **THEN** 例外を投げず、相互参照表のどの番号よりも大きい番号を返す
