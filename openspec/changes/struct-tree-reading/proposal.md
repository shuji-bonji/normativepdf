---
approved: 2026-12-24
pr: 23
implementation: required
targets: [struct]
---

# Proposal

ADR-0011（`docs/adr/0011-struct-reading.md`）の決定 6 の 2 段目です。すでにある文書の構造木（ISO 32000-2 §14.7.2）を下向きに読む部品を、コアの `src/struct/` に 1 つだけ置きます。pdf-reader-mcp#77（`pages` を 1 ページにしても構造木を文書全体まで読む）の段 2 は、この部品を待っています。

## Why

構造木を根から下向きに歩く処理が、PDF family に 3 つあります（上の 2 つは 2026-12-24 に main のコードで確認。3 つ目は ADR-0011 の 2026-12-06 の確認によります）。

| 場所 | 読み方の違い |
| --- | --- |
| pdf-reader-mcp `struct-tree-walker.ts` の `walkStructTree` | `/Pg` の無い要素に、いちばん近い祖先の `/Pg` を当てる。`/S` の無い辞書は要素にせず、その下も読まない。循環は「その枝の祖先」で見張る（2 つの親が共有する要素は 2 回読む）。MCR の `/Stm` を読まない。深さの上限は 200。再帰で歩く |
| pdf-constraints 0.11.0 `src/facts/logical-structure.ts` の `walkStructElements` | 祖先の `/Pg` を当てない。MCR・OBJR 以外の辞書はすべて要素として読む。同じ参照は文書全体で 1 回だけ読む。積んで歩く。暫定で置いたもので、コアの部品ができたら乗り換える前提（pdf-verify-mcp#85） |
| pdf-verify-mcp `pdfua-validator.ts` の `collectStructElems` | 今回は読んでいない |

ADR-0011 は、この読み方をコアに 1 つ置くこと（決定 2）、条文に無い補いをしないこと（決定 1・4・5）、読めなかった参照を区別して返すこと（決定 3）を、2026-12-09 に承認しています。1 段目（数の木・名前の木・親ツリー、STRUCT-001〜016）は 0.11.0・0.12.0 で入り、2 段目は未着手です。

### 測定（2026-12-24、normativepdf 0.14.0・@normativepdf/recover 0.2.2、Node 22、使い捨てのスクリプト、各 1 回）

構造木を根から下向きに 1 回歩き、この提案で読み方の分かれ目になる形を数えました。コーパスは veraPDF-corpus と pdf20examples の 2,913 件（どれも `openDocument` で開けた）、S1000D Issue 4.2 は 3,547 ページ・46.8 MB の 1 件です。

| 数えたもの | コーパス 2,913 件 | S1000D Issue 4.2 |
| --- | ---: | ---: |
| 構造木の根を持つ文書 | 591 | 1 |
| 構造要素 | 3,553（1 文書の最大 374） | 202,559 |
| 深さの最大（根の直下を 0） | 7 | 11 |
| 整数の MCID | 2,113 | 121,903 |
| MCR | 7（4 文書） | 473 |
| そのうち `/Stm` を持つ MCR | 4（2 文書。`PDF_UA-1/7.20 XObjects/7.20-t02-fail-a.pdf`・`-pass-a.pdf`） | 0 |
| OBJR | 140（84 文書） | 9,406 |
| 読めなかった参照 | 0 | 0 |
| 2 度目に出会った要素の参照（循環・共有） | 0 | 0 |
| `/Type` が `StructElem` でない要素 | 0 | 0 |
| `/S` の無い要素 | 0 | 0 |
| `/P` の無い要素、`/P` が来た親と違う要素 | 0・0 | 0・0 |
| 直接オブジェクトの要素 | 0 | 0 |
| 整数でも辞書でもない `/K` の項目、根の `/K` の要素でない項目 | 0・0 | 0・0 |
| MCID を持つのに `/Pg` の無い要素 | 0 | 0 |
| 自分にも要素にも `/Pg` の無い MCR | 0 | 0 |
| 祖先の `/Pg` を当てると、ページが決まる内容項目 | 0 | 0 |
| 間接参照でない `/Pg`、未定義のオブジェクトを指す `/Pg` | 0・0 | 0・0 |
| `/MCID` が整数でない MCR、`/Obj` が間接参照でない OBJR | 0・0 | 0・0 |

