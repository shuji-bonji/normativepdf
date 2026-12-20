## ADDED Requirements

### Requirement: SPEC-NORMATIVEPDF-DOC-005 フォームのフィールドの継承できる項目を、/Parent を上に辿って引く

`inheritedFieldAttribute(reader, node, key)` は、フィールド辞書またはウィジェットの辞書 `node` から `/Parent` を上に辿り、`key` を最初に持つ辞書の値を返す（SHALL。ISO 32000-2 §12.7.4.1 Table 226）。辿るのは Table 226 で inheritable の `FT`・`Ff`・`V`・`DV` と、Table 230 で inheritable の `Opt` だけで、ほかの鍵は `node` 自身の値だけを返す（SHALL）。`Opt` は、同じ読み方で得た `FT` が `Btn` のときだけ辿る（SHALL。選択フィールドの `Opt` は Table 234 で inheritable ではない）。値は見つけた辞書の値をそのまま返し、合成しない（SHALL）。

#### Scenario: 親だけが持つ V を引く

- **WHEN** `/V /1` を持つフィールドの `/Kids` にあるウィジェット（`/V` を持たない）を `node` に、`V` を引く
- **THEN** 値は名前 `1` で、見つけた辞書はそのフィールド

#### Scenario: 継承しない鍵は祖先から取らない

- **WHEN** 親だけが `/TU (Name)` を持つフィールドで `TU` を引く
- **THEN** 値は無い

#### Scenario: 選択フィールドの Opt は祖先から取らない

- **WHEN** 祖先が `/FT /Ch` と `/Opt [(a) (b)]` を持ち、終端フィールドは `/Opt` を持たない文書で、終端フィールドの `Opt` を引く
- **THEN** 値は無い

#### Scenario: ボタンのフィールドの Opt は祖先から取る

- **WHEN** 祖先が `/FT /Btn` と `/Opt [(red) (blue)]` を持ち、終端フィールドは `/Opt` を持たない文書で、終端フィールドの `Opt` を引く
- **THEN** 値は配列 `[(red) (blue)]`

### Requirement: SPEC-NORMATIVEPDF-DOC-006 /Parent を辿れないときは、その先を辿らずに記録し、例外を投げない

`inheritedFieldAttribute` は、`/Parent` の参照を `resolve` に渡して例外が出たときは「読めなかった参照」として、同じ参照に 2 度目に出会ったときは「2 度目の参照」として、`node` からの段数が 256 を超えたときは「深さの上限」として、その参照を記録して辿るのをやめる（SHALL）。どの場合も例外を投げず、それまでに見つからなければ値は無いとして返す（SHALL）。`resolve` が null を返した `/Parent`（未定義の間接参照。§7.3.10）は、親が無いこととして扱い、記録しない（SHALL）。

#### Scenario: 読めない親で止まる

- **WHEN** ウィジェットの `/Parent` を `resolve` に渡すと例外になる文書で、`V` を引く
- **THEN** 例外を投げず、値は無く、その `/Parent` の参照を「読めなかった参照」として記録する

#### Scenario: 親が子を指す循環で止まる

- **WHEN** 2 つのフィールドが互いを `/Parent` に持ち、どちらも `/V` を持たない文書で、`V` を引く
- **THEN** 関数は終わり、値は無く、2 度目に出会った参照を記録する
