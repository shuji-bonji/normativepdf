---
approved: 2026-12-09
pr: 12
implementation: required
targets: [struct]
---

# Proposal

ADR-0011（`docs/adr/0011-struct-reading.md`）の決定 6 の 1 段目です。数の木（ISO 32000-2 §7.9.7）・名前の木（§7.9.6）・親ツリー（§14.7.5.4）の読み書きを、コアの `src/struct/` に 1 つだけ置きます。構造木の読みのモデル（2 段目）は、この変更に入れません。

## Why

PDF family の中で、数の木と名前の木を読む処理が別々に書かれていて、読み方が食い違っています。

| 場所 | 読み方 |
| --- | --- |
| pdf-writer-mcp `struct-annot.ts`（足す）・`struct-detach.ts`（外す） | 数の木を、根の `/Nums` しか読まない |
| pdf-writer-mcp `struct-dest.ts` | 数の木を、`/Kids` を辿って読む |
| pdf-writer-mcp `attachment-cos.ts` | 名前の木を、根の `/Names` しか読まない。鍵を、文字として解いた後の JavaScript の文字列の順で並べる |
| pdf-writer-mcp `named-links.ts`、pdf-reader-mcp `catalog-service.ts`・`named-destinations.ts` | 名前の木を、`/Kids` を辿って読む |

根の `/Nums` しか読まない処理は、親ツリーが `/Kids` の形の文書で、項目を足すたびに親ツリーを 1 項目の木に置き換えます（pdf-writer-mcp#41）。S1000D Issue 4.2 に `add_annotation` を 1 回かけると、親ツリーの項目は 12,895 件から 1 件になり、warnings は出ません（ADR-0011「2026-12-09 に分かったこと」）。

コアは、書く側（`StructTreeBuilder`。新しく作る文書の親ツリーを、根の `/Nums` に組む）と、読む側の前例（`src/doc/page-tree.ts` の `readPageTree`）を持っていますが、すでにある数の木・名前の木を読む部品と、項目を足す・外す部品を持っていません。

### 測定（2026-12-09、normativepdf 0.10.2 の dist、Node 22.23.5、使い捨てのスクリプト）

コーパス 2,917 件（pdf20examples 7・veraPDF-corpus 2,907・作業用 3）と S1000D Issue 4.2 で、カタログから届く数の木と名前の木をすべて歩いて数えました。読めなかったファイルは 15 件です（`parsePdf` が例外）。

| 木 | 持つ文書 | 根が `/Kids` の形 | 根が直接オブジェクト |
| --- | ---: | ---: | ---: |
| `/ParentTree`（数の木） | 591 | 0 | 0 |
| `/PageLabels`（数の木） | 2 | 0 | 0 |
| `/IDTree`（名前の木） | 98 | 1 | 0 |
| `/Names` の `/EmbeddedFiles` | 54 | 1 | 2 |
| `/Names` の `/Dests` | 8 | 1 | 0 |
| `/Names` の `/JavaScript`・`/AP`・`/AlternatePresentations` | 11・11・1 | 0 | 0 |

- **コーパスに、親ツリーが `/Kids` の形の文書は 0 件です。** 591 件の親ツリーは、項目が最大でも 30 件です。pdf-writer-mcp#41 の形は、コーパスの回帰では一度も通りません。S1000D Issue 4.2 の親ツリーは、節 429（葉 416）・深さ 2・項目 12,895・鍵 0〜13325 で、pikepdf で数えた値（ADR-0011）と一致しました。
- **`/Kids` の形の名前の木を持つ文書は 1 件です**（`veraPDF-corpus/Isartor test files/doc/Isartor test suite manual.pdf`。`/EmbeddedFiles` は根 → 葉 1 つ → 1 項目、`/Dests` は 62 項目、`/IDTree` は 4 項目）。ADR-0011 が「まだ無い」としていた、`/EmbeddedFiles` が `/Kids` の形の検体になります。
- **ADR-0011 の決定 4 の形は、コーパスにも S1000D Issue 4.2 にも 0 件です**（読めなかった参照、2 度目に出会った参照、深さの超過、`/Limits` の食い違い、昇順でない鍵、範囲の重なり）。
- **条文に合わない形で見つかったのは 1 種類だけです。** 根が `/Kids` も `/Names` も持たない名前の木が 9 件（`/EmbeddedFiles` 6 件、`/IDTree` 3 件。R-7.9.6-6 に反する）。
- **`/ParentTreeNextKey` は、構造木の根を持つ 591 件のうち 152 件に無く、439 件にあります。** ある 439 件はすべて、親ツリーの最大の鍵より大きい整数でした。S1000D Issue 4.2 は 13326 です。
- 根の `/Nums` が空の配列である親ツリーが 22 件あります。Table 37 は項目の数の下限を定めていないので、記録の対象にしていません。

