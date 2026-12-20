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

### Requirement: SPEC-NORMATIVEPDF-DOC-002 PdfDocumentEditor は読み口で開け、追記する部分だけを書ける

`PdfDocumentEditor.open` は、`Uint8Array` と読み口（`ByteSource`）のどちらも受け取る（SHALL）。`PdfDocumentEditor.appendUpdateSection()` は、`appendUpdate()` と同じ検査（`create()` で作った文書の拒否・何も変えていない更新の拒否・trailer だけの更新の拒否）をしたうえで、`appendUpdateSection` の結果を返す（SHALL）。

#### Scenario: 読み口で開いて追記する部分を書く

- **WHEN** 読み口で開いた `PdfDocumentEditor` でオブジェクトを 1 つ書き換え、`appendUpdateSection()` を呼ぶ
- **THEN** 元のバイト列に `appended` をつなげたものは、同じファイルを `Uint8Array` で開いて同じ変更をした `appendUpdate()` の `bytes` と同じである

#### Scenario: create で作った文書は断る

- **WHEN** `PdfDocumentEditor.create()` で作った文書で `appendUpdateSection()` を呼ぶ
- **THEN** `appendUpdate()` と同じ文の `RangeError` になる

### Requirement: SPEC-NORMATIVEPDF-DOC-003 allocate の参照の走査はストリームの中身を読まない

`PdfDocumentEditor.allocate()` が参照されている番号を集めるとき、相互参照表で圧縮されていない使用中のオブジェクトは、値の終わりまで（ストリームなら `stream` キーワードの前の辞書の終わりまで、ISO 32000-2 §7.3.8.1）だけを読み、ストリームの中身を読まない（SHALL）。このとき読んだ値を、`getObject` が返すキャッシュに残さない（SHALL）。返す番号は、ストリームの中身まで読んだ場合と同じである（SHALL）。

#### Scenario: 大きなストリームを持つ文書でも中身を読まずに番号を返す

- **WHEN** 8 MiB のストリームを持つファイルを、`blockSize` が 65,536 の読み口で開き、`allocate` を呼ぶ
- **THEN** 読み口が開いてから `allocate` が返るまでに読んだ量は 1 MiB 未満で、返す番号は同じファイルを `Uint8Array` で開いた場合と同じである

### Requirement: SPEC-NORMATIVEPDF-DOC-004 ページツリーの検査は /Contents のストリームの中身を読まない

保存の前のページツリーの検査が、`/Contents` が空の配列でないこと（R-7.7.3.3-26）を確かめるとき、`/Contents` の先がストリームならストリームの中身を読まない（SHALL）。変更を重ねたオブジェクトは重ねた方を見る（SHALL）。検査の結果（違反の一覧）は、ストリームの中身まで読んだ場合と同じである（SHALL）。

#### Scenario: 大きな内容ストリームのページを持つ文書を中身を読まずに保存する

- **WHEN** 8 MiB の内容ストリームを持つページのファイルを、`blockSize` が 65,536 の読み口で開き、カタログ以外のオブジェクトを 1 つ書き換えて `appendUpdateSection()` を呼ぶ
- **THEN** 読み口が開いてから書き終えるまでに読んだ量は 1 MiB 未満で、`appended` は同じファイルを `Uint8Array` で開いて同じ変更をした場合と同じである

#### Scenario: 空の /Contents の配列は今までどおり違反になる

- **WHEN** `/Contents` が空の配列を指す間接参照であるページを持つ文書を保存する
- **THEN** `PageTreeError` になり、違反に R-7.7.3.3-26 が入る
