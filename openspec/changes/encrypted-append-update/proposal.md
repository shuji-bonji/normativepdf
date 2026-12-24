---
approved: 2026-12-25
pr: 26
implementation: required
targets: [encrypt, serialize, doc]
---

# Proposal

暗号化された文書（trailer に `Encrypt` がある文書）に、足すオブジェクトだけを元の文書と同じ鍵で暗号化して、増分更新（ISO 32000-2 §7.5.6）を書けるようにします。あわせて、暗号化辞書の `P` を `PdfDocument.encryption` から読めるようにします。

## Why

#25 と、shuji-bonji/pdf-writer-mcp#95（暗号化した増分更新を、`P` を守る形で実装する）の前提です。#95 は「normativepdf を先に直す」としています。

今の `appendUpdate`・`appendUpdateTo`・`appendUpdateSection` は、直前の trailer に `Encrypt` があると `EncryptionError` で断ります（ADR-0008 の決定 3）。渡されたオブジェクトを平文で書くので、書けば「すべての文字列とストリームが暗号化されている」という宣言（§7.6.2）に反する版ができるためです。断る判断は正しいままですが、暗号化して書く手段がありません。

足りないものは 4 つです（0.15.0 のコードで確認）。

1. 開いた文書の鍵で暗号化する手段が無い。ファイル暗号化鍵は `StandardSecurityHandler` の中にあり、`PdfDocument` から `DocumentEncryptor` を作れません。`encryptPdf` は毎回新しい鍵を作ります。
2. `PdfDocument.encryption`（`EncryptionInfo`）に `P` が無い。pdf-writer-mcp が `P`（§7.6.4.2 Table 22）を見て操作を断るには、この値が要ります。
3. `DocumentEncryptor` は方式を 1 つしか受け取らず、`StmF` と `StrF` が違う文書・ストリームごとの `Crypt` フィルター・`EFF` を扱いません。
4. 増分で足す相互参照ストリームを暗号化から除く経路がありません。

## 条文

ISO 32000-2:2020 の本文を、2026-12-25 JST に pdf-spec-mcp 0.15.0（`iso32000-2`）で確かめました。下は言い換えです。§12.8.6 と、2020 年版より後の正誤表は読んでいません。

| 節 | 内容 |
| --- | --- |
| §7.5.6 | 増分の trailer は、直前の trailer の `Prev` 以外の項目をすべて持つ（shall）。元の内容に手を付けない（shall） |
| §7.6.2 | 暗号化は文書のすべての文字列とストリームに掛かる。例外は、trailer の `ID`、暗号化辞書の中の文字列、暗号化されるストリームの中の文字列、署名辞書の `Contents` の 16 進文字列。外部ファイルを指すストリームの内容は暗号化しない（shall not）。`Encrypt` はすべての trailer で同じであるべき（should） |
| §7.6.3.1・§7.6.3.3 | `V` 5 では Algorithm 1.A を使う（shall）。ファイル暗号化鍵をそのまま使い、オブジェクト番号を混ぜない。CBC で、先頭 16 バイトが IV。パディングは必ず付け、長さが 16 の倍数でも 16 バイト足す（shall）。ストリームはフィルターを掛けた後に暗号化する（shall） |
| §7.4.10 Table 14 | ストリームごとの `Crypt` フィルターは `Filter` 配列の先頭に置く（shall）。`Name` の既定値は `Identity` |
| §7.5.8.2 | 相互参照ストリームと、その辞書の文字列は暗号化しない（shall not） |
| §7.5.7 | オブジェクトストリームの中の文字列は個別に暗号化しない（shall not） |
| §7.6.4.1 | 標準ハンドラが対応する crypt filter は `Identity` と `StdCF` だけ（shall）。`P` に従って利用者アクセスを制限する shall の主語は PDF reader |
| §7.6.4.4 | `Perms` と `P` の一致は、Algorithm 2.A の手順 f では shall、Algorithm 13 では should |
| §7.6.6 | 埋め込みファイルは、自前の指定が無ければ `EFF`、`EFF` も無ければ `StmF` で暗号化する（shall） |

## What Changes

- encrypt（新しい capability。ADDED 001）: `EncryptionInfo` に `p` を足す。暗号化辞書の `P` を、ファイルに書かれた符号付き 32 ビットの整数のまま返す。ビットの意味は解釈しない。
- encrypt（ADDED 002）: `PdfDocument.updateEncryptor(random)` を足す。その文書のファイル暗号化鍵で暗号化する `DocumentEncryptor` を返す。鍵そのものは返さない。乱数は必須の引数にする。
- encrypt（ADDED 003）: 対象は `Filter` が `Standard`・`V` 5・`R` 6・`StmF` と `StrF` がどちらも `AESV3` の文書。それ以外は、暗号化辞書の項目と節を名指しして断る。
- encrypt（ADDED 004）: 暗号化器は §7.6.2 の例外（署名辞書の `Contents`、`EncryptMetadata` が `false` のときのメタデータストリーム、相互参照ストリーム）を暗号化しない。`Crypt` フィルターを持つストリームと、外部ファイルを指すストリームは断る。
- serialize（ADDED 006）: `appendUpdate`・`appendUpdateTo`・`appendUpdateSection` が `encryptor` を受け取る。渡すと、足すオブジェクトを暗号化して書く。渡さないときに暗号化文書を断るのは今までどおり。
- serialize（ADDED 007）: 暗号化した増分更新を `xref: 'stream'` で書くとき、相互参照ストリームとその辞書の文字列を暗号化しない。
- doc（ADDED 007）: `PdfDocumentEditor.appendUpdate`・`appendUpdateSection` が `random` を受け取り、暗号化文書では `updateEncryptor(random)` で暗号化して書く。

