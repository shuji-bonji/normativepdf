## MODIFIED Requirements

### Requirement: SPEC-NORMATIVEPDF-STRUCT-003 名前の木は鍵を文字列オブジェクトのバイト列で比べる

`readNameTree`・`lookupNameTree` は、名前の木（ISO 32000-2 §7.9.6 Table 36）を、数の木と同じ読み方で、`/Nums` の代わりに `/Names` を読んで扱う（SHALL）。鍵が等しいかどうかは、文字列オブジェクトのバイト列で、文字として解かずに比べる（SHALL。R-7.9.6-12「keys shall be compared for equality on a simple byte-by-byte basis」）。鍵の比べ方を渡さないとき（STRUCT-015）、順序は、各バイトを符号なしの整数として先頭から比べ、片方がもう片方の先頭と一致するときは短いほうを先とする（SHALL。R-7.9.6-9・R-7.9.6-10）。リテラル文字列と 16 進文字列の書き方の違いは、鍵の違いにしない（SHALL）。

#### Scenario: 同じバイト列の鍵は、書き方が違っても同じ鍵として引ける

- **WHEN** `/Names [<41> x (B) y]` の名前の木で、バイト列 `41` の鍵を引く
- **THEN** 値 `x` を返す

#### Scenario: UTF-16BE の鍵と PDFDocEncoding の鍵をバイトの順で並べる

- **WHEN** 鍵が `(Zeta)` と、BOM（`FE FF`）で始まる UTF-16BE の文字列である 2 項目を、バイトの昇順で入れた名前の木を、鍵の比べ方を渡さずに読む
- **THEN** 順序の記録を残さず、`(Zeta)` を先に返す（`5A` は `FE` より小さい）

## ADDED Requirements

### Requirement: SPEC-NORMATIVEPDF-STRUCT-015 名前の木の関数は、鍵の順の比べ方を受け取れる

`readNameTree`・`lookupNameTree`・`insertIntoNameTree`・`removeFromNameTree` は、省略できる最後の引数で、鍵の順の比べ方（2 つの鍵のバイト列を受け取り、負・0・正の数を返す関数）を受け取る（SHALL）。受け取ったときは、鍵が昇順かどうか・葉どうしの範囲の重なり・`/Limits` が下の鍵と合うかどうかの記録、`/Limits` に従って降りる節の選び方、項目を足す葉と位置、足す・外すときに直す `/Limits` の値を、その比べ方で決める（SHALL）。鍵が等しいかどうかは、比べ方を受け取ってもバイト列で決め、比べ方が 0 を返したバイト列の違う 2 つの鍵は、別の鍵として、バイト列の順で並べる（SHALL。R-7.9.6-12）。比べ方を受け取らないときの結果は変えない（SHALL）。

#### Scenario: 文字として解いた順で並んだ木を、その比べ方で読むと順序の記録が無い

- **WHEN** 鍵が UTF-16BE の `2026` で始まる文字列、ASCII の `invoice.xml` の順に入った名前の木を、文字として解いた順の比べ方を渡して読む
- **THEN** 記録は 0 件である。同じ木を比べ方を渡さずに読むと、「鍵が昇順でない節」が記録される

#### Scenario: 渡した比べ方の順で、Limits に従って鍵を引く

- **WHEN** 葉が 2 つあり、鍵と `/Limits` が文字として解いた順で並んだ名前の木から、2 つ目の葉にある鍵を、同じ比べ方を渡して引く
- **THEN** その鍵の値を返す。比べ方を渡さずに引くと「項目が無い」を返す

#### Scenario: 渡した比べ方の順の位置に項目を足す

- **WHEN** 文字として解いた順で並んだ名前の木に、同じ比べ方を渡して、ASCII の鍵 `zzz.xml` を足す
- **THEN** 書き換えを当てた木を同じ比べ方で読むと、記録は 0 件で、足した鍵は最後にある

#### Scenario: 比べ方が 0 を返しても、バイト列の違う鍵は別の鍵である

- **WHEN** ASCII の `A`（`41`）の鍵を持つ名前の木に、文字として解いた順の比べ方を渡して、UTF-16BE の `A`（`FE FF 00 41`）の鍵を足す
- **THEN** 例外を投げず、木は 2 項目になり、バイト列 `41` の鍵が先にある

### Requirement: SPEC-NORMATIVEPDF-STRUCT-016 鍵をテキスト文字列として解いた順の比べ方を用意する

`compareNameTreeKeysAsText` は、2 つの鍵をテキスト文字列（ISO 32000-2 §7.9.2.2.1。`decodeTextString`）として解き、Unicode の符号位置の列として先頭から比べ、片方がもう片方の先頭と一致するときは短いほうを先とする（SHALL）。解いた結果が等しく、バイト列が違うときは 0 を返す（SHALL）。この関数は、名前の木の関数に渡したときだけ使われ、渡さないかぎり、どの鍵もテキスト文字列として解かれない（SHALL。R-7.9.6-11 は鍵の符号化を定めていない）。

#### Scenario: 符号化の違う鍵を、解いた後の文字の順で比べる

- **WHEN** UTF-16BE の `2026` で始まる鍵と、ASCII の `invoice.xml` の鍵を比べる
- **THEN** UTF-16BE の鍵が先になる（`2` は `i` より小さい）。バイト列の順（`compareNameTreeKeys`）では、ASCII の鍵が先になる

#### Scenario: BMP の外の文字を、符号位置の順で比べる

- **WHEN** UTF-16BE で書いた U+FF21 の鍵と、U+1F600 の鍵を比べる
- **THEN** U+FF21 の鍵が先になる（UTF-16 の符号単位の順では、U+1F600 の上位サロゲート `D83D` が先になる）

#### Scenario: 解いた結果が同じ鍵には 0 を返す

- **WHEN** ASCII の `A` と、UTF-16BE の `A` を比べる
- **THEN** 0 を返す