- **3 つの歩き方の違いが結果に出る文書は、コーパスにも S1000D Issue 4.2 にも 0 件です。** 祖先の `/Pg`、`/S` の無い要素、共有された要素、深さ 200 超のどれも現れません。ADR-0011 が「測っていない」としていた 4 点（読めない参照の件数、`/Pg` の無い MCID の件数、祖先の `/Pg` に頼る文書の件数、`/Stm` を持つ MCR の件数）は、上の表で埋まります。
- そのため、STRUCT-020・021 の検出が働くことは、手で組んだ検体でしか示せません（1 段目と同じ事情です）。
- S1000D Issue 4.2 を歩く時間は 0.78 秒でした（文書を開くのは別に 0.22 秒。本人の Mac の上の Linux VM）。`/Alt`・`/ActualText`・属性を読まない歩きの値で、pdf-reader-mcp#77 に記録された `walkStructTree` の 2.4 秒（0.29.0、別の機械）とは条件が違います。
- 文書の作りが条文に合わない形で、分かっているものが 1 つあります。S1000D Issue 4.2 では、同じページの同じ MCID を 2 つ以上の構造要素が `/K` に持つ内容項目が 3,028 個あります（pdf-constraints の CT-STRUCT-7 で確認、2026-12-24）。親ツリーはそのうち 1 つの要素だけを指します。下向きに読むこの部品は、どちらの要素にもその MCID を持たせて返します（書いてあるとおり）。親ツリーから上向きに読むと、親ツリーが指さない要素は見つかりません。

## What Changes

`src/struct/struct-tree-reading.ts` を足します。文書の型は受け取らず、1 段目と同じ `TreeResolver`（例外を投げうる `resolve`）を受け取ります。

| 公開する関数（名前は案） | すること | 条文 |
| --- | --- | --- |
| `readStructTree(reader, structTreeRoot)` | 根の `/K` から深さ優先で 1 回歩き、構造要素を出会った順の 1 本の並びで返す。条文に合わない形は、補わずに記録して返す | §14.7.2 Table 354・355、§14.7.5.2 Table 357、§14.7.5.3 Table 358、§14.8.2.5.1 |
| `indexStructTreePages(tree)` | 読んだ結果から、要素ごとの「子孫が載るページ」と、ページごとの「そのページの内容項目を持つ要素」を作る。`resolve` を呼ばない | 同上（新しく読むものは無い） |

### 返すもの

```ts
interface StructTreeReading {
  reached: boolean;                       // 構造木の根の辞書を読めたか
  elements: readonly StructElementNode[]; // 深さ優先で出会った順
  anomalies: readonly StructTreeAnomaly[];
}
interface StructElementNode {
  index: number;                 // elements の中の番号
  ref: CosRef | null;            // 直接オブジェクトなら null
  parent: number | null;         // 親の番号。根の直下なら null
  depth: number;
  end: number;                   // 子孫は elements[index + 1 .. end - 1]
  dict: CosDict;                 // 要素の辞書。/Alt・/ActualText・/Lang・/A・/C は呼び出し側がここから読む
  structureType: string | null;  // /S
  page: CosRef | null;           // 要素自身の /Pg。祖先のものは入れない
  kids: readonly StructKid[];    // /K の順
}
type StructKid =
  | { kind: 'element'; index: number }
  | { kind: 'mcid'; mcid: number | null; page: CosRef | null; pageFrom: 'mcr' | 'element' | null; stream: CosObject | null; mcr: CosDict | null }
  | { kind: 'object'; object: CosObject | null; page: CosRef | null; pageFrom: 'objr' | 'element' | null; objr: CosDict };
```

- 並びが 1 本で、各要素が `parent` と `end` を持つので、木に組み直すことも、ある要素の子孫だけを見ることも、`resolve` なしでできます。
- `/Alt`・`/ActualText`・`/Lang`・属性は解きません（ADR-0011 決定 2）。要素の辞書をそのまま渡すので、pdf-reader-mcp は今の読み方（鍵が導けなかった文書では文字列を返さない、など）を自分の側に残せます。
- 記録の種類は、読めなかった参照・2 度目の参照・深さの超過（STRUCT-020）と、表に合わない形 7 つ（STRUCT-021）、MCID があるのに `/Pg` が無い（STRUCT-019）です。一覧は 1 段目の `TREE_ANOMALY_KINDS` と同じく、閉じた定数として公開します。

### 変わる振る舞い

- 公開 API に、上の 2 つの関数と、結果・記録の型が増えます。

### 変わらない振る舞い

- すでにある公開 API（`StructTreeBuilder`・`readParentTree`・`readPageTree` ほか）の振る舞い。
- `parsePdf`・`save`・`appendUpdate` が読むもの・書くバイト列、コーパスの門番の結果、`dependencies: 0`。

