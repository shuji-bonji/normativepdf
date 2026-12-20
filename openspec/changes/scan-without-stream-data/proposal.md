---
approved: 2026-12-20
pr: 19
implementation: required
targets: [doc]
---

# Proposal

`PdfDocumentEditor` が保存の前に行う 2 つの処理（`allocate` の参照の走査と、ページツリーの検査の `/Contents`）が、ストリームの中身を読まないようにします。読み口（`ByteSource`）で開いた大きな文書を増分更新するときに、ファイルの大きさに比例してメモリーを使わないようにするためです。

## Why

shuji-bonji/pdf-agent-stack#74 で、pdf-writer-mcp の増分更新（`preserveSignatures: true`）をファイルの大きさの上限から外す仕様（pdf-writer-mcp の INCREMENTAL-UPDATE-005）が決まりました。実装の前に 199 MiB の文書で 9 ツールのメモリーを測ったところ、読み口で開いているのに約 500 MiB を使いました。

原因は normativepdf 0.13.0 の次の 2 か所です。どちらも、オブジェクトを `PdfDocument.getObject` で読むため、ストリームの中身（`raw`）まで読み、キャッシュに残します。

| 場所 | 何のために読むか | 実際に要るもの |
|---|---|---|
| `PdfDocumentEditor.allocate` の `#scanReferences` | 参照されている番号をすべて集める（DOC-001） | 各オブジェクトの値の中の参照。ストリームなら辞書の部分だけ |
| `checkPageTree` の `/Contents` | 空の配列でないかを確かめる（R-7.7.3.3-26） | `/Contents` の先が配列かどうかと、その要素の数 |

ストリームの辞書は `stream` キーワードより前にあり（ISO 32000-2 §7.3.8.1）、参照はストリームの中身に入りません。どちらも、辞書の終わりまで読めば同じ結果になります。

2 か所を試しに直した版で測ると、set_metadata・add_annotation・add_bookmarks・attach_file は 199 MiB の文書で約 100 MiB になりました。stamp_page_numbers・add_watermark・ensure_tagged は内容ストリームを書き換えるので、ensure_pdfa は文書全体を組み直すので、この変更の後も大きさに比例します（writer 側で上限を残します）。

## What Changes

- doc（ADDED 003）: `allocate` の参照の走査は、圧縮されていない使用中のオブジェクトを、値の終わり（ストリームなら辞書の終わり）まで読み、ストリームの中身を読まない。読んだ値はキャッシュに残さない。オブジェクトストリームの中のオブジェクトは今と同じくオブジェクトストリームから読む。返す番号は今と同じ。
- doc（ADDED 004）: ページツリーの検査は、`/Contents` の先がストリームのとき、ストリームの中身を読まない。変更を重ねたオブジェクトは重ねた方を見る。検査の結果は今と同じ。

変えないもの: 公開 API の引数と戻り値。`PdfDocument.getObject`（ストリームの中身まで読む）。`save()`・`appendUpdate()`・`appendUpdateSection()` の出力。

## 人が判断すること

1. **ストリームの本体の誤りを `allocate` で見つけなくなる。** 今は、`/Length` が合わないなどストリームの本体が壊れた文書では `allocate` が `ParseError` を投げます。変更後は、そのオブジェクトを実際に読むまで（書き出しでそのオブジェクトを使うときなど）誤りが出ません。`allocate` は番号を返す操作なので、本体の検査はそこに置かないという案です。
2. **版。** 公開 API は変わらないので patch（0.13.1）の案です。
3. **writer の順番。** この変更の公開の後に、writer の INCREMENTAL-UPDATE-005 を 4 ツール（set_metadata・add_annotation・add_bookmarks・attach_file）に絞る仕様 PR を作ります。

## Impact

- `src/file/file-parser.ts`: 使用中のオブジェクトを値の終わりまでだけ読む内部の関数（キャッシュに入れない。暗号化文書の扱いは `getObject` と同じ）。
- `src/doc/document.ts`: `#scanReferences` がそれを使う。
- `src/doc/page-tree.ts`: `/Contents` の種類と要素の数を、重ねた層を見たうえで、ストリームの中身を読まずに確かめる。
- テスト: 8 MiB のストリームを持つ文書を読み口で開き、読んだ量と結果を、`Uint8Array` で開いた場合と比べる。
