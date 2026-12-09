---
approved: 2026-12-06
pr: 13
implementation: required
targets: [struct]
---

# Proposal

名前の木（ISO 32000-2 §7.9.6）の 4 つの関数に、鍵の順の比べ方を渡せるようにします。既定はバイト列の順のままです。あわせて、鍵をテキスト文字列として解いた順の比べ方を 1 つ用意します。

## Why

0.11.0 の名前の木は、鍵をバイト列の順で比べます（STRUCT-003）。調べた範囲のほかの実装は、鍵を文字として解いてから比べます。

| 実装 | 鍵の比べ方 | 確かめ方 |
| --- | --- | --- |
| normativepdf 0.11.0 | 文字列オブジェクトのバイト列の順 | 実装 |
| qpdf 11.9.0 | Unicode に解いた後の順 | pikepdf 10.16.0 で実測 |
| PDFium（main） | Unicode に解いた後の順。`/Limits` も解いてから比べる。葉の中は、探している名前より大きい鍵に当たると打ち切る | `core/fpdfdoc/cpdf_nametree.cpp` を読んだ |
| pdf-writer-mcp 0.32.0 の `attach_file` | 解いた後の JavaScript の文字列の順 | 実装と実測 |
| Acrobat・pdf.js | 確かめていない | — |

条文（§7.9.6）が定めているのは、等しいかどうかはバイトごと（R-7.9.6-12）、前方一致なら短いほうが先（R-7.9.6-10）、符号化は一貫していればよい（R-7.9.6-11）です。「lexical order」の定義はありません。

鍵の符号化が木の中でそろっていれば、どの順も一致します。食い違うのは符号化の混ざった木で、`attach_file` で実際に作れます（2026-12-10 に測った。pdf-writer-mcp 0.32.0、normativepdf 0.11.0）。

- `invoice.xml`、`2026請求書.pdf` の順に添付すると、`/Names` は `2026請求書.pdf`（`FE FF` で始まる UTF-16BE）、`invoice.xml`（ASCII）の順になります。
- `readNameTree` はこの木に「鍵が昇順でない節」を記録し、`insertIntoNameTree` は `NameTreeError` を投げます（STRUCT-011）。pikepdf は 2 つの鍵をどちらも引けます。
- 逆に、UTF-16BE の鍵を持つ木（Isartor test suite manual.pdf の `/EmbeddedFiles`）に、ASCII の鍵をバイト列の順で足すと、`readNameTree` の記録は 0 件ですが、pikepdf の `key in NameTree` は 2 つの鍵の両方で False を返します（2026-12-09 に測った）。

このままでは、pdf-writer-mcp の `attach_file` をコアの名前の木に乗り換えられません。乗り換えると、古い版が書いた PDF に添付を足せなくなり、新しく書く木は qpdf と PDFium が名前で引けなくなります。

### 測定（2026-12-10、normativepdf 0.11.0 の dist、使い捨てのスクリプト）

コーパス 2,914 件と S1000D Issue 4.2 の名前の木（`/Names` の下と `/IDTree`）を、3 つの順で調べました。

| | 件数 |
| --- | ---: |
| 名前の木 | 183（コーパス）+ 1（S1000D Issue 4.2） |
| そのうち、鍵が 2 つ以上あるもの | 50 + 1 |
| バイト列の順で昇順 | 51 |
| 解いた後の符号位置の順で昇順 | 51 |
| 解いた後の JavaScript の文字列の順で昇順 | 51 |
| 符号化の混ざった木（BOM のある鍵と無い鍵の両方を持つ） | 0 |

**コーパスには、3 つの順が食い違う木が 1 つもありません。** この変更が正しく働くかどうかは、コーパスの回帰では分からず、手で組んだ検体と、上の 2 つの実測の形（pdf-writer-mcp が書いた木、Isartor の木）でしか確かめられません。

## What Changes

- `readNameTree`・`lookupNameTree`・`insertIntoNameTree`・`removeFromNameTree` の最後に、省略できる引数 `options` を足す。`options.compareKeys` が、鍵の順の比べ方（`(a: Uint8Array, b: Uint8Array) => number`）
- `compareNameTreeKeysAsText` を足す。鍵を `decodeTextString`（`src/text/`）で解き、Unicode の符号位置の順で比べる

```ts
// 既定（0.11.0 と同じ）
await readNameTree(doc, root);
// 文字として解いた順（qpdf・PDFium・pdf-writer-mcp の今の出力と同じ並び）
await readNameTree(doc, root, { compareKeys: compareNameTreeKeysAsText });
```