## What Changes

`src/struct/` に 3 つのファイルを足します。どれも文書の型を受け取らず、参照を値に解く関数（`resolve`）を受け取ります（`PageTreeReader` と同じ作り）。`parsePdf` が返す文書、`PdfDocumentEditor`、`@normativepdf/recover` が開いた文書の、どれでも渡せます。

| ファイル | 公開する関数（名前は案） | 条文 |
| --- | --- | --- |
| `number-tree.ts` | `readNumberTree`・`lookupNumberTree`・`insertIntoNumberTree`・`removeFromNumberTree`、例外 `NumberTreeError` | §7.9.7 Table 37 |
| `name-tree.ts` | `readNameTree`・`lookupNameTree`・`insertIntoNameTree`・`removeFromNameTree`、例外 `NameTreeError` | §7.9.6 Table 36 |
| `parent-tree.ts` | `readParentTree`・`lookupParentTree`・`addToParentTree`・`removeFromParentTree`、例外 `ParentTreeError` | §14.7.5.4、§14.7.2 Table 354 |

数の木と名前の木は、同じ歩き方の実装を 1 つ持ち、鍵の型と比べ方だけを差し替えます（ADR-0011 承認 2）。

### 読む側

- 列挙（`read…`）は、`/Kids` を根から葉まで辿り、項目を木に入っていた順で返します。値は間接参照のまま返します。節の数・葉の数・深さ・項目の数・最小と最大の鍵を一緒に返します（pdf-reader-mcp#87 の観測の材料）。
- 引く（`lookup…`）は、`/Limits` に従って降り、鍵が範囲に入らない節は読みません。
- 条文に合わない形は、例外にせず、結果の記録の一覧に入れて返します（STRUCT-004〜008）。並べ替え・重複の除去・`/Limits` の読み替えはしません。
- 親ツリーは、`/StructParents` の値と MCID、または `/StructParent` の値から、親の要素への参照を返します。値が指す要素は読みません。構造木との突き合わせもしません（判定なので pdf-verify-mcp#44 の仕事）。

### 書く側

- 書く関数は文書に書きません。**書き換えるオブジェクトの一覧（参照と新しい値）を返し、`editor.set` で当てるのは呼び出し側です。** コアは文書の型を知らないままで、テストは一覧を見るだけで書けます。
- 足すときは、葉を分けず、昇順の位置に入れ、`/Limits` を根の手前まで直します。外すときは、空になった葉を `/Kids` から外します。
- 書く前に木の全体を読み、記録が 1 つでもあれば例外を投げて書きません（下の「人が判断すること」1）。
- 親ツリーに足すときの鍵は、`/ParentTreeNextKey` から払い出します（下の「人が判断すること」2）。

### 変わる振る舞い

- 公開 API に、上の表の関数・型・例外が増えます。

### 変わらない振る舞い

- すでにある公開 API（`StructTreeBuilder`・`readPageTree`・`PdfDocumentEditor` ほか）の振る舞い。`StructTreeBuilder` が新しい文書に組む親ツリーは、今までどおり根の `/Nums` です。
- `parsePdf`・`save`・`appendUpdate` が読むもの・書くバイト列。コーパスの門番（`corpus:survey` 2886/2907、`roundtrip:survey`）の結果。
- `dependencies` は 0 のままです。

### 対象外

