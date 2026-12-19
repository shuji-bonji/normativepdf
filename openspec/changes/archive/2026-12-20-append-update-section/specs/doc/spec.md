## ADDED Requirements

### Requirement: SPEC-NORMATIVEPDF-DOC-002 PdfDocumentEditor は読み口で開け、追記する部分だけを書ける

`PdfDocumentEditor.open` は、`Uint8Array` と読み口（`ByteSource`）のどちらも受け取る（SHALL）。`PdfDocumentEditor.appendUpdateSection()` は、`appendUpdate()` と同じ検査（`create()` で作った文書の拒否・何も変えていない更新の拒否・trailer だけの更新の拒否）をしたうえで、`appendUpdateSection` の結果を返す（SHALL）。

#### Scenario: 読み口で開いて追記する部分を書く

- **WHEN** 読み口で開いた `PdfDocumentEditor` でオブジェクトを 1 つ書き換え、`appendUpdateSection()` を呼ぶ
- **THEN** 元のバイト列に `appended` をつなげたものは、同じファイルを `Uint8Array` で開いて同じ変更をした `appendUpdate()` の `bytes` と同じである

#### Scenario: create で作った文書は断る

- **WHEN** `PdfDocumentEditor.create()` で作った文書で `appendUpdateSection()` を呼ぶ
- **THEN** `appendUpdate()` と同じ文の `RangeError` になる