### 対象外

- `/Alt`・`/ActualText`・`/Lang`・属性の解き方、読んだ結果の取り置き、PDF/UA の判定（ADR-0011 決定 2）
- 親ツリーと構造木の突き合わせ（判定なので pdf-verify-mcp。pdf-constraints の CT-STRUCT-7 が持つ）
- `/P` が、下向きに来た親を指しているかの確認（これも突き合わせ）
- 親ツリーから上向きに 1 ページ分だけを読むこと（下の「人が判断すること」6）
- pdf-reader-mcp・pdf-constraints・pdf-verify-mcp・pdf-spec-mcp の乗り換え（各リポジトリの変更として別に出す）

## 使う側が 2 つあることの確認

| 使う側が要るもの | この部品が返すもの |
| --- | --- |
| pdf-constraints: 歩いた要素の数、読めなかった数 | `elements.length`、記録の「読めなかった参照」 |
| pdf-constraints CT-STRUCT-5・6: MCID を持つのに `/Pg` の無い要素、どこにも `/Pg` の無い MCR | `kids` の `page`・`pageFrom` と、要素の `page` |
| pdf-constraints CT-STRUCT-7: 内容項目ごとに、要素の参照・内容ストリーム（`/Stm` か、ページ）・MCID | 要素の `ref`、項目の `stream`・`page`・`mcid` |
| pdf-reader-mcp: 役割、`/ActualText`・`/Alt`・`/Lang`、属性の `/BBox`、内容の参照（ページのオブジェクト番号と MCID）、子 | `structureType`、`dict`、`kids`。木への組み直しは `parent` で行う |
| pdf-reader-mcp: 入れ物の要素の `pages`（子孫が載る全ページ） | `indexStructTreePages` の要素ごとのページ |
| pdf-reader-mcp の今の応答を保つための、祖先の `/Pg` | 返さない。`page` が null の項目に、pdf-reader-mcp が `parent` を辿って当てる（ADR-0011 決定 5） |

pdf-constraints は 1 点だけ今と変わります。今は `/Pg` が「未定義のオブジェクトへの参照」のとき `/Pg` が無いと数えますが、この部品は `/Pg` を解かず、間接参照ならページとして返します。pdf-constraints が今の数え方を保つには、`dict` から自分で解きます。この形は、コーパスにも S1000D Issue 4.2 にも 0 件です。

## 公開 API

`src/index.ts` の export が増えます（関数 2、定数 1、型）。削るものと変えるものはありません。版は **0.15.0（minor）** を案とします。

## 受入テスト

| 面 | 何で確かめるか |
| --- | --- |
| 条文 | `tests/struct-tree-reading.test.ts`。STRUCT-017〜022 の Scenario を 1 つずつ。検体は `tests/helpers/` に手で組む。実装の前に落ちることを確かめる |
| コーパス | 上の測定を、実装した `readStructTree` でやり直し、要素・内容項目・記録の件数が上の表と一致すること |
| S1000D Issue 4.2 | 要素 202,559、整数の MCID 121,903、MCR 473、OBJR 9,406、記録 0 件。所要時間とメモリーを record.md に書く（ファイルはリポジトリに入れない） |
| 独立した実装 | 要素の数を、pikepdf（qpdf）で構造木を歩いて数えた値と比べる（GUARDS T-2） |
| コア | `npm test`、`corpus:survey`・`roundtrip:survey` が変更の前と同じ、`dependencies: 0` |

pdf-reader-mcp のゴールデン（ADR-0011 の受入 2）は、pdf-reader-mcp の乗り換えの変更で確かめます。

## 仕様の確認

pdf-spec-mcp 0.15.0（`iso32000-2`）で、2026-12-24 に `get_requirements` で次の節を読みました。

| 節 | 確かめたこと |
| --- | --- |
| §14.7.2（R-14.7.2-1〜36、Table 354・355） | 根の `/K` の子は構造要素（R-14.7.2-3）。要素の `/Type` は任意で、あれば `StructElem`（R-14.7.2-19）。`/P` は必須で間接参照（R-14.7.2-21）。`/Pg` は、`/K` が整数か整数を含む配列のとき必須で、間接参照（R-14.7.2-23）。`/K` は 4 つの形か、その配列（R-14.7.2-24）。`/Type` の無い辞書は構造要素とみなす（R-14.7.2-26） |
| §14.7.5.1〜§14.7.5.3（Table 357・358） | MCR の `/Pg` は、それを持つ要素の `/Pg` より優先し、要素に無ければ必須（R-14.7.5.2-19）。`/Stm` が無ければ、内容は `/Pg` のページの内容ストリームにある（R-14.7.5.2-22）。OBJR の `/Pg` も要素の `/Pg` より優先する（R-14.7.5.3-4）。`/Obj` は必須で間接参照（R-14.7.5.3-5） |
| §14.7.5.4（R-14.7.5.4-1〜21） | 親ツリーの値と引き方（1 段目で確認済みの内容と同じ） |
| §14.8.2.5（R-14.8.2.5.1-2） | 論理的な内容の順は、構造木の深さ優先の走査で定まる |

