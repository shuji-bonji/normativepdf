---
spec_id: NORMATIVEPDF
approved: 2026-12-09
pr: 12
introduced_by: number-name-parent-tree
---
# struct

## Purpose

`src/struct/` の層が、すでにある文書の数の木（ISO 32000-2 §7.9.7）・名前の木（§7.9.6）・親ツリー（§14.7.5.4）を読み、項目を足す・外す方法を定めます。
読む側は、条文に合わない形を例外にせず、補わずに、結果に記録して返します。書く側は、文書に書かずに書き換えるオブジェクトの一覧を返し、読んで記録が残った木には書きません（ADR-0011 の 1 段目）。

数の木と名前の木は §7.9 の共通のデータ構造で、論理構造（§14.7）のほかに `/Dests`・`/EmbeddedFiles`・`/PageLabels` などでも使います。置き場所は ADR-0011 の決定に合わせて、この層にしています。

この初版は、change `number-name-parent-tree`（#12）の要求 14 件（STRUCT-001〜014）で起こしたものです。
起こした範囲は `number-tree.ts`・`name-tree.ts`・`parent-tree.ts`・`tree-walk.ts` と、`tests/number-tree.test.ts`・`tests/name-tree.test.ts`・`tests/parent-tree.test.ts` です。新しい文書の構造木を組む `StructTreeBuilder`（`struct-tree.ts`、`tests/struct-tree.test.ts` の 13 件）は、まだ起こしていません。
§7.9.6・§7.9.7・§14.7.5.4・§14.7.2 Table 354・§7.7.4 Table 32 は、pdf-spec-mcp（`iso32000-2`）で原文を確かめました。

## できないこと

- 構造木の走査、`/Alt`・`/ActualText`・`/Lang` の文字の解き方（ADR-0011 の 2 段目）
- 親ツリーと構造木の突き合わせ、`/StructParents`・`/StructParent` を持つオブジェクトの鍵が親ツリーにあるかの検査（判定は pdf-verify-mcp の仕事）
- 名前の木の鍵を文字として解くこと、木の中で鍵の符号化がそろっているかを確かめること（鍵はバイト列として扱う。R-7.9.6-11・R-7.9.6-12）
- 葉を分けて木の釣り合いを取ること、条文に合わない木を直すこと

## Requirements

### Requirement: SPEC-NORMATIVEPDF-STRUCT-001 数の木の全項目を、根の形にかかわらず列挙する

`readNumberTree` は、数の木（ISO 32000-2 §7.9.7 Table 37）の根が `/Nums` を持つ形でも `/Kids` を持つ形でも、`/Kids` を根から葉まで辿り、すべての葉の `/Nums` の項目を、木に入っていた順で返す（SHALL）。値は入っていたままの形で返し、間接参照を解かない（SHALL）。結果には、節の数・葉の数・深さ・項目の数・最小と最大の鍵を入れる（SHALL）。文書の型は受け取らず、参照を値に解く関数（`resolve`）だけを受け取る（SHALL）。

#### Scenario: 根が Nums を持つ木の項目をすべて返す

- **WHEN** 根が `/Nums [0 a 1 b 5 c]` の数の木を `readNumberTree` に渡す
- **THEN** 鍵 0・1・5 の 3 項目を返し、節の数は 1、深さは 0 になる

#### Scenario: 根が Kids を持つ深さ 2 の木の項目をすべて返す

- **WHEN** 根が `/Kids` に中間の節を 2 つ持ち、その下に葉が 4 つある数の木を `readNumberTree` に渡す
- **THEN** 4 つの葉の項目をすべて、鍵の昇順で返し、節の数は 7、深さは 2 になる

### Requirement: SPEC-NORMATIVEPDF-STRUCT-002 数の木を鍵で引くときは Limits に従って降りる

`lookupNumberTree` は、整数の鍵を受け取り、`/Limits`（Table 37: その節の下にある最小と最大の鍵）の範囲に鍵が入る節だけを降りて、項目の値か「項目が無い」を返す（SHALL）。鍵が `/Limits` の範囲に入らない節は、その下を読まない（SHALL）。

#### Scenario: Kids の形の木で、鍵のある葉だけを読んで値を返す

- **WHEN** 葉が 4 つある深さ 2 の数の木で、3 つ目の葉にある鍵を引く
- **THEN** その鍵の値を返し、ほかの 3 つの葉のオブジェクトを `resolve` に渡さない

#### Scenario: 木に無い鍵は「項目が無い」を返す

- **WHEN** どの葉の `/Limits` にも入らない鍵を引く
- **THEN** 例外を投げず、「項目が無い」を返す

