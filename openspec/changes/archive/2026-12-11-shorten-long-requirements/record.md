# record: shorten-long-requirements

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。提案の段階の記録で、取り込みの後に書き足します。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / spec-ids 0.5.0 / normativepdf 0.12.0（版は上げない）/ Claude（claude.ai、モデル claude-fable-5-2）/ 2026-12-11 |
| きっかけ | `openspec validate --all` の 500 字超の警告 3 件。引き継ぎの「残っている小さな項目」 |
| PR の切り方 | 1 本（`spec/shorten-long-requirements`、`implementation: none`）。提案 → 承認 → archive |
| 提案の前の測定 | 本文の長さ: FILE-008 562 字、STRUCT-009 519 字、STRUCT-013 542 字 → 493・489・482 字。「（SHALL）」の数は 7・8・6 で、前後で同じ |
| 採らなかった案 | 分ける案。FILE-008 を 3 つ、STRUCT-009・013 を 2 つずつに分け、Scenario を新しい要求（FILE-012・013、STRUCT-017・018）へ移す差分を書いた。`openspec validate --all` は、MODIFIED が Scenario を落とすことを 3 件ともエラーにした（`omits scenario(s) the current spec still has`）。`spec-ids next` は番号を表示するだけで予約しないので、この 4 つの番号は使われていない |
| 使い捨ての複製での確認 | `openspec/` を `/tmp` に複製し、`approved`・`pr` を仮に埋めて `openspec archive` を回した。`validate --all` は 6 件とも通り、警告は 0 件 |
| 人が判断した箇所 | 2026-12-11。「人が判断すること」は、提案の案のまま承認された（承認の commit `fde0e9c`） |
| 取り込み | 正本の 3 つの要求の本文を、差分の MODIFIED の文に置き換えた（`openspec archive` が書いた結果と同じ。変わった行は本文の 3 行だけ）。`openspec validate --all` は 6 件とも通り、500 字超の警告は 0 件。`spec-ids check`・`spec-ids pr-scope` は終了コード 0 |
| 手順の誤り | 最初、同じブランチで `openspec archive` を回して push した。`spec-ids pr-scope` は、仕様 PR（`spec/*`）では `openspec/changes/archive/` への追加を通さず、`openspec/changes/<id>/proposal.md` が無いことも違反にする（`implementation: none` で通るのは、`openspec/changes/<id>/` と `openspec/specs/` の変更）。提案の段階では `pr-scope.mjs` を読んだだけで、archive した状態で回していなかった。push の前の確認も `;` でつないでいて、`pr-scope` が終了コード 1 を返したのに push した。archive の commit を打ち消し、正本だけを取り込む形に直した。変更フォルダを archive へ移すのは、マージの後の別の PR になる |
