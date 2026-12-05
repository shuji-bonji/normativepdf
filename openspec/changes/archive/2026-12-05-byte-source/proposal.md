---
approved: 2026-12-05
pr: 7
implementation: required
targets: [syntax, file]
---

# Proposal

## Why

`parsePdf` は、ファイル全体を 1 つの `Uint8Array` として受け取ります。オブジェクトは求められたときに解析する作りなので（`PdfDocument.getObject`）、壊れていないファイルでは、実際に読むのはヘッダー・ファイルの末尾・相互参照節・求められたオブジェクトの範囲だけです。それでも利用者は、先にファイル全体をメモリーに読んでおく必要があります。

pdf-reader-mcp は、normativepdf と @normativepdf/recover を通るツール（`inspect_structure`・`inspect_catalog`・`inspect_fonts` など）で、そのためにファイル全体を読んでいます（pdf-reader-mcp#59 の段階 4）。800 MiB の詰め物では、全体を読むツールがファイルの大きさの約 1.2〜2.2 倍のメモリーを使いました。

pdf-reader-mcp#59 の手順 0 で、normativepdf を変えずに、引いた 64 KiB の塊を記録する代役（`Proxy`）を渡して確かめました。コーパス 2,917 件と、qpdf で作った 10.37 MiB の検体 8 種類（暗号化・オブジェクトストリーム・線形化を含む）で、答えは全体を渡したときと 1 件も変わりませんでした。開いて目録とページの木まで読む量は、1 MiB を超える検体で 128〜192 KiB でした。ただし `Proxy` は 1 バイトごとに関数を呼ぶので、本番には使えません。

normativepdf は ADR-0002 の方針で、入力のバイト列への添字アクセスを `ByteCursor` に閉じ込めています。ファイルに触れるのは、`ByteCursor` と、`file-parser.ts` の 2 つの探索関数（`%PDF-` を先頭から、`startxref` を末尾から探す）だけです。

## What Changes

- 読み口の型 `ByteSource` を足す。持つのは `length`（バイト数）と `read(start, end)`（同期で `[start, end)` のバイト列を返す）と、任意の `blockSize`（一度に読む大きさの希望）だけ。normativepdf は、ファイルをどう読むか（`fs`・HTTP など）を知らないままにする。
- `ByteCursor` は `Uint8Array | ByteSource` を受け取る。`Uint8Array` ならいまのとおり直接引く。`ByteSource` なら、いまの位置を含む `blockSize` の塊（窓）を 1 つ持ち、窓の外に出たときだけ `read` を呼ぶ。
- `parsePdf`・`readXrefChain`・`readXrefSectionAt`・`PdfDocument` のコンストラクターも `Uint8Array | ByteSource` を受け取る。
- `%PDF-` と `startxref` の探索は、塊ごとに探す（探す語の長さ − 1 バイトを重ねて、塊の境目にまたがる一致を見落とさない）。
- `PdfDocument.bytes` は getter にする。`Uint8Array` を受け取ったときはそれを返し、`ByteSource` を受け取ったときは、最初に参照されたときに全体を読んで返す（追記の保存 `serialize/incremental.ts` は全体が要る）。

### 変わる振る舞い

- 上の関数が `ByteSource` を受け取れるようになる。

### 変わらない振る舞い

- `Uint8Array` を渡したときの答えと速さ。既存の利用者（pdf-writer-mcp・pdf-verify-mcp・pdf-constraints・@normativepdf/recover）は、型を変えずに使い続けられる。
- `ByteSource` を渡したときの答えは、同じバイト列の `Uint8Array` を渡したときと同じ（例外の文と位置も含めて）。
- 条文に反するファイルを受け取らない振る舞い（SPEC-NORMATIVEPDF-FILE-001〜009・SYNTAX-001〜003）。

### 対象外

- 読んだ塊を保存しておくこと（キャッシュ）。`ByteSource` を実装する側（pdf-reader-mcp）の仕事にする。`ByteCursor` は解析のたびに作られるので、同じ塊を何度も求めることがある。
- 非同期の読み口。`PdfDocument` の `#parseInUse` とストリームの長さの解決は同期なので、読み口も同期にする（2026-12-05 決定）。同期で読めない環境では、いまのとおり `Uint8Array` を渡す。
- 呼び出しの途中でファイルが書き換わったことの検出。読み口を実装する側（pdf-reader-mcp）が、開いたときの大きさと更新時刻で行う（2026-12-05 決定）。
- @normativepdf/recover の変更（`startxref` を末尾から先に試す）。recover の別の変更で行う。
- フィルター・暗号・オブジェクトストリームの処理。これらは展開した後のメモリー上のデータを扱うので変わらない。

## Capabilities

- `syntax`（ADDED: 004）
- `file`（ADDED: 010・011）

## 人が判断すること

- **`blockSize` を読み口の型に含めること。** 窓の大きさを読み口の側が決められると、pdf-reader-mcp のキャッシュの塊と窓をそろえられ、境目の検査（1 バイト・7 バイト）もテストの読み口で行える。含めない案では、`ByteCursor` の定数（64 KiB）に固定される。案は含める。
- **`PdfDocument.bytes` を getter にすること。** 2026-12-05 に互換を保つ形に決定済み。ただし `ByteSource` を渡した文書で `bytes` を参照すると、ファイル全体を読む。そのことを型の説明に書く。
- **版。** 案は 0.10.0（公開の API に受け取れる型が増える。`Uint8Array` の使い方は変わらない）。2026-12-05 に決定済み。