変えないもの: 暗号化文書に `encryptor`（編集器では `random`）を渡さない増分更新の拒否（文と型）。`save()`（全体の書き直し）が暗号化文書を断ること。`encryptPdf`。復号の側。

## 人が判断すること

1. **対象の範囲。** `V` 5・`R` 6・`AESV3` だけにしました（pdf-writer-mcp#95 の予定 4 のとおり）。`AESV4`（`V` 6・`R` 7、ISO/TS 32003）は、このライブラリで書けますが、qpdf が読めず、独立の読み手で全体を確かめられないので外しました。`V` 4 以下は PDF 2.0 で非推奨です（§7.6.2）。
2. **`P` を解釈しない。** このライブラリは `p` の値を返すだけで、どの操作を許すかを判定しません。§7.6.4.1 の shall の主語は PDF reader で、書く側を名指しした文は見つかりませんでした。`P` を守るかどうかと、ツールとビットの対応は、pdf-writer-mcp の仕様 PR で決めます（writer も同じ制限を守る、という案です）。
3. **`Perms` と `P` が合わない文書でも、暗号化器は作る。** 合わない文書を読む側がどう扱うかは、条文に見つかりませんでした。このライブラリは今までどおり `permsConsistent` を事実として返し、断るかどうかは使う側が決めます（pdf-writer-mcp では断る案です）。ここで断る形に変えることもできます。
4. **相互参照の形は、今までどおり呼ぶ側が選ぶ。** 表とストリームを増分で混ぜてよいかは、許す文も禁じる文も見つかりませんでした。`appendUpdate` は今も `xref` を呼ぶ側に選ばせていて（`incremental.ts` の注記に、ストリームの後に表を足した実測があります）、暗号化のときだけ変える理由が無いので、そのままにしました。元と同じ形で書くかどうかは pdf-writer-mcp の側で決めます。
5. **乱数は必須の引数にする。** IV は乱数です（§7.6.3.3）。`encryptPdf` は既定で `globalThis.crypto` を使いますが、増分更新は「出力は時刻・乱数に依存しない」（DESIGN §4.1）に合わせて、既定を持たせない案です。
6. **`ID` には触れない。** §14.4 は、1 番目の要素を変えない（shall not）、2 番目は最後に更新した時点の内容に基づく（shall）と定めています。今の `appendUpdateTo` は、trailer を呼ぶ側から受け取る形で、`ID` を自分では書き換えません。この変更でも同じにしました。`R` 6 は鍵の導出に `ID` を使いません。
7. **名前。** `updateEncryptor` の案です（§7.5.6 の "update section" を暗号化するものなので）。
8. **版。** 公開 API が増えるので minor（0.16.0）の案です。

## 確かめ方

- 自前の読み戻し: 書いた増分を `parsePdf` で開き直し、足した文字列とストリームを平文で読める。足した文字列のバイト列が、追記した部分に平文で現れない。
- 独立の読み手（GUARDS T-2）: `qpdf --check` がエラーなし、`qpdf --decrypt` で足した内容を平文で取り出せる。CI に qpdf が無ければ、手元で測って record.md に書きます。
- 署名: pikepdf と pyHanko で作った、暗号化されていて署名もある検体（`P` が 5 通り、相互参照が表とストリーム。作成スクリプトは #25 に書きます）に増分を足し、poppler の `pdfsig` と pdf-verify-mcp の `verify_signatures` の結果が、足す前と変わらない。pyHanko が書いた増分は、別の実装が書いた「暗号化した増分更新」として、形の突き合わせに使います。

## Impact

- `src/encrypt/document-decryptor.ts`: `EncryptionInfo.p`。
- `src/encrypt/standard-handler.ts`・`document-encryptor.ts`: 鍵を外に出さずに暗号化器を作る口、`Crypt` フィルターと外部ファイルのストリームの拒否、相互参照ストリームの除外。
- `src/file/file-parser.ts`: `PdfDocument.updateEncryptor`。
- `src/serialize/incremental.ts`: `encryptor` の引数。`Encrypt` があって `encryptor` が無いときの拒否は残す。
- `src/doc/document.ts`: `random` の引数。
- `docs/adr/0008-phase4-encryption.md`: 決定 3 と「測っていないこと（書き側）」に、増分更新の扱いを追記する。
- `openspec/specs/encrypt/spec.md`: この変更で初版を起こす（archive の後に front matter と Purpose を足す）。
