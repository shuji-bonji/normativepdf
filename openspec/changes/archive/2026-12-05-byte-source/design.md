# Design

## 読み口の型

`src/syntax/byte-source.ts` に置きます。

```ts
/** A synchronous random-access view of the file's bytes. */
export interface ByteSource {
  /** Total length of the file in bytes. */
  readonly length: number;
  /** Bytes [start, end), clamped to [0, length]. Synchronous. */
  read(start: number, end: number): Uint8Array;
  /** Preferred size of one read. Default 65,536. */
  readonly blockSize?: number;
}

export type ByteInput = Uint8Array | ByteSource;
```

`read` が返すバイト列は、呼び出し側が書き換えない前提で、読み口の内部の保存場所の一部（`subarray`）でも構いません。`ByteCursor.slice` は、`Uint8Array` のときと同じく複製を返します（ストリームの中身を持つ `CosStream.raw` が読み口の保存場所を共有しないようにするため）。

`Uint8Array` かどうかは `input instanceof Uint8Array` で分けます。

## ByteCursor の窓

- `Uint8Array` のときは、いまのコードのまま（窓 = 全体）。
- `ByteSource` のときは、`blockSize` の倍数に合わせた塊を 1 つ持ちます。`peek(offset)` が窓の外を指したら、その位置を含む塊を `read` で読み直します。窓の外に出るのは塊の境目だけなので、`read` の回数は読む範囲 ÷ `blockSize` 程度です。
- `slice(start, end)` は、窓の中ならその複製、外なら `read(start, end)` の複製を返します。
- `seek`・`advance`・`atEnd`・`length` は `length` で切り詰めます（いまの `Uint8Array` のときと同じ）。

`ByteCursor` は、`#parseInUse` などで 1 回の解析ごとに作られます。窓は `ByteCursor` ごとなので、同じ塊を何度も読むことがあります。そのため、塊を保存しておくのは読み口の側の仕事にします（pdf-reader-mcp は最近の 64 個 = 4 MiB 程度を保存する。2026-12-05 決定）。

## 2 つの探索

`file-parser.ts` の `indexOfSeq(bytes, seq, from)`（`%PDF-`）と `lastIndexOfSeq(bytes, seq)`（`startxref`）は、`ByteInput` を受け取り、`ByteSource` のときは `blockSize` ごとに読んで探します。塊の境目にまたがる一致を見落とさないように、隣の塊と `seq.length − 1` バイトを重ねます。

`%PDF-` が見つからないファイルでは、いまと同じく末尾まで探します（`ByteSource` でもファイル全体を読むことになる）。`startxref` も同じです。どちらも、見つかったときの位置は `Uint8Array` のときと同じです。

## PdfDocument.bytes

```ts
get bytes(): Uint8Array  // ByteSource なら最初の参照で read(0, length) を保存して返す
readonly input: ByteInput  // 受け取ったもの
```

`#parseInUse` は `bytes` ではなく `input` から `ByteCursor` を作ります。`bytes` を使うのは `serialize/incremental.ts`（追記の保存）と、外の利用者だけです。

## 確かめ方

### 受入テスト

- SYNTAX-004: 同じバイト列を `Uint8Array` と、`blockSize` が 1・7・65,536 の読み口で `ByteCursor` に渡し、トークン列とストリームの中身が同じになること。読み口が `read` を呼んだ範囲を記録し、ファイル全体を読んでいないこと。
- FILE-010: テストの PDF（目録・文字列・ストリーム・相互参照ストリームとオブジェクトストリーム・ハイブリッド形式・`/Prev` で繋がる増分更新・`/Prev 0`）を、`Uint8Array` と 3 つの `blockSize` の読み口で開き、版・`xref`・trailer・`chainStop`・全オブジェクトが同じになること。条文に反するファイル（SPEC-NORMATIVEPDF-FILE-001〜009 で例外になるもの）は、同じ例外の文になること。大きな詰め物（8 MiB）を持つファイルで、開いて目録を読むまでに読んだ量が 1 MiB 未満であること。
- FILE-011: `ByteSource` を渡した文書の `bytes` が、全体と同じバイト列であること。参照するまで全体を読んでいないこと。

### コーパス

`scripts/source-corpus.mjs` を足します。各検体を `Uint8Array` と読み口の両方で `parsePdf` し、版・`chainStop`・`xref`・trailer と、`collectObjects` が返す全オブジェクトを比べます。例外になる検体は例外の文と位置を比べます。

- pdf20examples と corpus/_wout: `blockSize` 1・7・65,536
- veraPDF-corpus（2,907 件）: `blockSize` 7・65,536

計器の確認として、読み口に渡すバイト列の末尾を壊すと差が出ることを確かめます。

いまのコーパスの門番（`corpus:parse`・`corpus:survey`・`roundtrip-corpus.mjs`）は `Uint8Array` のまま回し、基準線（2026-08-11 の 2881/2907 など）が変わらないことを確かめます。

## 条文

- R-7.5.5-1 「PDF processors should read a PDF file from its end.」
- R-7.5.5-3 最後の行の 2 行前に `startxref` と、最後の相互参照節の位置を書く（shall）
- R-7.5.2-1 位置はヘッダーのパーセント記号から数える（shall）

この変更は、どのバイトを読むかを変えるだけで、どう解釈するかは変えません。