### 変わる振る舞い

- 公開 API に、`compareNameTreeKeysAsText` と型 `NameTreeOptions` が増え、名前の木の 4 つの関数が省略できる引数を 1 つ受け取る

### 変わらない振る舞い

- 引数を渡さないときの、4 つの関数の結果（STRUCT-003〜011）。0.11.0 の呼び方はそのまま動く
- 鍵が等しいかどうかの決め方（バイト列。R-7.9.6-12）。比べ方を渡しても変わらない
- 数の木と親ツリーの関数。鍵が整数なので、比べ方の引数は足さない
- `parsePdf`・`save` が読むもの・書くバイト列。コーパスの門番。`dependencies` は 0

### 対象外

- 既定の順を変えること（2026-12-10 の判断で、案 2 = 引数を足すだけ）
- 木の中で鍵の符号化がそろっているかを確かめること、鍵の符号化を変えること
- pdf-writer-mcp の `attach_file` の乗り換え（pdf-writer-mcp の変更として別に出す）
- `spec/struct` の 500 字を超える要求（STRUCT-009・013）を分けること

## Capabilities

- `struct`（MODIFIED: 003。ADDED: 015・016）

STRUCT-003 は、順序の文に「鍵の比べ方を渡さないとき」を足し、等しいかどうかの文を「鍵が等しいかどうかは」で始まる形にします。Scenario は 2 つとも残し、2 つ目に「鍵の比べ方を渡さずに」を足します。

## 公開 API

増えるもの: 関数 1（`compareNameTreeKeysAsText`）、型 1（`NameTreeOptions`）、既存の 4 つの関数の省略できる引数。減るもの・変わるものはありません。版は **0.12.0（minor）** を案とします。

## 受入テスト

| 面 | 何で確かめるか |
| --- | --- |
| STRUCT-015・016 | `tests/name-tree.test.ts` に足す。検体は `tests/helpers/key-trees.ts` の対応表で組む。実装の前に落ちることを確かめる（引数を無視する実装では、015 の Scenario のうち 1〜3 つ目が落ちる見込み。4 つ目は、比べ方を使わなくても通るので、実装を逆にして落ちることを 3.4 で確かめる。016 は関数が無いので落ちる） |
| STRUCT-003 | 既存の 2 つの Scenario が、変更の後もそのまま通ること |
| 変わらないこと | 既存のテスト全件。コーパス 2,914 件の名前の木 183 件を、引数なしと `compareNameTreeKeysAsText` の両方で読み、記録の件数が同じ（根が空の辞書の 9 件だけ）であること |
| 独立した実装（1） | pdf-writer-mcp 0.32.0 が書いた、符号化の混ざった `/EmbeddedFiles`（上の `invoice.xml`・`2026請求書.pdf`）に、`compareNameTreeKeysAsText` を渡して `zzz.xml` を足す。pikepdf の `key in NameTree` が 3 つの鍵すべてで True、`qpdf --check` が通ること。引数なしでは `NameTreeError` のままであること |
| 独立した実装（2） | Isartor test suite manual.pdf の `/EmbeddedFiles`（UTF-16BE の鍵 1 つ、`/Kids` の形）に、`compareNameTreeKeysAsText` を渡して ASCII の鍵を足す。pikepdf の `key in NameTree` が 2 つの鍵の両方で True であること（引数なしでは、両方 False だった） |
| CI の一覧 | check:engines・typecheck・test・check・`docs:reference`・`openspec validate --all`（警告の件数も読む）・`spec-ids check` |

PDFium での確認は入れていません（手元に、名前の木を名前で引く PDFium の口がありません）。

## 仕様の確認

pdf-spec-mcp（`iso32000-2`）で読んだ節です。

| 節 | 要点 | 読んだ日 |
| --- | --- | --- |
| §7.9.6（R-7.9.6-1〜21、Table 36） | 鍵は昇順（-9）、前方一致なら短いほうが先（-10）、符号化は一貫していればよい（-11）、等しいかどうかはバイトごと（-12）。「lexical order」の定義は無い | 2026-12-09 |
| §7.9.2.2.1（R-7.9.2.2.1-1〜5） | テキスト文字列は PDFDocEncoding・UTF-16BE（`FE FF` で始まる）・UTF-8（`EF BB BF` で始まる。PDF 2.0）。補助文字を扱えなければならない（-5） | 2026-12-10 |
| §7.7.4 Table 32 | `/EmbeddedFiles` などの鍵は「name strings」 | 2026-12-09 |

