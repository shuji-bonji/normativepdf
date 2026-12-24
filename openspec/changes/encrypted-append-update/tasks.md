## 1. 前提

- [ ] 1.1 提案の承認（`approved`・`pr` は人が書く）

## 2. 受入テストを先に書く

- [ ] 2.1 ENCRYPT-001〜004、SERIALIZE-006・007、DOC-007 の Scenario をテストにする。describe / it の名前に仕様 ID と Scenario 名を書く。落ちることを確かめる
- [ ] 2.2 検体はテストの中で `encryptPdf`（乱数を注入）で組む。`V` 4・`AESV2` の文書は、暗号化辞書を手で組む

## 3. 実装

- [ ] 3.1 `EncryptionInfo.p`
- [ ] 3.2 `PdfDocument.updateEncryptor(random)`。鍵を値として読める項目・メソッドを足さない
- [ ] 3.3 対象外の暗号化の拒否（`V`・`R`・`StmF`・`StrF`・`EFF`）
- [ ] 3.4 `DocumentEncryptor`: 相互参照ストリームを除く。`Crypt` フィルターと外部ファイルのストリームを断る
- [ ] 3.5 `appendUpdate`・`appendUpdateTo`・`appendUpdateSection` の `encryptor`
- [ ] 3.6 `PdfDocumentEditor.appendUpdate`・`appendUpdateSection` の `random`
- [ ] 3.7 `src/index.ts` の公開、README（英・日）、CHANGELOG の `## [Unreleased]`、ADR-0008 の追記
- [ ] 3.8 実装を元に戻して、受入テストが落ちることを確かめる

## 4. 確かめる

- [ ] 4.1 既存のテストがすべて通る。`npm run corpus:survey` と `npm run roundtrip:survey` の結果が変わらない
- [ ] 4.2 手元で、書いた増分に `qpdf --check`・`qpdf --decrypt` を当てる。pikepdf と pyHanko で作った署名つきの検体に増分を足し、`pdfsig` と `verify_signatures` の結果が足す前と変わらないことを確かめる。結果を record.md に書く
- [ ] 4.3 `npx openspec validate --all --strict && npx spec-ids check` が通る
- [ ] 4.4 `openspec archive encrypted-append-update --yes`。`openspec/specs/encrypt/spec.md` の先頭に front matter と Purpose を足す