### Requirement: SPEC-NORMATIVEPDF-STRUCT-003 名前の木は鍵を文字列オブジェクトのバイト列で比べる

`readNameTree`・`lookupNameTree` は、名前の木（ISO 32000-2 §7.9.6 Table 36）を、数の木と同じ読み方で、`/Nums` の代わりに `/Names` を読んで扱う（SHALL）。鍵が等しいかどうかは、文字列オブジェクトのバイト列で、文字として解かずに比べる（SHALL。R-7.9.6-12「keys shall be compared for equality on a simple byte-by-byte basis」）。鍵の比べ方を渡さないとき（STRUCT-015）、順序は、各バイトを符号なしの整数として先頭から比べ、片方がもう片方の先頭と一致するときは短いほうを先とする（SHALL。R-7.9.6-9・R-7.9.6-10）。リテラル文字列と 16 進文字列の書き方の違いは、鍵の違いにしない（SHALL）。

#### Scenario: 同じバイト列の鍵は、書き方が違っても同じ鍵として引ける

- **WHEN** `/Names [<41> x (B) y]` の名前の木で、バイト列 `41` の鍵を引く
- **THEN** 値 `x` を返す

#### Scenario: UTF-16BE の鍵と PDFDocEncoding の鍵をバイトの順で並べる

- **WHEN** 鍵が `(Zeta)` と、BOM（`FE FF`）で始まる UTF-16BE の文字列である 2 項目を、バイトの昇順で入れた名前の木を、鍵の比べ方を渡さずに読む
- **THEN** 順序の記録を残さず、`(Zeta)` を先に返す（`5A` は `FE` より小さい）

### Requirement: SPEC-NORMATIVEPDF-STRUCT-004 読めなかった参照は、その先を歩かずに記録して返す

数の木・名前の木を読む関数は、節・`/Kids`・`/Nums`（`/Names`）・`/Limits`・鍵の参照を `resolve` に渡して例外が出たとき、例外を外へ出さず、その参照を「読めなかった参照」として結果に記録し、その先を歩かずに、残りの木を読み続ける（SHALL）。`resolve` が null を返した参照（未定義の間接参照。ISO 32000-2 §7.3.10）は「読めなかった」とは区別し、節が無いこととして記録する（SHALL）。

#### Scenario: 葉の 1 つが読めない木で、残りの葉の項目を返す

- **WHEN** 葉が 3 つある数の木で、2 つ目の葉の参照を `resolve` に渡すと例外になる
- **THEN** 1 つ目と 3 つ目の葉の項目を返し、2 つ目の葉の参照番号を「読めなかった参照」として記録する

#### Scenario: 未定義の参照は「読めなかった」と区別する

- **WHEN** `/Kids` の要素の 1 つが、相互参照表に無い番号への参照である
- **THEN** 「読めなかった参照」には入れず、節が無いこととして記録する

### Requirement: SPEC-NORMATIVEPDF-STRUCT-005 同じ参照に 2 度出会ったとき、深さが上限を超えたときは、その先を歩かない

数の木・名前の木を読む関数は、節への同じ参照に 2 度目に出会ったとき、その先を歩かずに記録する（SHALL）。根からの深さが 256 を超えたときも、その先を歩かずに記録する（SHALL）。どちらの場合も、関数は終わり、例外を投げない（SHALL）。

#### Scenario: 子が祖先を指す木で止まる

- **WHEN** 中間の節の `/Kids` に、根への参照が入っている
- **THEN** 関数は終わり、その参照を「2 度目に出会った参照」として記録する

#### Scenario: 2 つの節が同じ葉を指す木で、葉の項目を 1 度だけ返す

- **WHEN** 2 つの中間の節の `/Kids` に、同じ葉への参照が入っている
- **THEN** その葉の項目を 1 度だけ返し、2 度目の参照を記録する

### Requirement: SPEC-NORMATIVEPDF-STRUCT-006 Limits が下の鍵と合わないことを記録し、引くときは Limits に従う

数の木・名前の木を読む関数は、中間の節か葉の `/Limits` が、その下に実際にある最小と最大の鍵（R-7.9.6-15・R-7.9.6-16・Table 37）と合わないとき、その節を記録する（SHALL）。列挙は `/Limits` を使わず、`/Nums`（`/Names`）にある項目をすべて返す（SHALL）。引くときは `/Limits` に従い、鍵が `/Limits` の外にある節は降りない（SHALL）。

#### Scenario: Limits の外に鍵を持つ葉を、列挙では返し、引くときは降りない

