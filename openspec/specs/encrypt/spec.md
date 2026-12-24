---
spec_id: NORMATIVEPDF
approved: 2026-12-25
pr: 26
introduced_by: encrypted-append-update
---
# encrypt

## Purpose

`src/encrypt/` の層（標準セキュリティハンドラ・`DocumentDecryptor`・`DocumentEncryptor`）が、暗号化された文書（ISO 32000-2 §7.6）の文字列とストリームを復号し、暗号化して書く方法を定めます。
ハンドラは鍵と暗号だけを知り、どの文字列とストリームが対象かという文書の規則（§7.6.2）は `DocumentDecryptor`・`DocumentEncryptor` が持ちます。ファイル暗号化鍵は、ハンドラの外に出しません。

この初版は、change `encrypted-append-update`（#26）の要求 4 件（ENCRYPT-001〜004）だけで起こしたものです。
起こした範囲は、暗号化辞書の `P` を返すことと、すでに暗号化されている文書への増分更新に使う暗号化器（`PdfDocument.updateEncryptor`）で、`tests/encrypted-append-update.test.ts` が受入テストです。復号（`tests/encrypt.test.ts`）、ファイル全体を暗号化して書く `encryptPdf`（`tests/encrypt-write.test.ts`・`tests/encrypt-gcm.test.ts`）、暗号の部品（`tests/encrypt-primitives.test.ts`）は、まだ起こしていません。設計の経緯は ADR-0008 にあります。
§7.6.2・§7.6.3・§7.6.4.2〜§7.6.4.4・§7.6.6・§7.5.8.2 は、pdf-spec-mcp（`iso32000-2`）で原文を確かめました。

## できないこと

- 暗号化辞書の `P`（Table 22）を解釈して、操作を許すか断るかを決めること（使う側の仕事）
- 公開鍵セキュリティハンドラ（§7.6.5）、ISO/TS 32004 の完全性保護
- `V` 5・`R` 6・`AESV3` 以外の文書への、暗号化した増分更新

## Requirements

### Requirement: SPEC-NORMATIVEPDF-ENCRYPT-001 暗号化辞書の P を、ファイルに書かれた値のまま返す

`PdfDocument.encryption` は、暗号化辞書の `P`（ISO 32000-2 §7.6.4.2 Table 21）を、ファイルに書かれた符号付き 32 ビットの整数のまま `p` として返す（SHALL）。ビットの意味（Table 22）を解釈した項目を足さず、どの操作を許すかを判定しない（SHALL）。`Perms` と `P` が合わない文書でも、`p` は暗号化辞書の値で、合うかどうかは今までどおり `permsConsistent` で返す（SHALL）。

#### Scenario: P が -1324 の文書の p は -1324

- **WHEN** `P` を -1324 にして暗号化した文書を、空のパスワードで開く
- **THEN** `encryption.p` は -1324 である

#### Scenario: 暗号化されていない文書に p は無い

- **WHEN** trailer に `Encrypt` の無い文書を開く
- **THEN** `encryption` は `undefined` である

### Requirement: SPEC-NORMATIVEPDF-ENCRYPT-002 開いた文書から、その文書の鍵で暗号化する暗号化器を作り、鍵は返さない

`PdfDocument.updateEncryptor(random)` は、開いた文書のファイル暗号化鍵で文字列とストリームを暗号化する `DocumentEncryptor` を返す（SHALL）。`random` は必須の引数で、IV に使う乱数はすべてそこから取り、既定の乱数を持たない（SHALL）。ファイル暗号化鍵を値として読める項目やメソッドを、`PdfDocument`・`EncryptionInfo`・`DocumentEncryptor` に足さない（SHALL）。暗号化されていない文書では例外を投げる（SHALL）。

#### Scenario: 暗号化器で書いたオブジェクトを、同じ文書として開き直して読める

- **WHEN** `AESV3` で暗号化した文書を開き、`updateEncryptor` の暗号化器で文字列 `after` を持つオブジェクトを増分更新として書き、書いたファイルを空のパスワードで開き直す
- **THEN** そのオブジェクトの文字列は `after` と読める

#### Scenario: 暗号化されていない文書では例外

- **WHEN** trailer に `Encrypt` の無い文書で `updateEncryptor` を呼ぶ
- **THEN** 例外になり、暗号化器を返さない

### Requirement: SPEC-NORMATIVEPDF-ENCRYPT-003 暗号化器を作れるのは V 5・R 6・AESV3 の文書だけで、ほかは項目を名指しして断る

`updateEncryptor` が暗号化器を返すのは、暗号化辞書の `Filter` が `Standard`、`V` が 5、`R` が 6 で、`StmF` と `StrF` の方式がどちらも `AESV3` の文書だけである（SHALL。§7.6.3.1 は `V` 5 に Algorithm 1.A を求める）。`EFF` があって、その方式が `AESV3` でない文書も断る（SHALL。§7.6.6）。断るときは `EncryptionError` を投げ、文に、合わなかった項目の名前と値を書く（SHALL）。

#### Scenario: V 4・AESV2 の文書を断る

- **WHEN** `V` 4・`R` 4・`AESV2` で暗号化した文書を開き、`updateEncryptor` を呼ぶ
- **THEN** `EncryptionError` になり、文に `V` と 4 がある

#### Scenario: StrF が Identity の文書を断る

- **WHEN** `V` 5・`R` 6 で、`StmF` が `StdCF`（`AESV3`）、`StrF` が `Identity` の文書を開き、`updateEncryptor` を呼ぶ
- **THEN** `EncryptionError` になり、文に `StrF` がある

### Requirement: SPEC-NORMATIVEPDF-ENCRYPT-004 暗号化器は条文の例外を暗号化せず、扱えないストリームを断る

`updateEncryptor` の暗号化器は、文字列とストリームのデータを AES-256 の CBC で暗号化し、`random` から取った 16 バイトの IV を先頭に置き、長さが 16 の倍数でもパディングを足す（SHALL。§7.6.3.1・§7.6.3.3）。署名辞書（`ByteRange` を持つ辞書）の `Contents`、`EncryptMetadata` が `false` の文書の `/Type /Metadata` のストリーム、`/Type /XRef` のストリームは暗号化しない（SHALL。§7.6.2・§7.5.8.2）。`Filter` に `Crypt` を持つストリームと、`F`（外部ファイル）を持つストリームは、`EncryptionError` で断る（SHALL）。

#### Scenario: IV は渡した乱数で、16 バイトの文字列は 48 バイトになる

- **WHEN** 16 バイトの文字列を持つ辞書を、決まった 16 バイトを返す `random` の暗号化器に通す
- **THEN** 文字列は 48 バイトになり、先頭の 16 バイトは `random` が返したバイト列である

#### Scenario: 署名辞書の Contents は元のバイト列のまま

- **WHEN** `ByteRange` と `Contents` と文字列 `Reason` を持つ辞書を暗号化器に通す
- **THEN** `Contents` は元のバイト列のままで、`Reason` は元と違うバイト列になる

#### Scenario: Crypt フィルターを持つストリームを断る

- **WHEN** `Filter` が `[/Crypt /FlateDecode]` のストリームを暗号化器に通す
- **THEN** `EncryptionError` になり、文に `Crypt` がある
