## ADDED Requirements

### Requirement: SPEC-NORMATIVEPDF-DOC-007 PdfDocumentEditor は、乱数を渡されたときだけ暗号化文書に増分更新を書く

`PdfDocumentEditor.appendUpdate` と `appendUpdateSection` は `random` を受け取り、暗号化文書では `updateEncryptor(random)` の暗号化器で、変更したオブジェクトを暗号化して書く（SHALL）。暗号化文書に `random` を渡さないときは、今までと同じ `EncryptionError` にする（SHALL）。暗号化されていない文書では `random` を使わず、書くバイト列は `random` の有無で変わらない（SHALL）。`save()` が暗号化文書を断ることは変えない（SHALL）。

#### Scenario: 暗号化文書のオブジェクトを書き換えて、開き直して読める

- **WHEN** `AESV3` で暗号化した文書を `PdfDocumentEditor.open` で開き、文字列を 1 つ書き換え、`random` を渡して `appendUpdateSection` を呼ぶ
- **THEN** 元のバイト列に `appended` をつなげたファイルを開き直すと、書き換えた文字列を読め、書き換えていないオブジェクトも元のとおり読める

#### Scenario: random を渡さない暗号化文書は今までどおり断る

- **WHEN** `AESV3` で暗号化した文書を開き、文字列を 1 つ書き換え、`random` を渡さずに `appendUpdate` を呼ぶ
- **THEN** `EncryptionError` になる

#### Scenario: 暗号化されていない文書では random の有無で出力が変わらない

- **WHEN** 暗号化されていない文書の同じ変更を、`random` を渡した場合と渡さない場合で `appendUpdate` に書かせる
- **THEN** 2 つの `bytes` はバイトごとに同じである
