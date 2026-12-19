## MODIFIED Requirements

### Requirement: SPEC-NORMATIVEPDF-FILE-011 読み口で開いた文書の bytes は、最初に参照されたときにファイル全体を読む

`PdfDocument.bytes` は、`Uint8Array` を受け取った文書ではそれを返し、読み口を受け取った文書では、最初に参照されたときに `read(0, length)` で全体を読んで返す（SHALL）。参照されるまでは全体を読まない（SHALL）。`appendUpdate`・`appendUpdateTo` は元のファイル全体を要るので `bytes` を参照し、読み口で開いた文書でもこれまでどおり使える（SHALL）。増分更新を追記分だけで書く `appendUpdateSection` は、追記するバイト列だけを返し、元のファイルの内容は変えず、`bytes` を参照しない（SHALL。SERIALIZE-004・005）。

#### Scenario: bytes はファイル全体と同じ

- **WHEN** 読み口で開いた文書の `bytes` を参照する
- **THEN** ファイル全体と同じバイト列になる

#### Scenario: 参照するまで全体を読まない

- **WHEN** 8 MiB の詰め物のストリームを持つファイルを読み口で開き、`bytes` を参照しない
- **THEN** 読み口が読んだ量は 1 MiB 未満

#### Scenario: 読み口で開いた文書に追記できる

- **WHEN** 読み口で開いた文書に、`appendUpdateTo` でオブジェクトを 1 つ追記する
- **THEN** 書き出したファイルを `Uint8Array` で開き直すと、追記したオブジェクトと元のオブジェクトの両方を解決できる

#### Scenario: 追記分だけで書く経路は元のファイルを変えず、全体を読まない

- **WHEN** 8 MiB の詰め物のストリームを持つファイルを読み口で開き、`appendUpdateSection` でオブジェクトを 1 つ追記する
- **THEN** 返るのは追記するバイト列だけで、元のファイルのバイト列は書き換わらず、`bytes` は参照されない（読み口が読んだ量は 1 MiB 未満）