- 構造木の走査、`/Alt`・`/ActualText`・`/Lang` の文字の解き方、取り置き（ADR-0011 の 2 段目）
- 親ツリーと構造木の突き合わせ、`/StructParents`・`/StructParent` を持つオブジェクトの鍵が親ツリーにあるかの検査（pdf-verify-mcp#44）
- 名前の木の鍵を文字として解くこと・文字から鍵のバイト列を作ること（`src/text/` と呼び出し側の仕事）
- 葉を分けて木の釣り合いを取ること
- pdf-writer-mcp・pdf-reader-mcp・pdf-verify-mcp の乗り換え（各リポジトリの変更として別に出す。pdf-writer-mcp#41 はそこで閉じる）
- `src/struct/struct-tree.ts`（`StructTreeBuilder`）の既存のテストへの仕様 ID の付与（初版起こしは別に行う）

## Capabilities

- `struct`（新設。ADDED: 001〜014）

`openspec/specs/struct/` はまだ無いので、この変更で初版を起こします。起こす範囲は、この変更で足す 3 つのファイルだけです。`tests/struct-tree.test.ts`（`StructTreeBuilder` の 13 件）には仕様 ID を付けず、Purpose に「まだ起こしていない」と書きます（`doc` の初版と同じ扱い）。

## 公開 API

`src/index.ts` の export が増えます（関数 12、例外 3、結果と記録の型）。削るものと変えるものはありません。版は **0.11.0（minor）** を案とします。

## 受入テスト

| 面 | 何で確かめるか |
| --- | --- |
| 条文 | `tests/number-tree.test.ts`・`tests/name-tree.test.ts`・`tests/parent-tree.test.ts`。STRUCT-001〜014 の Scenario を 1 つずつ。検体は `tests/helpers/` に手で組む（STRUCT-004〜008 の形はコーパスに 0 件なので、検出が働くことはここでしか示せない）。どれも、実装の前に落ちることを確かめる |
| コーパス（読む側） | 上の測定を、実装した `readNumberTree`・`readNameTree`・`readParentTree` でやり直し、木の数・項目の数・記録の件数が、この提案の表と一致すること |
| 独立した実装（書く側） | 書き換えを当てて保存したファイルを、qpdf の数の木・名前の木の読み手（pikepdf の `NumberTree`・`NameTree`）で列挙し、項目の数と鍵の並びが期待どおりであること。`qpdf --check` が通ること（GUARDS T-2） |
| S1000D Issue 4.2（pdf-writer-mcp#41 の形） | `addToParentTree` を当てて保存し、親ツリーの項目が 12,895 → 12,896、節が 429 のまま、`/ParentTreeNextKey` が 13326 → 13327、書き換えたオブジェクトが最後の葉・その親・構造木の根の 3 つであること（葉の `/Nums` と `/Limits` が直接の配列である場合。間接オブジェクトなら、その配列のオブジェクトが代わりに入る）。ファイルは 46.8 MB でリポジトリに入れないので、手元で測って record.md に書く |
| `/EmbeddedFiles` が `/Kids` の形（Isartor test suite manual.pdf） | `insertIntoNameTree` で 1 項目足して保存し、元の 1 項目が残り、項目が 2 件、根が `/Kids` だけを持つこと |
| コア | `npm test`、`corpus:survey`・`roundtrip:survey` が変更の前と同じ、`dependencies: 0` |

veraPDF の合否は受入に使いません（ADR-0011: S1000D Issue 4.2 は入力も出力も PDF/UA-1 に不適合で、違反した規則の数は親ツリーが壊れた出力のほうが少ない）。

## 仕様の確認

pdf-spec-mcp（`iso32000-2`）で、2026-12-09 に次の節の原文を読みました。