- **WHEN** 葉の `/Limits` が `[10 19]` で、`/Nums` に鍵 25 の項目がある
- **THEN** 列挙は鍵 25 の項目を返し、その葉を「`/Limits` が合わない節」として記録する。鍵 25 を引くと「項目が無い」を返し、同じ記録を付ける

### Requirement: SPEC-NORMATIVEPDF-STRUCT-007 鍵の順序が条文に合わないことを記録し、並べ替えない

数の木・名前の木を読む関数は、1 つの `/Nums`（`/Names`）の中で鍵が昇順でないとき、同じ鍵が 2 度あるとき、葉どうしで鍵の範囲が重なるか前後しているとき（R-7.9.6-9・R-7.9.6-13・R-7.9.7-1）、その節を記録する（SHALL）。列挙は、木に入っていた順のまま返し、並べ替えない・重複を除かない（SHALL）。

#### Scenario: 昇順でない葉を、入っていた順のまま返す

- **WHEN** 根が `/Nums [3 a 1 b 2 c]` の数の木を読む
- **THEN** 鍵 3・1・2 の順で 3 項目を返し、根を「鍵が昇順でない節」として記録する

#### Scenario: 葉どうしで範囲が重なる木を記録する

- **WHEN** 1 つ目の葉の鍵が 0〜10、2 つ目の葉の鍵が 5〜20 である
- **THEN** 両方の葉の項目をすべて返し、2 つ目の葉を「範囲が重なる節」として記録する

### Requirement: SPEC-NORMATIVEPDF-STRUCT-008 節の形が Table 36・Table 37 に合わないことを記録し、読めるところまで読む

数の木・名前の木を読む関数は、次の形を見つけたとき、例外を投げずに記録し、読める項目を返す（SHALL）: 節が辞書でない。節が `/Kids` と `/Nums`（`/Names`）の両方を持つ。節がどちらも持たない。根が `/Limits` を持つ。根でない節に `/Limits` が無い。`/Kids` の要素が間接参照でない。`/Kids`・`/Nums`（`/Names`）・`/Limits` が決められた形の配列でない。鍵の型が違う（R-7.9.6-6・R-7.9.6-8・Table 36・Table 37）。`/Kids` と `/Nums`（`/Names`）の両方を持つ節は、両方を読む（SHALL）。記録の種類は、閉じた一覧として型に出す（SHALL）。

#### Scenario: Kids と Nums の両方を持つ根を、両方読んで記録する

- **WHEN** 根が `/Nums [0 a]` と、葉 1 つ（鍵 5）を指す `/Kids` の両方を持つ
- **THEN** 鍵 0 と 5 の 2 項目を返し、根を「`/Kids` と `/Nums` の両方を持つ節」として記録する

#### Scenario: Kids も Names も持たない根は、項目 0 件として記録する

- **WHEN** 根が空の辞書である名前の木を読む
- **THEN** 項目を 0 件返し、根を「どちらも持たない節」として記録する

### Requirement: SPEC-NORMATIVEPDF-STRUCT-009 項目を足すときは、葉を分けずに昇順の位置へ入れ、Limits を根の手前まで直す

`insertIntoNumberTree`・`insertIntoNameTree` は、鍵と値を受け取り、鍵が `/Limits` の範囲に入る葉、無ければ鍵より小さい鍵を持つ最後の葉、それも無ければ最初の葉の `/Nums`（`/Names`）に、昇順を保つ位置で項目を入れる（SHALL）。葉は分けず、節を増やさない（SHALL）。入れた鍵がその葉や祖先の `/Limits` の外にあるときは、その葉から根の手前までの `/Limits` を、新しい最小か最大に直す（SHALL。R-7.9.6-15・R-7.9.6-16）。根には `/Limits` を書かない（SHALL。Table 36・Table 37）。根が `/Nums`（`/Names`）を持つ形なら、根に入れる（SHALL）。文書には書かず、書き換えるオブジェクトの一覧（参照と新しい値）を返す（SHALL）。間接オブジェクトだった節と配列は同じ番号のまま書き換え、根が直接オブジェクトのときは根の新しい値を返す（SHALL）。同じ鍵の項目がすでにあるときは、例外（`NumberTreeError`・`NameTreeError`）を投げる（SHALL）。

#### Scenario: Kids の形の木の末尾に足すと、最後の葉とその祖先だけが変わる

- **WHEN** 葉が 4 つある深さ 2 の数の木（鍵 0〜39）に、鍵 40 の項目を足す
- **THEN** 書き換えの一覧は、最後の葉と、その親の中間の節の 2 つだけで、どちらも `/Limits` の上限が 40 になる。書き換えを当てた木を読むと、項目は 41 件で、記録は 0 件である

#### Scenario: 根が Nums の木に足すと、根だけが変わり Limits は付かない

