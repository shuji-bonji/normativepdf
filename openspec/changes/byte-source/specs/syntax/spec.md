## ADDED Requirements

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
