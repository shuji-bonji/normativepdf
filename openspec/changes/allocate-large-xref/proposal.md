---
approved: 2026-12-06
pr: 9
implementation: required
targets: [doc, serialize]
---

# Proposal

## Why

`PdfDocumentEditor.allocate()` と、相互参照ストリームの形の `appendUpdateTo()` が、相互参照表の項目が多い文書で `RangeError: Maximum call stack size exceeded` を投げます（#8）。新しいオブジェクトを 1 つも割り当てられず、増分更新も書けません。

測定（0.10.0、Linux x64、Node 22.23.5、2026-12-06）:

| 文書 | 相互参照表の項目 | `allocate` | `appendUpdateTo(…, { xref: 'stream' })` |
| --- | ---: | --- | --- |
| S1000D Issue 4.2（46,842,545 バイト） | 290,178 | `RangeError` | 確かめていない |
| `PdfDocumentEditor.create()` に 300,000 個のオブジェクトを書いて開き直したもの | 300,003 | `RangeError` | `RangeError` |

pdf-writer-mcp 0.30.1 の `add_annotation` を Issue 4.2 にかけると、この例外で落ちます。

原因は、最大の番号を求めるときに、相互参照表のすべての番号を `Math.max` の引数に展開していることです。関数の引数は呼び出しのスタックに積まれるので、十数万を超えるとスタックが足りなくなります。

- `src/doc/document.ts` の `#floor()`: `Math.max(1, declared, ...this.base.xref.keys())`
- `src/serialize/incremental.ts` の `appendUpdateTo()`: `Math.max(0, ...doc.xref.keys(), ...)`

## What Changes

- 最大の番号を、引数に展開せず、順に比べて求める。返す番号は今と同じ
- capability `doc` と `serialize` の初版を、この 2 つの要求だけで起こす（AGENTS.md「その変更が触るときに初版を起こす」）

### 変わる振る舞い

- 相互参照表の項目が多い文書で、`allocate` と `appendUpdateTo`（相互参照ストリーム）が例外を投げずに番号を返す

### 変わらない振る舞い

- 返す番号（`/Size` と、読めた番号・参照されている番号のすべてより大きい、最小の空き番号）
- 項目が少ない文書での結果

## Capabilities

- `doc`（新設。ADDED: 001）
- `serialize`（新設。ADDED: 001）

## 人が判断すること

- **新しい capability を 2 つ起こすこと。** archive の後、`openspec/specs/doc/spec.md` と `openspec/specs/serialize/spec.md` に front matter（`spec_id: NORMATIVEPDF`・`introduced_by: allocate-large-xref`）と Purpose を書く必要がある
- **版。** 案は 0.10.1（patch）。API は変わらない