名前の木の鍵がテキスト文字列であると定めた文は、読んだ範囲にありません（R-7.9.6-11 は符号化を定めていません）。`compareNameTreeKeysAsText` が鍵をテキスト文字列として解くのは、qpdf と PDFium の読み方に合わせるためで、条文の要求ではありません。そのため既定にはせず、渡したときだけ使います。

## 人が判断すること

### 1. 引数の形と名前

4 つの関数の最後に `options?: NameTreeOptions`、中身は `compareKeys?: (a: Uint8Array, b: Uint8Array) => number`。別の案は、比べ方の関数をそのまま最後の引数にすることです。後から項目を足せるように、オブジェクトにしています。

### 2. 比べ方が 0 を返した、バイト列の違う鍵の扱い

案は、別の鍵として扱い、バイト列の順で並べることです（STRUCT-015）。R-7.9.6-12 が、等しいかどうかをバイトごとと定めているためです。たとえば ASCII の `A` と UTF-16BE の `A` は、1 つの木に両方入れられます。qpdf と PDFium は、解いた結果が同じ鍵を同じ鍵として引くので、この 2 つを区別しません。呼び出し側が避けたいときは、足す前に `lookupNameTree` と `readNameTree` で確かめる必要があります。

### 3. 解いた後の順の比べ方を、コアが用意するか

案は、用意することです（STRUCT-016。`compareNameTreeKeysAsText`）。pdf-writer-mcp と pdf-reader-mcp が同じ比べ方を使えます。順は Unicode の符号位置の順にします。

| 実装 | 解いた後の比べ方 | 符号位置の順と違う所 |
| --- | --- | --- |
| qpdf | UTF-8 に直したバイト列の順 | 無い（UTF-8 のバイト列の順は符号位置の順と同じ） |
| PDFium | `WideString` の順 | `wchar_t` が 16 ビットの環境（Windows）では、UTF-16 の符号単位の順 |
| pdf-writer-mcp 0.32.0 | JavaScript の文字列の順（UTF-16 の符号単位の順） | U+E000〜U+FFFF の文字と、BMP の外の文字の前後 |

符号位置の順と UTF-16 の符号単位の順が違うのは、U+E000〜U+FFFF の文字と BMP の外の文字（絵文字など）を比べるときだけです。pdf-writer-mcp の今の並びは、この場合だけ `compareNameTreeKeysAsText` の順と食い違います（全角英数 U+FF21 などと絵文字の両方がファイル名の同じ位置に出る場合）。

別の案: コアは用意せず、呼び出し側が書く。または、UTF-16 の符号単位の順の比べ方も用意する。

`decodeTextString` は言語のエスケープ（§7.9.2.2.2）を取り除き、壊れた UTF-16・UTF-8 を U+FFFD として読みます（TEXT-012）。`compareNameTreeKeysAsText` は、その結果を比べます。

### 4. 置き場所

`compareNameTreeKeysAsText` は `src/struct/name-tree.ts` に置き、`src/text/text-string.ts` の `decodeTextString` を使います。`src/struct/` から `src/text/` への import は、これが最初です（2026-12-10 に `src/struct/` の 5 ファイルを調べ、`src/text/` からの import は 0 件でした）。別の案は、`src/text/` の側に置くことです。その場合、`src/text/` が名前の木という使い道を知ることになります。

### 5. 読んだ結果に、どの比べ方で見たかを入れるか

案は、入れないことです。比べ方を選ぶのは呼び出し側で、何を渡したかは呼び出し側が知っています。pdf-reader-mcp が観測として返すときは、両方の比べ方で読んで、それぞれの記録を返せます。

別の案: `NameTree` の結果に、比べ方を渡したかどうかの項目を足す。

### 6. STRUCT-003 の文面を変えること

等しいかどうかの文と、順序の文を分け、順序の文に「鍵の比べ方を渡さないとき」を足します。保証する中身（引数なしの結果）は変わりません。

### 7. ADR-0011 への追記

「1 段目の実装で分かったこと」の名前の木の項は、「鍵を足す側が、木にすでにある鍵と同じ符号化で鍵を作る」で終わっています。そろえられない場合があること、pdf-writer-mcp の今の出力が解いた後の順であること、この引数を足したことを、実装の PR で追記します。

### 8. PR の切り方と版

PR は 1 本（`feat/name-tree-key-order`。提案 → 承認 → 受入テスト → 実装 → archive）。版は 0.12.0。
