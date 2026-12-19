---
spec_id: NORMATIVEPDF
approved: 2026-12-05
pr: 5
---
# file

## Purpose

`src/file/` の層（`parsePdf`・`readXrefChain`・`readXrefSectionAt`・`PdfDocument`）が、PDF ファイルのバイト列から、ヘッダー・ファイルの末尾・相互参照表と相互参照ストリーム・trailer をどう読み、間接オブジェクトをどう解決するかを定めます。
ISO 32000-2 §7.5（ファイルの構造）を写した層です。条文に反する構造は受け取らずに例外を投げ、壊れたファイルの回復は @normativepdf/recover に任せます。

この初版は、2026-12-05 時点の既存テストが固定している振る舞いを起こしたもので、期待値は変えていません。
起こした範囲は、`tests/file-parser.test.ts` の全件（25 件。`it.each` は 1 件と数える）、`tests/xref-stream.test.ts` の「cross-reference streams」と「hybrid-reference files」（10 件）、`tests/truncated-history.test.ts` の「the walk reports why it stopped」（5 件）です。`truncated-history.test.ts` のほかの節（書き出しの拒否・番号の割り当て）は serialize の層のもので、ここでは起こしていません。
§7.5.2・§7.5.4・§7.5.5・§7.5.8 は pdf-spec-mcp（`iso32000-2`）で原文を確かめました。

## できないこと

- ファイルが規格に適合しているかを判定すること（採点は pdf-verify-mcp の仕事。R-7.5.4-31 や %%EOF の後のバイトのような適合の規則は、読み取りでは強制しない）
- 壊れたファイル（最後の `startxref` が読めない・相互参照表が無いなど）を組み直して読むこと（@normativepdf/recover の仕事）

## Requirements

### Requirement: SPEC-NORMATIVEPDF-FILE-001 ヘッダーの版を読み、位置はパーセント記号から数える

`parsePdf` は、`%PDF-1.n` または `%PDF-2.n`（n は 1 桁の数字）のヘッダーを受け取り、その版を `headerVersion` に持つ（SHALL）。ほかの形のヘッダーは §7.5.2 を名指しして受け取らない（SHALL）。バイトの位置は、ヘッダーのパーセント記号（25h）の位置を原点 `origin` として数え、ヘッダーより前にバイトがあるファイルも読む（SHALL）。根拠は R-7.5.2-1・R-7.5.2-3。

#### Scenario: ヘッダーの版を読み、目録とオブジェクトを解決する

- **WHEN** `%PDF-1.7` のヘッダーを持つ最小のファイルを読む
- **THEN** 版は `1.7` で、目録は辞書として、オブジェクト 2 は文字列として解決できる

#### Scenario: 2.0 のヘッダーを受け取る

- **WHEN** `%PDF-2.0` のヘッダーを持つファイルを読む
- **THEN** 版は `2.0`

#### Scenario: 1.n・2.n でないヘッダーを受け取らない

- **WHEN** `%PDF-3.0` のヘッダーを持つファイルを読む
- **THEN** §7.5.2 を名指しした例外になる

#### Scenario: ヘッダーより前にバイトがあるファイルを読む

- **WHEN** ヘッダーの前に 31 バイトの別のバイト列があるファイルを読む
- **THEN** `origin` はそのバイト数で、オブジェクトを解決できる

### Requirement: SPEC-NORMATIVEPDF-FILE-002 目録の /Version がヘッダーより後の版なら、その版を文書の版にする

`version` は、目録の `/Version` がヘッダーの版より後ならその版、そうでなければヘッダーの版にする（SHALL）。`headerVersion` はヘッダーに書かれた版のまま持つ（SHALL）。`/Version` が名前オブジェクトでなければ Table 29 を名指しして受け取らない（SHALL）。根拠は §7.7.2 Table 29 と、増分更新で版を上げる仕組み（§7.5.2 NOTE 3）。

#### Scenario: 目録の /Version が後の版なら上げる

- **WHEN** ヘッダーが `1.7`、目録の `/Version` が `/2.0` のファイルを読む
- **THEN** `headerVersion` は `1.7`、`version` は `2.0`

#### Scenario: ヘッダーの方が後の版ならヘッダーの版のまま

- **WHEN** ヘッダーが `2.0`、目録の `/Version` が `/1.4` のファイルを読む
- **THEN** `headerVersion` も `version` も `2.0`

#### Scenario: 名前でない /Version を受け取らない

- **WHEN** 目録の `/Version` が数 `2.0` のファイルを読む
- **THEN** Table 29 を名指しした例外になる

