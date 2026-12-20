## ADDED Requirements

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
