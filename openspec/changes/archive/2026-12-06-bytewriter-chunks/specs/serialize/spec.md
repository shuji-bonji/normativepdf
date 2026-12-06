## ADDED Requirements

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