### Requirement: SPEC-NORMATIVEPDF-FILE-003 ファイルの末尾の startxref から相互参照節に入る

`parsePdf` は、ファイルの中で最後に現れる `startxref` の値を、最後の相互参照節の位置として読む（SHALL）。`startxref` の値の行の後に `%%EOF` が無ければ受け取らない（SHALL）。`startxref` が無ければ受け取らない（SHALL）。`%%EOF` の後にバイトがあっても受け取る（SHALL。最後の行が `%%EOF` だけであることは適合の規則で、`startxref` を見つけることには関わらないため）。`startxref` が `xref` キーワードの直前の EOL を指していても読む（SHALL。veraPDF-corpus の pass 検体による）。`startxref` が指す位置が `xref` キーワードでなく、相互参照ストリームでもない間接オブジェクトなら §7.5.8.1 を名指しして受け取らない（SHALL）。根拠は R-7.5.5-2・R-7.5.5-3・R-7.5.8.1-2。

#### Scenario: %%EOF が無ければ受け取らない

- **WHEN** `startxref` とその値の後に `%%EOF` が無いファイルを読む
- **THEN** `%%EOF` を名指しした例外になる

#### Scenario: startxref が無ければ受け取らない

- **WHEN** 末尾が `%%EOF` だけで `startxref` が無いファイルを読む
- **THEN** `startxref` を名指しした例外になる

#### Scenario: %%EOF の後のバイトを受け取る

- **WHEN** `%%EOF` の後に `SomeData` が続くファイルを読む
- **THEN** 目録を辞書として解決できる

#### Scenario: xref の直前の EOL を指す startxref を読む

- **WHEN** `startxref` の値が `xref` キーワードの 1 バイト前（EOL）を指すファイルを読む
- **THEN** 版を読める

#### Scenario: 相互参照ストリームでないオブジェクトを指す startxref を受け取らない

- **WHEN** `startxref` が目録のオブジェクトを指すファイルを読む
- **THEN** §7.5.8.1 を名指しした例外になる

### Requirement: SPEC-NORMATIVEPDF-FILE-004 相互参照表の項目はちょうど 20 バイトとして読む

相互参照表の各項目は、10 桁・空白・5 桁・空白・`n` または `f`・2 文字の EOL のちょうど 20 バイトとして読む（SHALL）。2 文字の EOL は SP CR・SP LF・CR LF のどれかだけを受け取り、ほかの 2 文字（LF LF など）や 1 文字の EOL（19 バイトの項目）は §7.5.4 を名指しして受け取らない（SHALL）。オブジェクト 0 の free の項目の世代番号が 65535 でなくても受け取る（SHALL。R-7.5.4-31 は適合の規則で、読み取りには関わらないため。veraPDF-corpus の TWG の pass 検体による）。根拠は R-7.5.4-13・R-7.5.4-22・R-7.5.4-23。

#### Scenario: 3 種類の EOL の項目を受け取る

- **WHEN** 項目の EOL が SP CR・SP LF・CR LF のそれぞれのファイルを読む
- **THEN** どれも版を読める

#### Scenario: ほかの 2 文字の EOL を受け取らない

- **WHEN** 項目の EOL が LF LF のファイルを読む
- **THEN** §7.5.4 を名指しした例外になる

#### Scenario: 19 バイトの項目を受け取らない

- **WHEN** 項目の EOL が LF 1 文字のファイルを読む
- **THEN** §7.5.4 を名指しした例外になる

#### Scenario: 世代番号が 65535 でない free の先頭を受け取る

- **WHEN** オブジェクト 0 の項目が `0000000019 00000 f` のファイルを読む
- **THEN** オブジェクト 0 は次の free が 19・世代番号 0 の free の項目として読め、目録を解決できる

### Requirement: SPEC-NORMATIVEPDF-FILE-005 trailer を読み、/Size を超える番号の項目を無視する

最後の項目と `trailer` キーワードの間の空白は受け取る（SHALL。§7.2.3）。`xref` と `trailer` の間のコメントは受け取らない（SHALL。R-7.5.4-8）。trailer に `/Size` が無ければ受け取らない（SHALL）。`/Size` より大きい番号の項目は、無いものとして扱う（SHALL。`/Size` と同じ番号の項目は「より大きい」に当たらないので残す）。根拠は §7.5.5 Table 15 と R-7.5.5-8。

#### Scenario: 最後の項目と trailer の間の空白を受け取る

- **WHEN** 最後の項目と `trailer` の間に空行があるファイルを読む
- **THEN** オブジェクトを解決できる