条文に無かったこと（上の節の範囲で）:

- 祖先の構造要素の `/Pg` を、子の構造要素に引き継ぐ決まり（ADR-0011 と、2026-12-24 の pdf-verify-mcp#85 での確認と同じ結論です）
- `/Type` が `StructElem`・`MCR`・`OBJR` のどれでもない辞書が `/K` にあるとき、読む側がどう扱うか
- 1 つの構造要素を 2 つの親が `/K` に持つとき、読む側がどう扱うか（`/P` は 1 つしか書けないので、条文どおりの形ではありません）

読んでいない節: §14.7.3（構造型）・§14.7.4（名前空間）・§14.7.6（属性）。この部品はどれも解かないので、今回は読んでいません。

## 人が判断すること

### 1. 関数の名前と、返す形

`readStructTree`・`indexStructTreePages`、結果は上の「返すもの」の形（木ではなく、深さ優先の 1 本の並び）を案とします。20 万要素の文書で再帰を使わずに済み、子孫の範囲が `index`〜`end` で決まります。

別の案: 要素が `children` を直接持つ木で返す（pdf-reader-mcp の今の `StructElement` に近い形）。

### 2. 2 つの親が共有する要素は、1 度だけ読む

ADR-0011 決定 4（「参照に 2 度目に出会ったら、その先を歩かず、記録する」）のとおりです（STRUCT-020）。pdf-reader-mcp の今の歩き方は、共有された要素を親ごとに 1 回ずつ読みます。そういう文書では、乗り換えの後に pdf-reader-mcp の応答が変わります。コーパスと S1000D Issue 4.2 には 0 件です。

### 3. `/Type` が `StructElem` でない辞書・`/S` の無い辞書は、要素として読み、記録する

STRUCT-021 の案です。pdf-constraints の今の読み方と同じです。pdf-reader-mcp は今、`/S` の無い辞書とその下を読みません。pdf-reader-mcp が今の応答を保つには、`structureType` が null の要素とその子孫（`index`〜`end`）を自分の側で外します。

別の案: `/S` の無い辞書は要素にせず、その下も読まない（pdf-reader-mcp の今の読み方をコアに入れる）。条文は `/Type` の無い辞書を構造要素とみなすと定めている（R-14.7.2-26）ので、おすすめしません。

### 4. 子孫のページは、歩きとは別の関数で作る

ADR-0011 決定 2 は「子孫が載るページの集合を、歩きながら下から集める」です。この提案は、歩いた結果から作る別の関数（`indexStructTreePages`）にしています。pdf-constraints は要らず、作らない呼び出しでは時間もメモリーも使いません。返す内容は決定 2 と同じです。ADR の文面は、実装 PR で直します。

### 5. 深さの上限は 256

1 段目の `MAX_TREE_DEPTH`（数の木・ページツリーと同じ値）を使います。pdf-reader-mcp の今の上限は 200 です。コーパスの最大は 7、S1000D Issue 4.2 は 11 です。

### 6. 親ツリーから上向きに 1 ページ分だけを読む関数は、この変更に入れない

pdf-reader-mcp#77 の目標（1 ページの指定で、文書全体を歩かない）に直接効くのは、上向きの読みです。ただし、次の 2 つの理由で、この変更には入れていません。

- 上向きに読んだ結果は、下向きに読んだ結果と同じとは限りません（S1000D Issue 4.2 の 3,028 個）。どちらを返すかは pdf-reader-mcp の応答の仕様で、#77 の段 3 で決めることです。
- 材料はすでにあります。1 段目の `lookupParentTree` がページと MCID から親の要素の参照を返し、その先は `/P` を辿るだけです。

この変更の後、pdf-reader-mcp の段 2（この部品に乗り換え、読んだ結果をファイル単位で取り置く。応答は変えない）を、pdf-reader-mcp の変更として出します。取り置きがあれば、同じ文書への 2 回目からの呼び出しは構造木を歩きません。1 回目の呼び出しを速くするのは段 3 です。

### 7. 版

0.15.0（minor）。
