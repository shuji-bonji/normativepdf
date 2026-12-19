---
approved: 2026-12-20
pr: 17
implementation: required
targets: [serialize, file, doc]
---

# Proposal

増分更新（ISO 32000-2 §7.5.6）を、元のファイル全体をメモリーに載せずに書けるようにします。元のバイト列をつながず、後ろに足す部分（オブジェクト・相互参照の節・trailer・`startxref`・`%%EOF`）だけを返す関数と、`PdfDocumentEditor` のメソッドを足します。

## Why

shuji-bonji/pdf-agent-stack#74 の 2026-12-14 の決定（[コメント](https://github.com/shuji-bonji/pdf-agent-stack/issues/74#issuecomment-7682198701)）で、「範囲ごとの読みへの切り替えを先に進める（verify の署名の検証、writer の増分更新）。2 段の上限はその後」となりました。この変更は writer の増分更新の前提です。

今の `appendUpdate`・`appendUpdateTo`・`PdfDocumentEditor.appendUpdate` は、元のバイト列と追記分をつないだ全体（`AppendUpdateResult.bytes`）を返します。そのため `appendUpdateTo` は `doc.bytes` を参照し、読み口（`ByteSource`）で開いた文書でもファイル全体を読みます（SPEC-NORMATIVEPDF-FILE-011 が、そう定めています）。pdf-writer-mcp は、署名を残す編集（`preserveSignatures: true`）で、この全体を `writeFile` しています。

§7.5.6 の増分更新は、元のバイト列を変えずに後ろへ足すものなので、書く側が要るのは次の 3 つだけです。

- 元のファイルの長さ（足すオブジェクトの位置を、ヘッダーからの位置で書くため。§7.5.2）
- 元のファイルの最後の `startxref` の値（新しい trailer の `/Prev`）
- 元のファイルの最後の 1 バイト（`%%EOF` の行の後に改行があるか。無ければ改行を 1 つ足す。§7.5.5）

どれも、ファイルの末尾を読めば分かります。

## What Changes

- serialize（ADDED 004）: `appendUpdateSection(doc, objects, deleted?, options?)` を足す。戻り値は `{ appended, originalLength, xrefOffset }`。元のバイト列に `appended` をつなげたものは、同じ引数で `appendUpdateTo` が返す `bytes` とバイトごとに同じ。暗号化文書の拒否・空の更新の拒否・番号の検査も `appendUpdateTo` と同じ。
- serialize（ADDED 005）: `appendUpdateSection` は `doc.bytes` を参照せず、読み口で開いた文書ではファイルの末尾だけを読む。
- doc（ADDED 002）: `PdfDocumentEditor.open` が読み口も受け取る。`PdfDocumentEditor.appendUpdateSection()` を足す（`appendUpdate()` と同じ検査をし、`appendUpdateSection` の結果を返す）。
- file（MODIFIED 011）: 「追記の保存は元のファイル全体を要る」の文を、「`appendUpdate`・`appendUpdateTo` は全体を要るが、`appendUpdateSection` は要らない」に直す。`bytes` の振る舞い自体は変えない。

変えないもの: `appendUpdate`・`appendUpdateTo`・`PdfDocumentEditor.appendUpdate` の引数と戻り値。`save()`（全体の書き直し）。

## 人が判断すること

1. **名前。** `appendUpdateSection`（§7.5.6 の "update section" から）の案です。`appendUpdateTo` に `{ output: 'section' }` のような引数を足す形にすると、戻り値の型が引数で変わるので避けました。
2. **書き出しは利用者の仕事にする。** このライブラリは Node 専用の API を使わない方針（`incremental.ts` の注記）なので、ファイルへの `copyFile`・`appendFile` は writer が行います。
3. **版。** 公開 API が増えるので minor（0.13.0）の案です。
4. **writer の順番。** この変更の公開の後に、writer の仕様 PR（増分更新を `copyFile` + `appendFile` に、`/ByteRange` の数え方）を作ります。

## Impact

- `src/serialize/incremental.ts`: `appendUpdate` の本体を、元のバイト列を書かない形と書く形に分ける。オフセットは `originalLength + 追記分の中の位置 - origin`。
- `src/doc/document.ts`: `open(ByteInput)`、`appendUpdateSection()`。
- `src/index.ts`: 公開。
- テスト: `appendUpdateTo` との一致（相互参照表・相互参照ストリーム・末尾に改行の無いファイル・`origin` > 0・削除）、読み口の読んだ量。