#### Scenario: xref と trailer の間のコメントを受け取らない

- **WHEN** `trailer` の前の行にコメントがあるファイルを読む
- **THEN** コメントが許されないことを名指しした例外になる

#### Scenario: /Size の無い trailer を受け取らない

- **WHEN** trailer が `<< /Root 1 0 R >>` のファイルを読む
- **THEN** `Size` を名指しした例外になる

#### Scenario: /Size より大きい番号の項目を無視する

- **WHEN** `/Size 1` の trailer で、オブジェクト 1 と 2 の項目を持つファイルを読む
- **THEN** オブジェクト 2 は null として読め、オブジェクト 1 は辞書として読める

### Requirement: SPEC-NORMATIVEPDF-FILE-006 間接オブジェクトは相互参照表が指す位置で、番号と世代番号の組で解決する

`getObject` は、相互参照表に無い番号を null として読む（SHALL。R-7.3.10-13）。世代番号が項目と違うときも null として読む（SHALL。R-7.3.10-6）。相互参照表が指す位置に別の番号・世代番号のオブジェクトの定義があれば、§7.5.4 を名指しした例外にする（SHALL）。ストリームの `/Length` が間接参照なら、相互参照表を通して解決する（SHALL。§7.3.10 EXAMPLE 3）。

#### Scenario: 定義の無い番号は null

- **WHEN** 相互参照表に無いオブジェクト 99 を求める
- **THEN** null になる

#### Scenario: 世代番号が違えば null

- **WHEN** 世代番号 0 のオブジェクト 2 を世代番号 1 で求める
- **THEN** null になる

#### Scenario: 別のオブジェクトの定義を指す項目は例外

- **WHEN** オブジェクト 2 の項目がオブジェクト 1 の定義の位置を指すファイルで、オブジェクト 2 を求める
- **THEN** §7.5.4 を名指しした例外になる

#### Scenario: 間接参照の /Length を解決する

- **WHEN** `/Length 3 0 R` のストリームを求める
- **THEN** オブジェクト 3 の値の長さだけの中身を持つストリームになる

### Requirement: SPEC-NORMATIVEPDF-FILE-007 増分更新の節は新しいものから順に引き、ハイブリッド形式では XRefStm を Prev より先に引く

複数の相互参照節を持つファイルでは、同じ番号の項目は新しい節のものを使い、新しい節に無い番号は古い節から引く（SHALL）。ハイブリッド形式のファイルでは、節 → `/XRefStm` が指す相互参照ストリーム → `/Prev` の順に引く（SHALL。R-7.5.8.4-2）。`readXrefChain` は、節ごとに種類（`table`・`stream`・`hybrid`）・位置・項目・相互参照ストリームのオブジェクト番号を分けて返す（SHALL）。`readXrefSectionAt` は、指定した位置の節を 1 つだけ読む（SHALL）。根拠は §7.5.4・§7.5.6・Table 15 `/Prev`・§7.5.8.4。

#### Scenario: 新しい節が勝ち、古い節が残りを引き受ける

- **WHEN** オブジェクト 2 を更新した増分更新の節を持つファイルを読む
- **THEN** オブジェクト 2 は新しい値で、オブジェクト 1 は古い節から辞書として読める

#### Scenario: XRefStm に隠れたオブジェクトを引く

- **WHEN** 相互参照表に無く、`/XRefStm` の相互参照ストリームにだけ載っているオブジェクトを持つハイブリッド形式のファイルを読む
- **THEN** そのオブジェクトは圧縮されたオブジェクトとして解決できる

#### Scenario: readXrefChain は節を分けて返す

- **WHEN** ハイブリッド形式の更新の節と、元の相互参照表を持つファイルを `readXrefChain` で読む
- **THEN** 節の種類は新しい順に `hybrid`・`table` で、更新の節は `/XRefStm` の項目を含み、相互参照ストリームのオブジェクト番号を持つ

#### Scenario: readXrefSectionAt は節を 1 つ読む

- **WHEN** 元の相互参照表の位置を `readXrefSectionAt` に渡す
- **THEN** 種類が `table` で、項目が 2 つの節になる

### Requirement: SPEC-NORMATIVEPDF-FILE-008 相互参照ストリームを読み、その辞書を trailer とする

