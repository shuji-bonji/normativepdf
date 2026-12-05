---
spec_id: NORMATIVEPDF
approved: 2026-12-05
pr: 6
---
# syntax

## Purpose

`src/syntax/` の層（`ByteCursor`・字句解析・`TokenReader`・`parseIndirectObject`）が、入力のバイト列から間接オブジェクトの定義とストリームをどう読むかを定めます。
ISO 32000-2 §7.2（字句）・§7.3（オブジェクト）を写した層です。入力のバイト列への添字アクセスは `ByteCursor` の中だけで行います（ADR-0002）。

この初版は、2026-12-05 時点の既存テストが固定している振る舞いを起こしたもので、期待値は変えていません。
起こした範囲は、`tests/object-parser.test.ts` の「indirect object definitions」（4 件）と「streams」（11 件）です。字句解析（`tests/lexer.test.ts`）と、ほかのオブジェクトの構文（数・文字列・名前・配列・辞書・間接参照。`tests/object-parser.test.ts` のほかの節）は、まだ起こしていません。
§7.3.8 と §7.3.10 は pdf-spec-mcp（`iso32000-2`）で原文を確かめました。

## できないこと

- ストリームのフィルターを展開すること（filter の層の仕事。この層は Length のバイトを展開せずに切り出す）
- 外部ファイルのストリーム（`/F`）の中身を読むこと

## Requirements

### Requirement: SPEC-NORMATIVEPDF-SYNTAX-001 間接オブジェクトの定義を「番号 世代番号 obj … endobj」として読む

`parseIndirectObject` は、`N G obj` と `endobj` の間の 1 つのオブジェクトを読み、番号・世代番号・オブジェクトを返す（SHALL）。中身が間接参照だけの定義も受け取る（SHALL。§7.3.10 NOTE、2020 年版）。`endobj` が無い定義と、番号 0 の定義は受け取らない（SHALL）。根拠は §7.3.10。

#### Scenario: EXAMPLE 1 をそのまま読む

- **WHEN** `12 0 obj (Brillig) endobj` を読む
- **THEN** 番号 12・世代番号 0・中身は文字列 `Brillig`

#### Scenario: 間接参照だけの定義を受け取る

- **WHEN** `1 0 obj 2 0 R endobj` を読む
- **THEN** 中身は `2 0 R` の間接参照

#### Scenario: endobj の無い定義を受け取らない

- **WHEN** `12 0 obj 5 ` を読む
- **THEN** `ParseError` になる

#### Scenario: 番号 0 の定義を受け取らない

- **WHEN** `0 0 obj null endobj` を読む
- **THEN** §7.3.10 を名指しした例外になる

### Requirement: SPEC-NORMATIVEPDF-SYNTAX-002 ストリームの中身は stream の後の EOL から Length バイトを、展開せずに切り出す

`stream` キーワードの後の EOL は CR LF か LF だけを受け取り、CR だけなら R-7.3.8.1-6 を名指しして受け取らない（SHALL）。中身は、その EOL の直後から `/Length` のバイト数だけを、展開せず、区切り文字やエスケープを字句として読まずに切り出す（SHALL）。`endstream` の前の EOL は中身に数えない（SHALL。R-7.3.8.2-4）。`/Length` のバイトの後に `endstream` が無ければ受け取らない（SHALL）。辞書でない値の後の `stream` は R-7.3.8.1-4 を名指しして受け取らない（SHALL）。

#### Scenario: LF の後から Length バイトを展開せずに読む

- **WHEN** `<< /Length 5 >> stream` LF `Hello` LF `endstream` を読む
- **THEN** 中身は `Hello`

#### Scenario: stream の後の CR LF を受け取る

- **WHEN** `stream` の後が CR LF のストリームを読む
- **THEN** ストリームとして読める

#### Scenario: stream の後の CR だけは受け取らない

- **WHEN** `stream` の後が CR だけのストリームを読む
- **THEN** R-7.3.8.1-6 を名指しした例外になる

#### Scenario: endstream の前の EOL を中身に数えない