- **WHEN** 根が `/Nums [0 a 5 c]` の数の木に、鍵 3 の項目を足す
- **THEN** 根の `/Nums` は鍵 0・3・5 の順になり、根に `/Limits` は無い

#### Scenario: すでにある鍵を足すと例外を投げる

- **WHEN** 鍵 5 の項目がある数の木に、鍵 5 の項目を足す
- **THEN** `NumberTreeError` を投げ、書き換えの一覧を返さない

### Requirement: SPEC-NORMATIVEPDF-STRUCT-010 項目を外すときは、空になった葉を Kids から外し、Limits を直す

`removeFromNumberTree`・`removeFromNameTree` は、鍵を受け取り、その項目を葉の `/Nums`（`/Names`）から外す（SHALL）。外した鍵がその葉や祖先の `/Limits` の最小か最大だったときは、根の手前までの `/Limits` を直す（SHALL）。項目が 0 件になった葉は親の `/Kids` から外し、子が 0 個になった中間の節も同じように外す（SHALL。葉は `/Limits` を必ず持ち、項目の無い葉には書ける `/Limits` が無い）。根の `/Kids` が空になったときは、根を `/Kids` を持たず空の `/Nums`（`/Names`）を持つ形にする（SHALL。R-7.9.6-6）。どこからも参照されなくなった節の参照を、結果に入れて返す（SHALL）。木に無い鍵を渡したときは、書き換えの一覧を空で返す（SHALL）。

#### Scenario: 葉の最大の鍵を外すと、その葉と祖先の Limits が直る

- **WHEN** 深さ 2 の数の木で、最後の葉（鍵 30〜39）から鍵 39 を外す
- **THEN** 最後の葉とその親の `/Limits` の上限が 38 になり、書き換えを当てた木を読むと記録は 0 件である

#### Scenario: 葉の最後の 1 項目を外すと、葉が Kids から外れる

- **WHEN** 項目が 1 件だけの葉から、その項目を外す
- **THEN** 親の `/Kids` からその葉への参照が無くなり、その葉の参照を「参照されなくなった節」として返す

#### Scenario: 木に無い鍵を外そうとしても何も変えない

- **WHEN** 木に無い鍵を `removeFromNumberTree` に渡す
- **THEN** 例外を投げず、書き換えの一覧は空である

### Requirement: SPEC-NORMATIVEPDF-STRUCT-011 読んで記録が残った木には書かない

`insertIntoNumberTree`・`insertIntoNameTree`・`removeFromNumberTree`・`removeFromNameTree` は、書き換えを組む前に木の全体を読み、STRUCT-004〜008 の記録が 1 つでもあれば、例外（`NumberTreeError`・`NameTreeError`）を投げ、書き換えの一覧を返さない（SHALL。ISO 32000-2 §6.3.2.1: 書き足した部分は既存の部分と整合していなければならない）。例外は、記録の一覧を持つ（SHALL）。ただし「根が `/Kids` も `/Nums`（`/Names`）も持たない」だけが記録された木は、項目 0 件の木として扱い、足すことができる（SHALL）。

#### Scenario: 読めなかった参照がある木には足さない

- **WHEN** 葉の 1 つが読めない数の木に、項目を足そうとする
- **THEN** `NumberTreeError` を投げ、例外の記録の一覧に「読めなかった参照」が入っている

#### Scenario: Limits が合わない木には足さない

- **WHEN** 葉の `/Limits` が実際の鍵と合わない数の木に、項目を足そうとする
- **THEN** `NumberTreeError` を投げる

#### Scenario: 空の辞書が根の名前の木には足せる

- **WHEN** 根が空の辞書である名前の木に、項目を 1 つ足す
- **THEN** 根は `/Names` に 1 項目を持ち、`/Kids` も `/Limits` も持たない

### Requirement: SPEC-NORMATIVEPDF-STRUCT-012 親ツリーから、ページと MCID、またはオブジェクトの鍵で親の要素を引く

`lookupParentTree` は、構造木の根（ISO 32000-2 §14.7.2 Table 354）の `/ParentTree` を数の木として引く（SHALL。§14.7.5.4）。`/StructParents` の値と MCID を受け取ったときは、その鍵の値である配列の、MCID を 0 始まりの添字とする要素を返す（SHALL。R-14.7.5.4-8・R-14.7.5.4-19）。`/StructParent` の値を受け取ったときは、その鍵の値を返す（SHALL。R-14.7.5.4-6・R-14.7.5.4-16）。結果は、親の要素への参照・「項目が無い」・「値の形が合わない」（配列を期待した鍵の値が配列でない、添字が配列の外、要素が間接参照でない、など）を区別する（SHALL）。値が指す要素を読んで確かめることも、構造木と突き合わせることもしない（SHALL）。構造木の根か `/ParentTree` が無い文書では、「親ツリーに届かなかった」を返す（SHALL）。

