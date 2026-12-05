## ADDED Requirements

### Requirement: SPEC-NORMATIVEPDF-FILE-010 parsePdf と相互参照節を読む関数は、読み口を受け取り、Uint8Array と同じ答えを返す

`parsePdf`・`readXrefChain`・`readXrefSectionAt`・`PdfDocument` のコンストラクターは、`Uint8Array` と読み口（`ByteSource`）のどちらも受け取る（SHALL）。読み口を受け取ったときも、同じバイト列の `Uint8Array` を受け取ったときと同じ版・`origin`・相互参照表・trailer・`chainStop`・オブジェクトを返し、条文に反するファイルは同じ例外にする（SHALL）。ヘッダーの `%PDF-` は先頭から、`startxref` は末尾から塊ごとに探し、塊の境目にまたがる一致を見落とさない（SHALL）。壊れていないファイルでは、ヘッダー・ファイルの末尾・相互参照節・求められたオブジェクトの範囲だけを読み、ファイル全体を読まない（SHALL）。根拠は R-7.5.5-1（ファイルは末尾から読むべき）と R-7.5.5-3。

#### Scenario: 読み口で開いた文書は Uint8Array で開いた文書と同じ

- **WHEN** 相互参照表・相互参照ストリームとオブジェクトストリーム・ハイブリッド形式・`/Prev` で繋がる増分更新・`/Prev 0` のそれぞれのファイルを、`Uint8Array` と、`blockSize` が 1・7・65,536 の読み口で開く
- **THEN** 版・`origin`・相互参照表・trailer・`chainStop`・すべてのオブジェクトが同じ

#### Scenario: 条文に反するファイルは同じ例外になる

- **WHEN** `startxref` の無いファイル・`%%EOF` の無いファイル・1.n・2.n でないヘッダーのファイルを、読み口で開く
- **THEN** `Uint8Array` で開いたときと同じ文の例外になる

#### Scenario: 塊の境目にまたがる startxref と %PDF- を見つける

- **WHEN** `startxref` と `%PDF-` が塊の境目にまたがる位置にあるファイルを、`blockSize` が 7 の読み口で開く
- **THEN** `Uint8Array` で開いたときと同じ版と `origin` になる

#### Scenario: 大きなファイルでも読むのは要る範囲だけ

- **WHEN** 8 MiB の詰め物のストリームを持つファイルを、`blockSize` が 65,536 の読み口で開き、目録を読む
- **THEN** 読み口が読んだ量は 1 MiB 未満

### Requirement: SPEC-NORMATIVEPDF-FILE-011 読み口で開いた文書の bytes は、最初に参照されたときにファイル全体を読む

`PdfDocument.bytes` は、`Uint8Array` を受け取った文書ではそれを返し、読み口を受け取った文書では、最初に参照されたときに `read(0, length)` で全体を読んで返す（SHALL）。参照されるまでは全体を読まない（SHALL）。追記の保存（`serialize/incremental.ts`）は元のファイル全体を要るので、読み口で開いた文書でもこれまでどおり使える（SHALL）。

#### Scenario: bytes はファイル全体と同じ

- **WHEN** 読み口で開いた文書の `bytes` を参照する
- **THEN** ファイル全体と同じバイト列になる

#### Scenario: 参照するまで全体を読まない

- **WHEN** 8 MiB の詰め物のストリームを持つファイルを読み口で開き、`bytes` を参照しない
- **THEN** 読み口が読んだ量は 1 MiB 未満

#### Scenario: 読み口で開いた文書に追記できる

- **WHEN** 読み口で開いた文書に、増分更新でオブジェクトを 1 つ追記する
- **THEN** 書き出したファイルを `Uint8Array` で開き直すと、追記したオブジェクトと元のオブジェクトの両方を解決できる