- **WHEN** `/Length 2` で、中身 `AB` の後に LF と `endstream` が続くストリームを読む
- **THEN** 中身は `AB`

#### Scenario: 中身のバイナリをそのまま保つ

- **WHEN** 中身が `00 28 29 5C` の `/Length 4` のストリームを読む
- **THEN** 中身は `00 28 29 5C` のまま

#### Scenario: Length の後に endstream が無ければ受け取らない

- **WHEN** `/Length 2` で、中身が 4 バイトあるストリームを読む
- **THEN** `ParseError` になる

#### Scenario: 辞書でない値の後の stream を受け取らない

- **WHEN** `1 0 obj 5 stream` … を読む
- **THEN** R-7.3.8.1-4 を名指しした例外になる

### Requirement: SPEC-NORMATIVEPDF-SYNTAX-003 ストリームの Length は直接の整数か、解決できる間接参照でなければならない

ストリームの辞書に `/Length` が無ければ R-7.3.8.2-1 を名指しして受け取らない（SHALL）。`/Length` が間接参照なら、呼び出し側が渡す `resolveStreamLength` で解決し（SHALL。§7.3.10 EXAMPLE 3）、渡されていなければ長さを推測せずに受け取らない（SHALL）。`/Length` が入力の終わりを越えるなら R-7.3.8.2-1 を名指しして受け取らない（SHALL）。

#### Scenario: Length の無いストリームを受け取らない

- **WHEN** `<< >> stream` … を読む
- **THEN** R-7.3.8.2-1 を名指しした例外になる

#### Scenario: 間接参照の Length を解決する

- **WHEN** `/Length 8 0 R` のストリームを、オブジェクト 8 を 5 と答える `resolveStreamLength` とともに読む
- **THEN** 中身は `Hello`

#### Scenario: 解決できない間接参照の Length を推測しない

- **WHEN** `/Length 8 0 R` のストリームを、`resolveStreamLength` を渡さずに読む
- **THEN** `ParseError` になる

#### Scenario: 入力の終わりを越える Length を受け取らない

- **WHEN** 中身が 2 バイトのストリームを `/Length 999` で読む
- **THEN** R-7.3.8.2-1 を名指しした例外になる

### Requirement: SPEC-NORMATIVEPDF-SYNTAX-004 ByteCursor は Uint8Array と読み口のどちらからも同じものを読む

`ByteCursor` は、`Uint8Array` と、`length`・`read(start, end)`・任意の `blockSize` を持つ読み口（`ByteSource`）のどちらも受け取る（SHALL）。読み口を受け取ったときも、同じバイト列の `Uint8Array` を受け取ったときと同じトークン列・同じストリームの中身・同じ例外を返す（SHALL）。読み口からは、読む位置を含む `blockSize` の塊だけを読み、ファイル全体を読まない（SHALL）。`slice` が返すバイト列は、読み口の保存場所と共有しない複製にする（SHALL）。

#### Scenario: 読み口から読んだトークン列は Uint8Array と同じ

- **WHEN** 同じバイト列を、`Uint8Array` と、`blockSize` が 1・7・65,536 の読み口で `ByteCursor` に渡し、間接オブジェクトの定義を読む
- **THEN** どれも同じ番号・世代番号・オブジェクトになる

#### Scenario: 塊の境目にまたがるストリームの中身も同じ

- **WHEN** 中身が塊の境目にまたがるストリームを、`blockSize` が 7 の読み口で読む
- **THEN** 中身は `Uint8Array` から読んだものと同じ

#### Scenario: 読み口から読むのは読む位置を含む塊だけ

- **WHEN** 先頭に 1 MiB の詰め物があり、その後に間接オブジェクトの定義があるバイト列を、`blockSize` が 65,536 の読み口で渡し、定義の位置から読む
- **THEN** 読み口が読んだ範囲に、詰め物の先頭の塊が含まれない

#### Scenario: slice は読み口の保存場所と共有しない

- **WHEN** 読み口から読んだストリームの中身を書き換える
- **THEN** 同じ位置をもう一度読んだ結果は変わらない
