## ADDED Requirements

### Requirement: SPEC-NORMATIVEPDF-SERIALIZE-004 appendUpdateSection は追記する部分だけを返し、元のバイト列につなげると appendUpdateTo と同じになる

`appendUpdateSection(doc, objects, deleted?, options?)` は、元のバイト列をつながず、後ろに足す部分を `appended` として返し、元のファイルの長さを `originalLength`、追記した相互参照の節の位置を `xrefOffset` として返す（SHALL）。元のバイト列に `appended` をつなげたものは、同じ引数の `appendUpdateTo` が返す `bytes` とバイトごとに同じで、`xrefOffset` も同じである（SHALL）。暗号化文書・空の更新・番号 0 のオブジェクト・同じ番号の重複は、`appendUpdateTo` と同じ例外にする（SHALL）。

#### Scenario: 元のバイト列につなげると appendUpdateTo と同じ

- **WHEN** 相互参照表のファイル・相互参照ストリームのファイル・`%%EOF` の後に改行の無いファイル・ヘッダーの前にバイトがあるファイル（`origin` > 0）のそれぞれに、オブジェクトを 1 つ書き換え 1 つ削除する更新を、`xref` を指定しない場合と `'stream'` の場合で書く
- **THEN** 元のバイト列に `appended` をつなげたものと `xrefOffset` は、`appendUpdateTo` の `bytes` と `xrefOffset` に一致し、`originalLength` は元のファイルの長さである

#### Scenario: 拒否は appendUpdateTo と同じ

- **WHEN** trailer に `/Encrypt` のある文書と、書くオブジェクトも消すオブジェクトも無い更新を `appendUpdateSection` に渡す
- **THEN** `appendUpdateTo` と同じ型と文の例外になる

### Requirement: SPEC-NORMATIVEPDF-SERIALIZE-005 appendUpdateSection はファイル全体を読まない

`appendUpdateSection` は `doc.bytes` を参照しない（SHALL）。読み口（`ByteSource`）で開いた文書では、最後の `startxref` の値と最後の 1 バイトを、ファイルの末尾の範囲だけから読む（SHALL）。

#### Scenario: 大きなファイルでも読むのは末尾だけ

- **WHEN** 8 MiB の詰め物のストリームを持つファイルを、`blockSize` が 65,536 の読み口で開き、オブジェクトを 1 つ書き換える更新を `appendUpdateSection` で書く
- **THEN** 読み口が開いてから書き終えるまでに読んだ量は 1 MiB 未満で、元のバイト列に `appended` をつなげたファイルを開き直すと、書き換えたオブジェクトと元のオブジェクトの両方を解決できる
