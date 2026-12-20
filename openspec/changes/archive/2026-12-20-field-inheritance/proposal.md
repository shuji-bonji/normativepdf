---
approved: 2026-12-21
pr: 21
implementation: required
targets: [doc]
---

# Proposal

フォームのフィールドの継承できる項目（`FT`・`Ff`・`V`・`DV`・ボタンの `Opt`）を、`/Parent` を上に辿って引く関数 `inheritedFieldAttribute` を、normativepdf の doc に足します。

## Why

shuji-bonji/pdf-verify-mcp#48 で、`validate_clauses` にチェックボックスとラジオボタンの検査を足します。中身は、ウィジェットの `/AS` がフィールドの `/V` に合うかです（ISO 32000-2 §12.7.5.2.3・§12.7.5.2.4）。`/V`・`/FT`・`/Ff` は親のフィールドから受け継がれるので（Table 226）、ウィジェットから `/Parent` を上に辿る読みが要ります。

この読みは今、次の 2 か所に別々に書かれています。

| 場所 | 継承する鍵 |
| --- | --- |
| pdf-writer-mcp `src/services/acroform-read.ts` の `inherited` | `FT`・`Ff`・`V`・`DV`・`Opt`（0.42.2 から。pdf-reader-mcp#130） |
| pdf-reader-mcp `src/services/form-service.ts` の `inherited` | 同じ |

制約を書く pdf-constraints に 3 か所目を書かず、normativepdf の共通部に置くことを本人が選びました（2026-12-21 00:49 JST、判断カード）。数の木と親ツリーを共通部に置いた ADR-0011 と同じ考え方です。

## What Changes

- doc（ADDED 005）: `inheritedFieldAttribute(reader, node, key)`。`node` 自身から `/Parent` を上に辿り、`key` を最初に持つ辞書の値と、その辞書を返す。辿る鍵は Table 226 と Table 230 で inheritable のものだけ。`Opt` はボタンのフィールドのときだけ辿る。
- doc（ADDED 006）: `/Parent` が読めない、循環している、深さが 256 を超えたときは、その参照を記録して止まる。例外を投げない。未定義の参照（§7.3.10）は、親が無いこととして扱う。

`reader` は、`readPageTree` と同じ `{ resolve }` の形にします（`PdfDocument` も `PdfDocumentEditor` も渡せます）。

変えないもの: `readPageTree`・`inheritedAttribute`（ページの継承）。

フィールドの木を `/AcroForm` の `/Fields` から下る読み（完全修飾名・フィールドとウィジェットの区別）は、この変更に入れません。pdf-verify-mcp#48 の検査には上に辿る読みだけが要るためです。下る読みは writer と reader に残ります。

版の案: 0.14.0（minor。関数が増える）。

## 条文

pdf-spec-mcp（本人の Mac のローカル版）で引きました（2026-12-21）。

| 条文 | 使うところ |
| --- | --- |
| §12.7.4.1 Table 226 | `FT`・`Ff`・`V`・`DV` は inheritable。`Parent` はフィールドの親。`TU`・`TM`・`AA` などは inheritable ではない |
| §12.7.5.2.3 Table 230 `Opt` | チェックボックスとラジオボタンの `Opt` は inheritable |
| §12.7.5.4 Table 234 `Opt` | 選択フィールドの `Opt` は Optional（inheritable と書かれていない） |
| §7.3.10 | 未定義の間接参照は null |

まだ原文を確かめていない条項: 可変テキストの `DA`・`Q`・`DS`・`RV`（§12.7.4.3 Table 228）。`/AcroForm` から受け継ぐ項目なので、この関数の範囲には入れていません。

## 人が判断すること

1. **辿る鍵を Table 226・Table 230 で inheritable のものに限る。** ページの `inheritedAttribute` と同じく、表で inheritable と書かれていない鍵は辿りません（R-7.7.3.3-2 に当たる文はフィールドの節にありませんが、inheritable と書いた鍵だけを継ぐと読みました）。
2. **`Opt` の継承を `FT` で分ける。** 同じ `Opt` という鍵が、ボタンでは inheritable、選択では inheritable ではないためです。
3. **深さの上限を 256 にする。** 数の木・名前の木の上限（STRUCT-005）と揃えました。