#### Scenario: ページの鍵と MCID から親の要素を返す

- **WHEN** 親ツリーの鍵 6 の値が `[1 0 R 2 0 R]` で、`/StructParents` 6 と MCID 1 を渡す
- **THEN** `2 0 R` を返す

#### Scenario: オブジェクトの鍵から親の要素を返す

- **WHEN** 親ツリーの鍵 7 の値が `1 0 R` で、`/StructParent` 7 を渡す
- **THEN** `1 0 R` を返す

#### Scenario: 親ツリーに無い鍵は「項目が無い」を返す

- **WHEN** 親ツリーに無い鍵 29 を `/StructParent` として渡す
- **THEN** 例外を投げず、「項目が無い」を返す

#### Scenario: MCID が配列の外なら「値の形が合わない」を返す

- **WHEN** 親ツリーの鍵 6 の値が要素 2 個の配列で、MCID 5 を渡す
- **THEN** 親の要素を返さず、「値の形が合わない」を返す

### Requirement: SPEC-NORMATIVEPDF-STRUCT-013 親ツリーに足す鍵は ParentTreeNextKey から払い出し、足したら 1 増やす

`addToParentTree` は、足す値を受け取り、鍵を払い出して親ツリーに項目を足し、構造木の根の `/ParentTreeNextKey` を「払い出した鍵 + 1」にした書き換えを、数の木の書き換えと合わせて返す（SHALL。R-14.7.5.4-10・R-14.7.5.4-11）。`/ParentTreeNextKey` が整数で、親ツリーのどの鍵よりも大きいときは、その値を鍵に使う（SHALL。R-14.7.5.4-9）。`/ParentTreeNextKey` が無いとき（Table 354 で Optional）は、親ツリーの最大の鍵 + 1（項目が 0 件なら 0）を鍵に使い、鍵を親ツリーから求めたことを結果に書く（SHALL）。`/ParentTreeNextKey` が整数でないとき、または親ツリーの最大の鍵以下のときは、例外（`ParentTreeError`）を投げ、書き換えの一覧を返さない（SHALL）。`readParentTree` は、この 2 つの形を例外にせず記録する（SHALL）。`/ParentTree` が無い構造木の根に足すときは、根が `/Nums` に 1 項目を持つ数の木を新しく置く書き換えを返す（SHALL）。

#### Scenario: Kids の形の親ツリーに足すと、項目が 1 つ増え ParentTreeNextKey が 1 増える

- **WHEN** 深さ 2 の親ツリー（鍵 0〜39）と `/ParentTreeNextKey 40` を持つ構造木の根に、値を 1 つ足す
- **THEN** 払い出した鍵は 40 で、書き換えを当てた親ツリーの項目は 41 件、`/ParentTreeNextKey` は 41 になる

#### Scenario: ParentTreeNextKey が無いときは最大の鍵の次を使い、そう書いて返す

- **WHEN** 鍵 0〜4 の親ツリーを持ち、`/ParentTreeNextKey` が無い構造木の根に、値を 1 つ足す
- **THEN** 払い出した鍵は 5 で、結果は鍵を親ツリーから求めたことを示し、`/ParentTreeNextKey` は 6 になる

#### Scenario: ParentTreeNextKey が最大の鍵以下なら書かない

- **WHEN** 鍵 0〜9 の親ツリーと `/ParentTreeNextKey 5` を持つ構造木の根に、値を足そうとする
- **THEN** `ParentTreeError` を投げる。同じ根を `readParentTree` で読むと、例外を投げず、この形を記録する

### Requirement: SPEC-NORMATIVEPDF-STRUCT-014 親ツリーから項目を外しても ParentTreeNextKey を減らさない

`removeFromParentTree` は、鍵を受け取り、親ツリーからその項目を外す書き換えを返す（SHALL）。`/ParentTreeNextKey` は変えない（SHALL。R-14.7.5.4-9 は「どの鍵よりも大きい」ことだけを求め、外した鍵の再利用を定めていない）。

#### Scenario: 最大の鍵の項目を外しても ParentTreeNextKey はそのまま

- **WHEN** 鍵 0〜9 の親ツリーと `/ParentTreeNextKey 10` を持つ構造木の根から、鍵 9 の項目を外す
- **THEN** 書き換えの一覧に構造木の根は入らず、`/ParentTreeNextKey` は 10 のままである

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
