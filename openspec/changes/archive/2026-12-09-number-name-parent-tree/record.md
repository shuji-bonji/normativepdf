# record: number-name-parent-tree

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / spec-ids 0.5.0 / normativepdf 0.10.2 → 0.11.0（案）/ Claude（claude.ai、モデル claude-fable-5-2）/ 2026-12-09 |
| きっかけ | ADR-0011 の決定 6 の 1 段目。pdf-writer-mcp#41（親ツリーが `/Kids` の形の文書で、項目を足すと親ツリーが 1 項目の木に置き換わる） |
| PR の切り方 | 1 本（`feat/number-name-parent-tree`、PR #12）。提案 → 承認 → 実装 → archive |
| 人が判断した箇所 | proposal.md の「人が判断すること」10 点を、案のとおり承認（2026-12-09）。9 番（ADR-0011 のファイル）は、この PR に入れ、状態を Accepted にする。実装の後の判断（2026-12-09）: (1) qpdf との鍵の順の違いが分かった後も、STRUCT-003（バイトの順）は変えない。(2) 下の「仕様に無い振る舞い」4 件は、実装のとおりでよい。(3) 版は 0.11.0 |
| 仕様の確認 | pdf-spec-mcp（`iso32000-2`）で §7.9.6・§7.9.7・§14.7.5.4 の全文と要求の一覧、§14.7.2 Table 354、§7.7.4 Table 32 を読んだ。「lexical order」の定義、葉の大きさの上限、`/ParentTreeNextKey` が無いときの鍵の決め方は、条文に無かった |
| 提案の前の測定 | 使い捨てのスクリプト（リポジトリに入れていない）で、dist の `parsePdf` と `resolve` を使い、コーパス 2,917 件（作業用の 3 件を含む）と S1000D Issue 4.2 の数の木・名前の木を歩いた。結果は proposal.md の「測定」 |
| 受入テスト | `tests/number-tree.test.ts` 43 件・`tests/name-tree.test.ts` 10 件・`tests/parent-tree.test.ts` 22 件。検体は `tests/helpers/key-trees.ts`（オブジェクトの番号から値への対応表。`resolve` が例外になるオブジェクトと、`resolve` に渡された番号の記録を持つ）。ファイルを通る経路は 1 件（`PdfDocumentEditor` で書き換えを当てて保存し、`parsePdf` で開き直す） |
| 🔴 手順のずれ | tasks.md の 2.5（実装の前にテストが落ちることを確かめる）をしていない。実装を先に書き、テストは書いた時点ですべて通った。代わりに、実装を 1 か所ずつ逆にした 48 通り（検出を外す、`/Kids` を辿らない、`/Limits` を直さない、鍵の比べ方を逆にする、など）で 3 つのテストファイルを回し、48 通りすべてで 1 件以上が落ちることを確かめた。最初の回で落ちなかったのは 1 通り（`/ParentTreeNextKey` が最大の鍵と等しい場合。別の経路の例外で同じ型の例外になっていた）で、テストを直した。鍵を引く側の循環と深さの上限はテストが無かったので足した |
| テスト | `npm test` 623 → 698 件 |
| コーパス（読む側） | クラウドの作業環境の 2,914 件（pdf20examples 7・veraPDF-corpus 2,907。作業用の 3 件は無い）を、実装した `readParentTree`・`readNumberTree`・`readNameTree` で読み直した。`/ParentTree` 590（`/Kids` の形 0、最大 30 項目、空の `/Nums` 22）、`/PageLabels` 2、`/IDTree` 98（`/Kids` 1）、`/EmbeddedFiles` 54（`/Kids` 1、根が直接オブジェクト 2）、`/Dests` 8（`/Kids` 1）、`/JavaScript` 11、`/AP` 11、`/AlternatePresentations` 1。記録は `no-kids-no-entries` の 9 件だけ（`/EmbeddedFiles` 6・`/IDTree` 3）。`/ParentTreeNextKey` は無い 152・整数 438、`next-key-*` の記録 0。提案の表との差は、作業用の 3 件に構造木の根を持つ文書が 1 件あることによる 1 件ずつ（591 → 590、439 → 438）だけ |
| S1000D Issue 4.2（書く側） | `addToParentTree` を当てて `save()`。払い出した鍵 13326（`/ParentTreeNextKey` から）。書き換えたオブジェクトは 3 つ（最後の葉 68670・その親 68606・構造木の根 68591）。保存したファイルを開き直すと、節 429・葉 416・深さ 2・項目 12,896・最大の鍵 13326・`/ParentTreeNextKey` 13327・記録 0。鍵 13326 は引ける。鍵 29（入力に無い）は「項目が無い」。親ツリー全体を読むのに 221 ms、足すのに 22 ms（Linux x64、Node 22、各 1 回） |
| 独立した実装 | pikepdf 10.16.0（qpdf 11.9.0）の `NumberTree` で、入力は 12,895 項目・節 429・葉 416・`/ParentTreeNextKey` 13326、出力は 12,896 項目・節 429・葉 416・13327。どちらも鍵は昇順で重複なし。`qpdf --check` は出力に何も報告しない。節の数は pikepdf のオブジェクトを `/Kids` で降りて数えた（このライブラリの歩き方を使っていない） |
| `/EmbeddedFiles` が `/Kids` の形 | Isartor test suite manual.pdf（根 279 → 葉 280 → 1 項目。鍵は UTF-16BE の `Press Quality.joboptions`）に `insertIntoNameTree` で 1 項目足した。書き換えは葉 280 だけ。保存して開き直すと 2 項目・記録 0・根は `/Kids` だけ。`qpdf --check` は何も報告しない |
| 🔴 実装の後に分かったこと | **qpdf は名前の木の鍵を、Unicode に解いた後の順で比べる。** 上の検体に ASCII の鍵（`added-by-normativepdf.xml`）をバイトの順で足すと（`61…` が `FE FF…` の前）、このライブラリは記録なしで読み、両方の鍵を引けるが、pikepdf の `key in NameTree` は **2 つの鍵の両方で False** を返した（列挙は 2 件とも返す）。同じ名前を UTF-16BE で足すと、pikepdf も 2 つとも引けた。鍵の符号化が木の中でそろっていれば、2 つの順は実用上一致する。R-7.9.6-11 は「一貫していれば、どの符号化でもよい」。このライブラリは鍵を解かないので、そろっているかを確かめられない。**呼び出し側（pdf-writer-mcp の `attach_file`）が、木にすでにある鍵と同じ符号化で鍵を作る必要がある。** `name-tree.ts` の冒頭と CHANGELOG に書いた。STRUCT-003 の要求（バイトの順）は変えない（2026-12-09 の判断） |
| ADR-0011 のファイル | 手元で未追跡だったファイルは、2026-12-09 12:50 の時点で手元のリポジトリに無かった。この PR に入れたものは、同じ日の 09:20 に読んだ全文から起こし直し、状態・決定 3 と 4 への追記・「1 段目の実装で分かったこと」・受入の状態・「測っていないこと」を書き足したもの |
| 仕様と実装のずれ | 0 件（上の qpdf との違いは、仕様どおりの実装と別の実装の違い） |
| エージェントが仕様に無い振る舞いを実装した件数 | 4 件。(1) 根が無い（null）ところに足すと、根が項目 1 つを持つ新しい木を返す（STRUCT-013 の「`/ParentTree` が無い」に使う。数の木・名前の木の関数としては仕様に書いていない）。(2) 根の `/Kids` が空の配列の木に足すと、根が `/Kids` を持たず項目を持つ形にする。(3) `lookupParentTree` は、配列の要素が null のとき「値の形が合わない」を返す。(4) `compareNameTreeKeys` を公開した（呼び出し側が鍵を並べるときに同じ順を使えるように） |
| 公開 API | 増えたもの: 関数 13（提案の 12 と `compareNameTreeKeys`）、例外 3（`NumberTreeError`・`NameTreeError`・`ParentTreeError`）、定数 3（`TREE_ANOMALY_KINDS`・`PARENT_TREE_ANOMALY_KINDS`・`MAX_TREE_DEPTH`）、型 16。減ったもの・変わったものは無い |
| 門番 | `corpus:survey` 2886/2907、`roundtrip:survey`（qpdf）2881、どちらも基準線と一致。`dependencies` は 0 のまま |
| 測っていないもの | (1) pdf-writer-mcp を乗り換えた `add_annotation`（tasks 4.6。pdf-writer-mcp の変更で行う）。(2) `/ParentTreeNextKey` が無い 152 件で、親ツリーの最大の鍵より大きい `/StructParent(s)` を持つオブジェクトがあるか。(3) 暗号化文書の名前の木。(4) Acrobat・pdf.js が名前の木の鍵をどの順で比べるか。(5) 項目が数万ある木に続けて足したときの時間（1 回足すたびに木の全体を読む。S1000D Issue 4.2 で 1 回 22 ms）。(6) `roundtrip:survey` の `--mode stream`・`--mode objstm` |
| CI の一覧 | check:engines・typecheck・test・check・`docs:reference`（warning 0）・`openspec validate --all`・`spec-ids check` が終了コード 0。`spec-ids pr-scope` は archive の後に回した |
| 実装後に仕様を読み返した回数 | 1 回 |
