## ADDED Requirements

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
