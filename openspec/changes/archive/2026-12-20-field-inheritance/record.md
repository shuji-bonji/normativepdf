# record: field-inheritance

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / normativepdf 0.13.1 → 0.14.0（案）/ Claude（claude.ai、モデル claude-opus-5-5）/ 2026-12-21 |
| きっかけ | shuji-bonji/pdf-verify-mcp#48。ウィジェットの `/AS` とフィールドの `/V` を比べる制約を pdf-constraints に書くのに、`/Parent` を上に辿る読みが要る。writer と reader に同じ読みが別々にある |
| PR の切り方 | 仕様 PR #21（`spec/field-inheritance`）→ 承認・マージ（2026-12-21 01:25 JST）→ 実装 PR（`feat/field-inheritance`） |
| 人が判断した箇所 | 2026-12-21 00:49 JST: 本人がカードで「normativepdf に置く」を選んだ（おすすめは pdf-constraints だった）。proposal の 3 点（inheritable の鍵だけ・`Opt` を `FT` で分ける・深さ 256）は #21 の承認で確認 |
| 受入テスト | `tests/field-tree.test.ts` の 10 件（DOC-005 が 6 件、DOC-006 が 4 件）。Scenario の 6 件のほか、自分の値を先に返す・2 段上の `FT`・深さ 256 を超える鎖・未定義の参照の親 |
| 実装の形 | `/Parent` を辿る非同期の生成器 `lineage` に、止まる条件（読めない・2 度目の参照・深さ）をまとめた。`Opt` は同じ生成器で `FT` を引き、`Btn` のときだけ `Opt` を引く。`/Parent` が直接の辞書のとき（Table 226 は間接参照を求める）は参照で循環を判定できないので、深さだけで止める。辞書でない値に解決した `/Parent` は、null と同じく親が無いこととして記録しない |
| 仕様と実装のずれ | DOC-006 は「辞書でない値に解決した `/Parent`」に触れていない。記録しない扱いにしたので、必要なら次の変更で仕様に書く |
| 測っていないもの | コーパスのフォームで、writer・reader の `inherited` と結果を比べてはいない（呼び出し側がまだ無い）。pdf-constraints の制約を書くときに比べる |
| CI の一覧 | typecheck・test（736 件）・check（biome）・build・`openspec validate --all --strict`・`spec-ids check` |
