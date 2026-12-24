---
spec_id: NORMATIVEPDF
approved: 2026-12-06
pr: 9
introduced_by: allocate-large-xref
---
# serialize

## Purpose

`src/serialize/` の層（`ByteWriter`・`writeObject`・`writeFile`・`appendUpdate`・`appendUpdateTo`・`appendUpdateSection`・`buildObjectStream`・`buildXrefStream`・`encryptPdf`）が、COS のオブジェクトをバイト列に書き、ファイル全体か増分更新として書き出す方法を定めます。
ISO 32000-2 §7.5（ファイルの構造）を書き出す側から写した層です。増分更新は、元のバイト列をそのまま残し、変更・置換・削除したオブジェクトの項目だけを持つ相互参照の節と trailer を後ろに足します（§7.5.6）。

この初版は、change `allocate-large-xref`（#8）の要求 1 件（SERIALIZE-001）だけで起こしたものです。
起こした範囲は `tests/large-xref.test.ts` の `appendUpdateTo`（`xref: 'stream'`）の 1 件です。`tests/truncated-history.test.ts` の書き出しの拒否・番号の割り当ての節と、ほかの書き出しの振る舞いは、まだ起こしていません。
§7.5.6 は pdf-spec-mcp（`iso32000-2`）で原文を確かめました。

## できないこと

- 書き出したファイルが規格に適合しているかを判定すること（採点は pdf-verify-mcp の仕事）

## Requirements

### Requirement: SPEC-NORMATIVEPDF-SERIALIZE-001 増分更新の相互参照ストリームの番号は、項目の数にかかわらず求める

`appendUpdateTo()` に `xref: 'stream'` を渡したときは、相互参照表の項目の数にかかわらず、例外を投げずに増分更新を書く（SHALL）。相互参照ストリーム自身の番号は、読めた相互参照表の番号・書くオブジェクトの番号・消すオブジェクトの番号のすべてより大きい（SHALL）。最大の番号を求めるのに、項目の数に比例する数の引数を 1 つの関数呼び出しに渡さない（SHALL）。

#### Scenario: 項目が 30 万ある文書にも、相互参照ストリームの形で増分更新を書ける

- **WHEN** 300,000 個のオブジェクトを書いて保存した文書に、`xref: 'stream'` で 1 つのオブジェクトを書き換える増分更新を書く
- **THEN** 例外を投げず、書いた増分更新を開き直すと、相互参照ストリームの番号は元の相互参照表のどの番号よりも大きい

### Requirement: SPEC-NORMATIVEPDF-SERIALIZE-002 ByteWriter は、書き込みの回数に比例する数の断片を持たない

`ByteWriter` は、4 KiB 未満の書き込みを 64 KiB の塊に詰めて持つ（SHALL）。持つ断片の数は、4 KiB 以上の断片の数と、書いたバイト数を 64 KiB で割って切り上げた数の和を超えない（SHALL）。`toUint8Array()` が返すバイト列と `length` が返す値は、書いた順に書いたバイトをつなげたものと同じである（SHALL）。

#### Scenario: 1 バイトの書き込みを 100 万回しても、断片は 16 個以下

- **WHEN** 1 バイトの `Uint8Array` を `bytes()` に 1,000,000 回渡す
- **THEN** `ByteWriter` が持つ断片は 16 個以下で、`length` は 1,000,000、`toUint8Array()` は渡したバイトを順につなげたものを返す

### Requirement: SPEC-NORMATIVEPDF-SERIALIZE-003 save は、出力の大きさに比例する程度のヒープで書く

`PdfDocumentEditor.save()` は、1 バイトずつ書く値（名前・リテラル文字列）が多い文書でも、書き込みごとに配列を作らずに書く（SHALL）。書くバイト列は変えない（SHALL）。

#### Scenario: 4 MiB のリテラル文字列を持つ文書を、ヒープの上限 128 MiB で保存できる

- **WHEN** `PdfDocumentEditor.create()` に 64 KiB のリテラル文字列を 64 個割り当て、`--max-old-space-size=128` の子プロセスで `save()` を呼ぶ
- **THEN** 子プロセスは終了コード 0 で終わり、保存したバイト列を開き直すと 64 個の文字列がそのまま読める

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

### Requirement: SPEC-NORMATIVEPDF-SERIALIZE-006 暗号化器を渡した増分更新は、足すオブジェクトを暗号化して書き、元のバイト列と Encrypt を変えない

`appendUpdate`・`appendUpdateTo`・`appendUpdateSection` は `encryptor` を受け取り、渡されたときは、書くオブジェクトをそれに通してから書く（SHALL。ISO 32000-2 §7.6.2）。元のバイト列は出力の先頭にそのまま残し、増分の trailer の `Encrypt` は直前の trailer と同じ値にする（SHALL。§7.5.6）。`Encrypt` のある文書に `encryptor` を渡さないときは、今までと同じ `EncryptionError` にする（SHALL）。`Encrypt` の無い文書に `encryptor` を渡したとき、暗号化辞書のオブジェクトを書く・消す更新のときは、例外を投げる（SHALL）。

#### Scenario: 足した文字列は追記した部分に平文で現れず、開き直すと読める

- **WHEN** `AESV3` で暗号化した文書に、文字列 `normativepdf-after` を持つオブジェクトを 1 つ書き換える更新を、`encryptor` を渡して `appendUpdateSection` で書く
- **THEN** `appended` に `normativepdf-after` のバイト列は無く、元のバイト列に `appended` をつなげたファイルを開き直すと、その文字列を読め、trailer の `Encrypt` は元と同じ参照である

#### Scenario: encryptor を渡さない暗号化文書の拒否は変わらない

- **WHEN** `AESV3` で暗号化した文書に、`encryptor` を渡さずに `appendUpdateTo` で更新を書く
- **THEN** `EncryptionError` になり、文に `appending to an encrypted document is not supported` がある

#### Scenario: 暗号化されていない文書に encryptor を渡すと例外

- **WHEN** trailer に `Encrypt` の無い文書に、別の文書から作った `encryptor` を渡して `appendUpdateTo` を呼ぶ
- **THEN** 例外になり、何も書かない

#### Scenario: 暗号化辞書を書き換える更新を断る

- **WHEN** trailer の `Encrypt` が指すオブジェクトの番号を、書くオブジェクトに入れて `encryptor` を渡す
- **THEN** 例外になり、何も書かない

### Requirement: SPEC-NORMATIVEPDF-SERIALIZE-007 暗号化した増分更新の相互参照ストリームは暗号化しない

`encryptor` を渡して `xref: 'stream'` で書くとき、増分の相互参照ストリームのデータと、その辞書の中の文字列（`ID`）を暗号化しない（SHALL。ISO 32000-2 §7.5.8.2・Table 20 の `StmF`）。相互参照ストリームに `Crypt` フィルターを付けない（SHALL）。

#### Scenario: 相互参照ストリームの ID は元のバイト列のまま

- **WHEN** 相互参照ストリームを持つ `AESV3` の文書に、`encryptor` を渡し `xref: 'stream'` で更新を書いて開き直す
- **THEN** 最も新しい節の種類は `stream` で、trailer の `ID` の 2 つのバイト列は元のファイルと同じであり、書き換えたオブジェクトを平文で読める
