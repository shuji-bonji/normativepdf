# record: encrypted-append-update

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | OpenSpec 1.14.1 / normativepdf 0.15.0 → 0.16.0（案）/ Claude（claude.ai、モデル claude-fable-5-2）/ 2026-12-25 |
| きっかけ | #25。shuji-bonji/pdf-writer-mcp#95（暗号化した増分更新を、`P` を守る形で実装する）の前提 |
| PR の切り方 | 仕様 PR #26（`spec/encrypted-append-update`）→ 承認のコミット c4a0aa8（2026-12-25）→ 実装 PR（`feat/encrypted-append-update`） |
| 条文 | ISO 32000-2:2020 の §7.4.10・§7.5.5・§7.5.6・§7.5.7・§7.5.8・§7.6.2・§7.6.3・§7.6.4.2〜§7.6.4.4・§7.6.5・§7.6.6・§12.8.2.2・§14.4 を、2026-12-25 に pdf-spec-mcp 0.15.0 で確認（本人の Mac）。§12.8.6 と、2020 年版より後の正誤表は読んでいない |
| 人が判断した箇所 | proposal の「人が判断すること」8 点（対象は V 5・R 6・AESV3、`P` を解釈しない、`Perms` と `P` が合わなくても暗号化器は作る、相互参照の形は呼ぶ側が選ぶ、乱数は必須、`ID` に触れない、名前 `updateEncryptor`、0.16.0）を、#26 の承認で確認。個別の返事はもらっていない |
| 受入テスト | `tests/encrypted-append-update.test.ts` の 17 件（ENCRYPT-001 が 2、002 が 2、003 が 2、004 が 3、SERIALIZE-006 が 4、007 が 1、DOC-007 が 3）。Scenario と 1 対 1 |
| 実装の形 | 鍵は `StandardSecurityHandler` の中に置いたまま、`encryptAesV3(data, iv)` だけを足した。`DocumentDecryptor.updateEncryptor` が対象を検査し、`DocumentEncryptor.forUpdate` に「暗号化する関数」を渡す。`DocumentEncryptor` は鍵を持たない。増分更新は、書く直前にオブジェクトを暗号化器に通す。相互参照ストリームは暗号化器を通らない経路で書く |
| 検出を逆にした確認（GUARDS T-3） | `src/` を変更前に戻すと、17 件のうち 13 件が落ちる。残る 4 件（暗号化されていない文書の `encryption` が無い、`encryptor` を渡さない拒否、`random` を渡さない拒否、暗号化されていない文書で出力が変わらない）は、今までの動作が変わらないことを見る Scenario で、変更前でも通る |
| 独立の読み手（GUARDS T-2） | pikepdf 10.19.0 で暗号化し pyHanko 0.38.2 で署名した検体（作成スクリプトは #25 のコメント）。V 5・R 6 の 12 個（`P` が -4・-1036・-1068・-300・-1324、相互参照が表とストリーム、`EncryptMetadata` false、署名なし）に、テキストフィールドの `/V` の書き換えとストリーム 1 つの追加を増分で書いた。12 個とも `qpdf --check`（11.9.0）がエラーも警告もなし、`qpdf --decrypt` の出力に足した文字列とストリームが平文で現れる、追記した部分に平文は無い。署名つき 11 個は、poppler の `pdfsig` が足す前も後も `Signature is Valid`（後は `Not total document signed`）、pdf-verify-mcp 0.47.1 の `verify_signatures` が足す前も後も `valid`。V 4・AESV2 の 1 個は `EncryptionError` で断る |
| 仕様と実装のずれ | (1) ENCRYPT-003 の `EFF` は、CF に無い名前を指すときも断る（`EFF unresolved`）。読み取りは `EFF` で失敗しない（今までどおり）。(2) SERIALIZE-006 に書いていない検査を 1 つ足した: `appendUpdateTo`・`appendUpdateSection` に渡した `trailer` の `Encrypt` が、文書のものと違うときは断る。(3) 暗号化器は `P` が何であっても作る（`P` = -1324 の検体にも書ける）。仕様どおりで、断るのは使う側 |
| コアの門番 | `corpus:survey` 2886/2907、`roundtrip:survey` 2881（どちらも記録された基準と一致。`--qpdf` は付けていない）。`dependencies` は 0 のまま |
| 測っていないもの | Acrobat での表示。増分でオブジェクトストリームを足すこと。所有者パスワードで開いた文書（`authenticatedAs` が `owner`）への増分。`Perms` と `P` が合わない検体 |
| CI の一覧 | typecheck・test（784 件）・check（biome）・build・`openspec validate --all --strict`・`spec-ids check` |
