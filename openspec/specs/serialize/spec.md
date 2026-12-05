---
spec_id: NORMATIVEPDF
approved: 2026-12-06
pr: 9
introduced_by: allocate-large-xref
---
# serialize

## Purpose

`src/serialize/` の層（`ByteWriter`・`writeObject`・`writeFile`・`appendUpdate`・`appendUpdateTo`・`buildObjectStream`・`buildXrefStream`・`encryptPdf`）が、COS のオブジェクトをバイト列に書き、ファイル全体か増分更新として書き出す方法を定めます。
ISO 32000-2 §7.5（ファイルの構造）を書き出す側から写した層です。増分更新は、元のバイト列をそのまま残し、変更・置換・削除したオブジェクトの項目だけを持つ相互参照の節と trailer を後ろに足します（§7.5.6）。

この初版は、change `allocate-large-xref`（#8）の要求 1 件（SERIALIZE-001）だけで起こしたものです。
起こした範囲は `tests/large-xref.test.ts` の `appendUpdateTo`（`xref: 'stream'`）の 1 件です。`tests/truncated-history.test.ts` の書き出しの拒否・番号の割り当ての節と、ほかの書き出しの振る舞いは、まだ起こしていません。
§7.5.6 は pdf-spec-mcp（`iso32000-2`）で原文を確かめました。

## できないこと

- 書き出したファイルが規格に適合しているかを判定すること（採点は pdf-verify-mcp の仕事）

## Requirements

### Requirement: SPEC-NORMATIVEPDF-SERIALIZE-001 増分更新の相互参照ストリームの番号は、項目の数にかかわらず求める

`appendUpdateTo()` に `xref: 'stream'` を渡したときは、相互参照表の項目の数にかかわらず、例外を投げずに増分更新を書く（SHALL）。相互参照ストリーム自身の番号は、読めた相互参照表の番号・書くオブジェクトの番号・消すオブジェクトの番号のすべてより大きい（SHALL）。最大の番号を求めるのに、項目の数に比例する数の引数を 1 つの関数呼び出しに渡さない（SHALL）。

#### Scenario: 項目が 30 万ある文書にも、相互参照ストリームの形で増分更新を書ける

- **WHEN** 300,000 個のオブジェクトを書いて保存した文書に、`xref: 'stream'` で 1 つのオブジェクトを書き換える増分更新を書く
- **THEN** 例外を投げず、書いた増分更新を開き直すと、相互参照ストリームの番号は元の相互参照表のどの番号よりも大きい
