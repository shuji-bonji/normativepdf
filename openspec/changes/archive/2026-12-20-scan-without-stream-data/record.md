# record: scan-without-stream-data

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / normativepdf 0.13.0 → 0.13.1（案）/ Claude（claude.ai、モデル claude-opus-5-5）/ 2026-12-20 |
| きっかけ | shuji-bonji/pdf-agent-stack#74。pdf-writer-mcp の INCREMENTAL-UPDATE-005（増分更新を大きさの上限から外す）の実装前の計測で、読み口で開いても 199 MiB の文書で約 500 MiB を使った。原因は `#scanReferences` と `checkPageTree` の `/Contents` |
| PR の切り方 | 仕様 PR #19（`spec/scan-without-stream-data`）→ 承認・マージ（2026-12-20 12:14 JST）→ 実装 PR（`feat/scan-without-stream-data`） |
| 人が判断した箇所 | 2026-12-20 11:23 JST: 本人がカードで「normativepdf を直し対象を 4 つに」を選んだ。proposal の 3 点（ストリームの本体の誤りを `allocate` で見つけなくなる・0.13.1・writer の順番）は #19 の承認で確認 |
| 受入テスト | 変更の前は 722 件。`tests/append-update-section.test.ts` に 4 件（DOC-003 が 1 件、DOC-004 が 3 件: 8 MiB の内容ストリーム・空の `/Contents` の配列・重ねた `/Contents`）。`src/` を main に戻すと DOC-003 と DOC-004 の 8 MiB の 2 件が落ちる（残り 2 件は今までの振る舞いを確かめるもの） |
| 実装の形 | `parseIndirectObjectHead`（`obj` の後の値までを読み、`stream` の前で止まる）を `parseIndirectObject` から切り出した。`PdfDocument.getObjectHead` はそれで読み、キャッシュに入れない。キャッシュ済み・圧縮・free・世代違い・鍵の無い暗号化文書は `getObject` に任せる。復号は `transform` と同じ（相互参照ストリームの辞書は復号しない、Table 20） |
| コーパス | veraPDF-corpus（2,907 件、lock の commit）と pdf20examples で、`allocate` と `appendUpdateSection` の結果を 0.13.0 と比べた。2,908 件が同じ。違う 6 件はすべてストリームの本体が壊れた検体で、0.13.0 は `ParseError`、この版は番号と追記分を返す（proposal の判断 1） |
| 独立した実装での確認 | pikepdf 10.18.5: 8 MiB の内容ストリームを持つ文書（相互参照表・相互参照ストリーム）を読み口で開き、カタログを書き換えた追記分をつないだファイルを開いて、`/Lang` を引けた。`check_pdf_syntax` の指摘なし |
| writer での計測 | この版の dist を pdf-writer-mcp（ブランチ `feat/lift-size-limit-incremental`、上限 100 MiB）に入れて測った。199 MiB（画像 2,000）・157 MiB（150 MiB の内容ストリーム）の署名付き検体で、set_metadata・add_annotation・add_bookmarks・attach_file は 101〜108 MiB。stamp_page_numbers・add_watermark・ensure_tagged は前者で 102〜104 MiB、後者で 444〜473 MiB。ensure_pdfa は 456〜543 MiB |
| CI の一覧 | typecheck・test（726 件）・check（biome）・build・`openspec validate --all --strict`・`spec-ids check` |
| 測っていないもの | `roundtrip:survey`（qpdf の CLI がこの環境に無い） |