| 節 | 確かめたこと |
| --- | --- |
| §7.9.6 Name trees（Table 36、R-7.9.6-1〜21） | 根は `/Kids` か `/Names` のどちらか 1 つ（R-7.9.6-6）。`/Kids` は間接参照の配列。`/Limits` は中間の節と葉に必須で、根には置けない。鍵は昇順（R-7.9.6-9）、前方一致なら短いほうが先（R-7.9.6-10）、等しいかどうかはバイトごとに比べる（R-7.9.6-12）。節どうしで鍵の範囲は重ならない（R-7.9.6-13） |
| §7.9.7 Number trees（Table 37、R-7.9.7-1〜7） | 名前の木と同じで、鍵が整数・数の昇順、項目の配列の名前が `/Nums` |
| §14.7.5.4（Table 359、R-14.7.5.4-1〜21） | 親ツリーの値は、オブジェクトなら親の要素への間接参照、内容ストリームなら MCID を 0 始まりの添字とする配列。`/ParentTreeNextKey` はどの鍵よりも大きい整数で、足すときの鍵に使い、足したら増やす |
| §14.7.2 Table 354 | `/ParentTree` は「内容項目を持つ構造要素があれば必須」。**`/ParentTreeNextKey` は Optional** |
| §7.7.4 Table 32 | 名前の木を置く場所（`Dests`・`AP`・`JavaScript`・`Pages`・`Templates`・`IDS`・`URLS`・`EmbeddedFiles`・`AlternatePresentations`・`Renditions`） |

条文に無かったこと:

- **「lexical order」そのものを定義した文は §7.9.6 にありません。** あるのは、前方一致なら短いほうが先（R-7.9.6-10）と、等しいかどうかはバイトごと（R-7.9.6-12）と、「どの符号化でも、一貫していればよい」（R-7.9.6-11）です。この提案は、これらを「バイト列の辞書式順」と読みます（STRUCT-003）。
- **葉に入れてよい項目の数の上限、`/Kids` の数の上限、木の釣り合いを求める文はありません**（§7.9.6・§7.9.7 の範囲）。
- **`/ParentTreeNextKey` が無い文書で、足す項目の鍵をどう決めるかを定めた文はありません。** R-14.7.5.4-10 は「`/ParentTreeNextKey` の今の値を鍵に使う」とだけ定めています。
- 項目が 0 件の木（空の `/Nums`）を認めるかどうかを定めた文はありません。

## 人が判断すること

引き継ぎ文書が「提案の中で案を示す」とした 6 点と、書いていて出てきた 4 点です。

### 1. 書く側が拒否する条件（ADR-0011 の決定 4 より広げる案）

ADR-0011 の決定 4 は「読めなかった参照が 1 つでもあれば書かない」です。この提案は、**読んで記録が 1 つでも残った木には書かない**、に広げています（STRUCT-011）。

- 鍵が昇順でない木・`/Limits` が合わない木では、「昇順の位置」が決まらず、足した項目を `/Limits` に従って引けないことがあります。§6.3.2.1（書き足した部分は既存の部分と整合する）を満たせません。
- 測定では、コーパスと S1000D Issue 4.2 に、この条件で新しく拒否される木は 0 件です（下の例外を除く）。
- 例外を 1 つ置きます。**根が `/Kids` も `/Names` も持たない木（コーパスに 9 件）は、項目 0 件の木として扱い、足せます。** 今の pdf-writer-mcp の `attach_file` は、コードを読んだ限りでは、この形の辞書に `/Names` を足して書けます（検体では測っていません）。拒否にすると、`/EmbeddedFiles` がこの形の 6 件で書けなくなります。足した後の木は条文どおりの形になります。

別の案: ADR のとおり「読めなかった参照」だけで拒否し、ほかの形の木には書く。

### 2. `/ParentTreeNextKey` が無い・小さい文書で、足す鍵をどう決めるか

| `/ParentTreeNextKey` | 案 | 理由 |
| --- | --- | --- |
| どの鍵よりも大きい整数 | その値を使い、1 増やす | R-14.7.5.4-10・-11 |
| 無い | 親ツリーの最大の鍵 + 1 を使い、「親ツリーから求めた」と結果に書く。足した後は `/ParentTreeNextKey` を書く | Table 354 で Optional なので、無いのは条文どおりの形。コーパスの 591 件のうち 152 件に無い。拒否すると 4 分の 1 で書けなくなる |
| 整数でない・最大の鍵以下 | 例外を投げて書かない | R-14.7.5.4-9 に反する形。その値を使えばすでにある鍵と重なり、最大の鍵から求め直すのは、条文に反する形の補いになる（ADR-0011 方針 2）。コーパスに 0 件 |