`startxref` が相互参照ストリームを指すときは、その辞書を trailer とする（SHALL。§7.5.8.1）。フィルターと予測子を解いて読み、種類 2 の項目が指す圧縮オブジェクト（オブジェクトストリームの中のオブジェクト）を解決する（SHALL）。圧縮オブジェクトを 0 でない世代番号で求めたときは null として読む（SHALL。R-7.5.8.3-9）。未知の種類の項目は null として読み、`xref` には `unknown` と元の種類を残す（SHALL。R-7.5.8.3-2）。`/W` の幅が 0 の欄は既定値で読み（世代番号は 0）、相互参照表だけの規則（オブジェクト 0 の世代番号 65535）は当てない（SHALL。R-7.5.8.2-19）。`/W` が 3 つの整数の配列でなければ受け取らない（SHALL。Table 17）。trailer の `/Encrypt` から復号器を作れないときは、暗号文をフィルターに渡さず、§7.6.2 Table 20 を名指しして断る（SHALL。§7.5.5 Table 15・§7.6）。

#### Scenario: 圧縮していない相互参照ストリームを読む

- **WHEN** 圧縮していない相互参照ストリームだけを持つ 2.0 のファイルを読む
- **THEN** trailer の `/Type` は `/XRef` で、目録とオブジェクトを解決できる

#### Scenario: Flate と予測子 12 の相互参照ストリームを読む

- **WHEN** Flate と予測子 12 の相互参照ストリームと、オブジェクトストリームを持つファイルを読む
- **THEN** オブジェクトストリームの中の文字列と整数を解決できる

#### Scenario: オブジェクトストリームの中を 0 でない世代番号で求めると null

- **WHEN** オブジェクトストリームの中のオブジェクト 2 を世代番号 1 で求める
- **THEN** null になる

#### Scenario: 未知の種類の項目は null

- **WHEN** 種類 9 の項目を持つ相互参照ストリームのオブジェクト 6 を求める
- **THEN** null になり、`xref` の項目は種類 `unknown`・元の種類 9

#### Scenario: /W [1 2 0] の世代番号は 0

- **WHEN** `/W [1 2 0]` の相互参照ストリームを読む
- **THEN** オブジェクト 0 は世代番号 0 の free の項目として読め、目録を解決できる

#### Scenario: 暗号化を名指しして断る

- **WHEN** trailer に `/V` の無い `/Encrypt << /Filter /Standard >>` があり、オブジェクトストリームを持つファイルを読む
- **THEN** §7.6.2 Table 20 を名指しした例外になり、フィルターの失敗にはならない

#### Scenario: 形の違う /W を受け取らない

- **WHEN** `/W` が 3 つの整数の配列でない相互参照ストリームを読む
- **THEN** `W shall be an array of three` を含む例外になる

### Requirement: SPEC-NORMATIVEPDF-FILE-009 /Prev のチェーンが止まった理由を、例外ではなく chainStop で返す

`readXrefChain` と `PdfDocument` は、`/Prev` のチェーンを辿り終えた理由を `complete`・`prev-zero`・`unreadable`・`cyclic` のどれかで返す（SHALL）。`/Prev` が無い trailer で終わったときと、最後まで辿れたときは `complete` にする（SHALL）。`/Prev 0` は終わりとみなさず `prev-zero` にする（SHALL）。`/Prev` が相互参照節でない位置を指すときは `unreadable` にする（SHALL）。`/Prev` が既に読んだ節を指すときは、辿るのをやめて `cyclic` にする（SHALL）。どの場合も、読めた節までで文書を返す（SHALL）。最も新しい節が読めないときは、文書が無いので例外にする（SHALL）。根拠は §7.5.6 と Table 15 `/Prev`。

#### Scenario: /Prev の無い trailer は complete

- **WHEN** 相互参照節が 1 つで `/Prev` の無いファイルを `readXrefChain` で読む
- **THEN** `stop` は `complete` で、節は 1 つ

#### Scenario: 最後まで辿れたチェーンは節が複数でも complete

- **WHEN** 正しい `/Prev` で 2 つの節が繋がったファイルを読む
- **THEN** `stop` は `complete` で、節は 2 つ

#### Scenario: /Prev 0 は終わりとみなさない

- **WHEN** 最も新しい節の trailer が `/Prev 0` のファイルを読む
- **THEN** `stop` は `prev-zero` で、節は 1 つ

#### Scenario: 節でない位置を指す /Prev で止まる

- **WHEN** `/Prev` が相互参照節でない位置を指すファイルを読む
- **THEN** `stop` は `unreadable` で、節は 1 つ

#### Scenario: 最も新しい節が読めなければ例外

- **WHEN** `startxref` が相互参照節を指さないファイルを `parsePdf` で読む
- **THEN** 例外になる

#### Scenario: 自分を指す /Prev は cyclic

