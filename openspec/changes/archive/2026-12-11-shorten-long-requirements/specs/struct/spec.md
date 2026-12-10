## MODIFIED Requirements

### Requirement: SPEC-NORMATIVEPDF-STRUCT-009 項目を足すときは、葉を分けずに昇順の位置へ入れ、Limits を根の手前まで直す

`insertIntoNumberTree`・`insertIntoNameTree` は、鍵が `/Limits` の範囲に入る葉、無ければ鍵より小さい鍵を持つ最後の葉、それも無ければ最初の葉の `/Nums`（`/Names`）に、昇順を保つ位置で項目を入れる（SHALL）。葉は分けず、節を増やさない（SHALL）。入れた鍵が葉や祖先の `/Limits` の外にあるときは、根の手前までの `/Limits` を新しい最小か最大に直す（SHALL。R-7.9.6-15・R-7.9.6-16）。根には `/Limits` を書かない（SHALL。Table 36・Table 37）。根が `/Nums`（`/Names`）を持つ形なら根に入れる（SHALL）。文書には書かず、書き換えの一覧（参照と新しい値）を返す（SHALL）。間接オブジェクトだった節と配列は同じ番号のまま書き換え、根が直接オブジェクトなら根の新しい値を返す（SHALL）。同じ鍵の項目があるときは、例外（`NumberTreeError`・`NameTreeError`）を投げる（SHALL）。

#### Scenario: Kids の形の木の末尾に足すと、最後の葉とその祖先だけが変わる

- **WHEN** 葉が 4 つある深さ 2 の数の木（鍵 0〜39）に、鍵 40 の項目を足す
- **THEN** 書き換えの一覧は、最後の葉と、その親の中間の節の 2 つだけで、どちらも `/Limits` の上限が 40 になる。書き換えを当てた木を読むと、項目は 41 件で、記録は 0 件である

#### Scenario: 根が Nums の木に足すと、根だけが変わり Limits は付かない

- **WHEN** 根が `/Nums [0 a 5 c]` の数の木に、鍵 3 の項目を足す
- **THEN** 根の `/Nums` は鍵 0・3・5 の順になり、根に `/Limits` は無い

#### Scenario: すでにある鍵を足すと例外を投げる

- **WHEN** 鍵 5 の項目がある数の木に、鍵 5 の項目を足す
- **THEN** `NumberTreeError` を投げ、書き換えの一覧を返さない

### Requirement: SPEC-NORMATIVEPDF-STRUCT-013 親ツリーに足す鍵は ParentTreeNextKey から払い出し、足したら 1 増やす

`addToParentTree` は、足す値を受け取り、鍵を払い出して親ツリーに項目を足し、構造木の根の `/ParentTreeNextKey` を「払い出した鍵 + 1」にした書き換えを、数の木の書き換えと合わせて返す（SHALL。R-14.7.5.4-10・R-14.7.5.4-11）。`/ParentTreeNextKey` が整数で、親ツリーのどの鍵よりも大きいときは、その値を鍵に使う（SHALL。R-14.7.5.4-9）。無いとき（Table 354 で Optional）は、最大の鍵 + 1（項目が 0 件なら 0）を使い、鍵を親ツリーから求めたことを結果に書く（SHALL）。整数でないとき、または最大の鍵以下のときは、例外（`ParentTreeError`）を投げ、書き換えの一覧を返さない（SHALL）。`readParentTree` は、この 2 つの形を例外にせず記録する（SHALL）。`/ParentTree` が無い根に足すときは、根が `/Nums` に 1 項目を持つ数の木を新しく置く書き換えを返す（SHALL）。

#### Scenario: Kids の形の親ツリーに足すと、項目が 1 つ増え ParentTreeNextKey が 1 増える

- **WHEN** 深さ 2 の親ツリー（鍵 0〜39）と `/ParentTreeNextKey 40` を持つ構造木の根に、値を 1 つ足す
- **THEN** 払い出した鍵は 40 で、書き換えを当てた親ツリーの項目は 41 件、`/ParentTreeNextKey` は 41 になる

#### Scenario: ParentTreeNextKey が無いときは最大の鍵の次を使い、そう書いて返す

- **WHEN** 鍵 0〜4 の親ツリーを持ち、`/ParentTreeNextKey` が無い構造木の根に、値を 1 つ足す
- **THEN** 払い出した鍵は 5 で、結果は鍵を親ツリーから求めたことを示し、`/ParentTreeNextKey` は 6 になる

#### Scenario: ParentTreeNextKey が最大の鍵以下なら書かない

- **WHEN** 鍵 0〜9 の親ツリーと `/ParentTreeNextKey 5` を持つ構造木の根に、値を足そうとする
- **THEN** `ParentTreeError` を投げる。同じ根を `readParentTree` で読むと、例外を投げず、この形を記録する