`/ParentTreeNextKey` が無い場合の限界が 1 つあります。親ツリーの最大の鍵より大きい `/StructParent`・`/StructParents` を持つのに親ツリーに項目が無いオブジェクトがあると、払い出した鍵がその値と重なります。これを避けるには全ページと全注釈を調べる必要があり、コアの数の木の部品ではできません。pdf-verify-mcp#44 の検査の対象です。

### 3. 名前の木の鍵の比べ方

バイト列の符号なしの辞書式順（STRUCT-003）。文字として解いた後の順ではありません。pdf-writer-mcp の `attachment-cos.ts` は今、解いた後の JavaScript の文字列の順で並べているので、UTF-16BE の鍵と PDFDocEncoding の鍵が混ざる木では、乗り換えの後に並びが変わります。

### 4. 関数の名前と形

上の表の名前（`read…`・`lookup…`・`insertInto…`・`removeFrom…`）。`readPageTree` に合わせて、動詞 + 木の名前にしました。

**参照を解く関数の受け取り方は、ADR-0011 の決定 3 の文面と 1 点違います。** 決定 3 は「解く関数は、読めた値・無い・読めなかった、の 3 つを区別して返す形にする」です。この提案は、**例外を投げうる普通の `resolve(value): Promise<CosObject>` を受け取り、3 つの区別はコアの中で付けます**（例外 → 読めなかった、null → 無い）。`PdfDocument.resolve`・`PdfDocumentEditor.resolve` をそのまま渡せて、呼び出し側が毎回包む必要がありません。結果として区別される 3 つは決定 3 と同じです。

別の案: 決定 3 の文面どおり、3 つを区別して返す関数を呼び出し側が作って渡す。

### 5. capability の名前

`struct`（ADR-0011 承認 1 の `src/struct/` に合わせる）。数の木と名前の木は §7.9 の共通のデータ構造で、名前の木は `/Dests` や `/EmbeddedFiles` にも使うので、「論理構造の層」という名前とは少しずれます。Purpose にそのことを書きます。

別の案: 数の木と名前の木を `doc`（`page-tree.ts` の隣）に置き、親ツリーだけを `struct` に置く。capability の一覧（11 層）は増やさずに済みますが、ADR-0011 の文面を直す必要があります。

### 6. change の分け方

1 本（この `number-name-parent-tree`）。3 つの部品は 1 つの歩き方を共有し、親ツリーは数の木の上に乗るので、分けると 1 本目だけでは受入（S1000D Issue 4.2）を測れません。PR も 1 本（提案 → 承認 → 実装 → archive）を案とします。

### 7. `openspec/config.yaml` の context との食い違い

`config.yaml` の context に「条文に反する入力は受け取らずに例外を投げる（回復は @normativepdf/recover の仕事）」とあります。この変更の読む側は、条文に反する木を例外にせず、記録して返します（ADR-0011 方針 1・3、ADR-0007 §6「読みは寛容、書きは厳格」。`readPageTree` も同じ）。補いはしないので ADR-0010 の線は越えませんが、context の一文とは合いません。案: context の文を「条文に反する入力には書かない。読む側は補わずに記録して返す」に直す（`chore/` の PR で別に行う）。

### 8. すでにある鍵に足そうとしたとき

例外を投げる案です（STRUCT-009）。値を置き換える関数は、この変更に入れません。`attach_file` で同じ名前のファイルを足したときにどうするか（今は同じ鍵が 2 つ並ぶ）は、pdf-writer-mcp の乗り換えで決めます。

### 9. ADR-0011 のファイルの扱い

`docs/adr/0011-struct-reading.md` は未追跡で、状態は Proposed です。この変更の PR に入れるか、先に `docs/` の PR で入れるか、状態を Accepted にするかを決めてください。実装 PR の `pr-scope` は `docs/` の変更を通すはずですが、確かめていません。

### 10. 版

0.11.0（minor）。
