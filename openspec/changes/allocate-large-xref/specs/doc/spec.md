## ADDED Requirements

### Requirement: SPEC-NORMATIVEPDF-DOC-001 allocate は、相互参照表の項目の数にかかわらず番号を返す

`PdfDocumentEditor.allocate()` は、相互参照表の項目の数にかかわらず、例外を投げずに新しい番号を返す（SHALL）。返す番号は、trailer の `/Size`（ISO 32000-2 Table 15: ファイル全体で使われている最大の番号より 1 大きい）と、読めた相互参照表の番号のすべてと、参照されている番号のすべてより大きい（SHALL）。最大の番号を求めるのに、項目の数に比例する数の引数を 1 つの関数呼び出しに渡さない（SHALL）。

#### Scenario: 項目が 30 万ある文書でも番号を返す

- **WHEN** 300,000 個のオブジェクトを書いて保存し、開き直した文書に `allocate` を呼ぶ
- **THEN** 例外を投げず、相互参照表のどの番号よりも大きい番号を返す
