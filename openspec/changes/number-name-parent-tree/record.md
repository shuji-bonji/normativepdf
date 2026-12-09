# record: number-name-parent-tree

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。提案の段階の記録で、実装の後に書き足します。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / spec-ids 0.5.0 / normativepdf 0.10.2 → 0.11.0（案）/ Claude（claude.ai、モデル claude-fable-5-2）/ 2026-12-09 |
| きっかけ | ADR-0011 の決定 6 の 1 段目。pdf-writer-mcp#41（親ツリーが `/Kids` の形の文書で、項目を足すと親ツリーが 1 項目の木に置き換わる） |
| PR の切り方 | 未定（案は 1 本。提案 → 承認 → 実装 → archive） |
| 人が判断した箇所 | 未（proposal.md の「人が判断すること」10 点） |
| 仕様の確認 | pdf-spec-mcp（`iso32000-2`）で §7.9.6・§7.9.7・§14.7.5.4 の全文と要求の一覧、§14.7.2 Table 354、§7.7.4 Table 32 を読んだ。「lexical order」の定義、葉の大きさの上限、`/ParentTreeNextKey` が無いときの鍵の決め方は、条文に無かった |
| 提案の前の測定 | 使い捨てのスクリプト（リポジトリに入れていない）で、dist の `parsePdf` と `resolve` を使い、コーパス 2,917 件と S1000D Issue 4.2 の数の木・名前の木を歩いた。結果は proposal.md の「測定」。S1000D Issue 4.2 の親ツリーの数（節 429・葉 416・深さ 2・項目 12,895・鍵 0〜13325・`/ParentTreeNextKey` 13326）は、ADR-0011 の pikepdf での値と一致 |
| 提案の前に分かったこと | (1) コーパスに `/Kids` の形の親ツリーは 0 件。(2) `/EmbeddedFiles` が `/Kids` の形の検体がコーパスに 1 件ある（Isartor test suite manual.pdf）。(3) `/ParentTreeNextKey` は Table 354 で Optional で、591 件のうち 152 件に無い。(4) `openspec/config.yaml` の context の一文が、読む側の方針と合わない |
| 仕様と実装のずれ | 未 |
| 受入テスト | 未 |
| 測っていないもの | `/ParentTreeNextKey` が無い 152 件で、親ツリーの最大の鍵より大きい `/StructParent(s)` を持つオブジェクトがあるか。暗号化文書の名前の木（鍵は復号した後のバイト列で比べる想定。検体で確かめていない）。`spec-ids pr-scope` が `docs/adr/` の追加を通すか |
| 実装後に仕様を読み返した回数 | 未 |
