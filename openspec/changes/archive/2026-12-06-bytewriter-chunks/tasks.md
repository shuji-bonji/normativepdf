# Tasks

## 1. 受入テスト

- [x] 1.1 `tests/byte-writer-chunks.test.ts`: SERIALIZE-002（1 バイトの書き込み 1,000,000 回で断片 16 個以下）
- [x] 1.2 同: SERIALIZE-003（4 MiB のリテラル文字列を持つ文書を `--max-old-space-size=128` の子プロセスで保存）
- [x] 1.3 変更前の `src/` で 1.1・1.2 が落ちることを確かめる

## 2. 実装

- [x] 2.1 `ByteWriter`: 4 KiB 未満の書き込みを 64 KiB の塊に詰める。4 KiB 以上は参照で持つ。`length` の値は変えない
- [x] 2.2 `writeName`・`writeLiteralString`: 1 バイトごとに配列を作らない
- [x] 2.3 断片の数を読む口を `object-writer.ts` からテスト用に出す（`src/index.ts` からは出さない）
- [x] 2.4 `bytes()` の文書に「渡した後で書き換えてはならない」を書く（2026-12-06 の判断で提案どおり）

## 3. 確かめる

- [x] 3.1 出力のバイト列が変わらない: `npm test`、コーパス（`corpus:parse`・`roundtrip-corpus.mjs`）の出力を変更の前後で SHA-256 比較
- [ ] 3.2 `corpus:survey` の基準線（2886/2907）が変わらない（回していない。読み取りの側は変えていないため。record.md）
- [x] 3.3 pdf-writer-mcp の `delete_pages "1"` を S1000D Issue 7 にかけ、`save()` 中のヒープの最大と時間を測る（ビルドを差し替えて）
- [x] 3.4 CI の一覧（check:engines・typecheck・test・check・`openspec validate --all`・`spec-ids check`）が終了コード 0
- [x] 3.5 CHANGELOG（0.10.2 案。`package.json` の版は上げない）
- [x] 3.6 record.md