- **WHEN** trailer の `/Prev` が自分の節を指すファイルを読む
- **THEN** `chainStop` は `cyclic` と、その位置になる

### Requirement: SPEC-NORMATIVEPDF-FILE-010 parsePdf と相互参照節を読む関数は、読み口を受け取り、Uint8Array と同じ答えを返す

`parsePdf`・`readXrefChain`・`readXrefSectionAt`・`PdfDocument` のコンストラクターは、`Uint8Array` と読み口（`ByteSource`）のどちらも受け取る（SHALL）。読み口を受け取ったときも、同じバイト列の `Uint8Array` を受け取ったときと同じ版・`origin`・相互参照表・trailer・`chainStop`・オブジェクトを返し、条文に反するファイルは同じ例外にする（SHALL）。ヘッダーの `%PDF-` は先頭から、`startxref` は末尾から塊ごとに探し、塊の境目にまたがる一致を見落とさない（SHALL）。壊れていないファイルでは、ヘッダー・ファイルの末尾・相互参照節・求められたオブジェクトの範囲だけを読み、ファイル全体を読まない（SHALL）。根拠は R-7.5.5-1（ファイルは末尾から読むべき）と R-7.5.5-3。

#### Scenario: 読み口で開いた文書は Uint8Array で開いた文書と同じ

- **WHEN** 相互参照表・相互参照ストリームとオブジェクトストリーム・ハイブリッド形式・`/Prev` で繋がる増分更新・`/Prev 0` のそれぞれのファイルを、`Uint8Array` と、`blockSize` が 1・7・65,536 の読み口で開く
- **THEN** 版・`origin`・相互参照表・trailer・`chainStop`・すべてのオブジェクトが同じ

#### Scenario: 条文に反するファイルは同じ例外になる

- **WHEN** `startxref` の無いファイル・`%%EOF` の無いファイル・1.n・2.n でないヘッダーのファイルを、読み口で開く
- **THEN** `Uint8Array` で開いたときと同じ文の例外になる

#### Scenario: 塊の境目にまたがる startxref と %PDF- を見つける

- **WHEN** `startxref` と `%PDF-` が塊の境目にまたがる位置にあるファイルを、`blockSize` が 7 の読み口で開く
- **THEN** `Uint8Array` で開いたときと同じ版と `origin` になる

#### Scenario: 大きなファイルでも読むのは要る範囲だけ

- **WHEN** 8 MiB の詰め物のストリームを持つファイルを、`blockSize` が 65,536 の読み口で開き、目録を読む
- **THEN** 読み口が読んだ量は 1 MiB 未満

### Requirement: SPEC-NORMATIVEPDF-FILE-011 読み口で開いた文書の bytes は、最初に参照されたときにファイル全体を読む

`PdfDocument.bytes` は、`Uint8Array` を受け取った文書ではそれを返し、読み口を受け取った文書では、最初に参照されたときに `read(0, length)` で全体を読んで返す（SHALL）。参照されるまでは全体を読まない（SHALL）。`appendUpdate`・`appendUpdateTo` は元のファイル全体を要るので `bytes` を参照し、読み口で開いた文書でもこれまでどおり使える（SHALL）。増分更新を追記分だけで書く `appendUpdateSection` は、追記するバイト列だけを返し、元のファイルの内容は変えず、`bytes` を参照しない（SHALL。SERIALIZE-004・005）。

#### Scenario: bytes はファイル全体と同じ

- **WHEN** 読み口で開いた文書の `bytes` を参照する
- **THEN** ファイル全体と同じバイト列になる

#### Scenario: 参照するまで全体を読まない

- **WHEN** 8 MiB の詰め物のストリームを持つファイルを読み口で開き、`bytes` を参照しない
- **THEN** 読み口が読んだ量は 1 MiB 未満

#### Scenario: 読み口で開いた文書に追記できる

- **WHEN** 読み口で開いた文書に、`appendUpdateTo` でオブジェクトを 1 つ追記する
- **THEN** 書き出したファイルを `Uint8Array` で開き直すと、追記したオブジェクトと元のオブジェクトの両方を解決できる

#### Scenario: 追記分だけで書く経路は元のファイルを変えず、全体を読まない

- **WHEN** 8 MiB の詰め物のストリームを持つファイルを読み口で開き、`appendUpdateSection` でオブジェクトを 1 つ追記する
- **THEN** 返るのは追記するバイト列だけで、元のファイルのバイト列は書き換わらず、`bytes` は参照されない（読み口が読んだ量は 1 MiB 未満）
