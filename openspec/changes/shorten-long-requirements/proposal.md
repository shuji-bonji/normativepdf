---
approved: 2026-12-11
pr: 15
implementation: none
targets: [file, struct]
---

# Proposal

本文が 500 字を超える要求 3 件（FILE-008、STRUCT-009、STRUCT-013）の文を詰めて、500 字以下にします。要求の数・仕様 ID・Scenario・テスト・ライブラリの振る舞いは変えません。

## Why

`npx openspec validate --all` が、この 3 件に「Requirement text is very long (>500 characters)」の警告を出しています（検査は通ります）。警告が出たままだと、新しい警告が増えたときに気づきにくくなります（normativepdf#12 で、`Totals` の行だけを読んで見落としました）。

本文の長さ（見出しの次の行から最初の Scenario の手前まで）は次のとおりです。

| 要求 | 今 | この変更の後 |
| --- | ---: | ---: |
| FILE-008 | 562 字 | 493 字 |
| STRUCT-009 | 519 字 | 489 字 |
| STRUCT-013 | 542 字 | 482 字 |

## What Changes

3 件とも MODIFIED です。「（SHALL）」の付いた文の数と、引いている条項番号は、変更の前後で同じです。Scenario は 1 字も変えません。

| 要求 | 詰めた箇所 |
| --- | --- |
| FILE-008 | 「相互参照ストリームを指すファイルでは、そのストリームの辞書を」→「相互参照ストリームを指すときは、その辞書を」。「フィルターと予測子のかかったストリームを展開して読み」→「フィルターと予測子を解いて読み」。「オブジェクトストリームの中のオブジェクト」の 2 回目を「圧縮オブジェクト」（§7.5.7 NOTE 2 の compressed object）に。「`/W` の要素が 0 の欄は既定値で読み（世代番号の既定は 0）」→「`/W` の幅が 0 の欄は既定値で読み（世代番号は 0）」。暗号化の文は「trailer に `/Encrypt` がある文書で、その暗号化辞書から復号器を作れないときは、オブジェクトストリームの暗号文をフィルターに渡して失敗させるのではなく、暗号化の条文（§7.6.2 Table 20）を名指しして断る」→「trailer の `/Encrypt` から復号器を作れないときは、暗号文をフィルターに渡さず、§7.6.2 Table 20 を名指しして断る」 |
| STRUCT-009 | 冒頭の「鍵と値を受け取り、」を外す。「その葉や祖先の `/Limits` の外にあるときは、その葉から根の手前までの `/Limits` を、新しい最小か最大に直す」→「葉や祖先の `/Limits` の外にあるときは、根の手前までの `/Limits` を新しい最小か最大に直す」。「書き換えるオブジェクトの一覧」→「書き換えの一覧」。「同じ鍵の項目がすでにあるときは」→「同じ鍵の項目があるときは」 |
| STRUCT-013 | `/ParentTreeNextKey` と「親ツリーの」の繰り返しを外す（「無いとき」「整数でないとき、または最大の鍵以下のとき」「`/ParentTree` が無い根に足すとき」） |

## 変わる振る舞い

ありません。

## 変わらない振る舞い

- `src/`・`tests/`・公開 API（`src/index.ts` の export）・版（0.12.0）
- 仕様 ID とテスト名の対応（`npx spec-ids check` の結果は 47 ID のまま）

## 対象外

- 500 字以下の要求の文面
- pdf-writer-mcp の 500 字を超える要求 4 件（pdf-writer-mcp の側で、同じ名前の変更として出します）

## Capabilities

### New Capabilities

なし。

### Modified Capabilities

- `file`: FILE-008 を MODIFIED
- `struct`: STRUCT-009・013 を MODIFIED

## Impact

- `openspec/specs/file/spec.md`・`openspec/specs/struct/spec.md`（archive で取り込み）

## 人が判断すること

1. **詰めるか、分けるか。** これまでの引き継ぎは「分ける」と書いていました。OpenSpec 1.14.1 は、MODIFIED の要求が今の正本にある Scenario を 1 つでも落とすと、`validate` と `archive` をエラーで止めます（「a MODIFIED requirement replaces the whole block, so archive refuses to drop them」。2026-12-11 に、Scenario を新しい要求へ移す差分を書いて確かめました）。分けるには、元の要求を REMOVED にして、残す部分にも新しい ID を採ることになります（一度使った番号は再利用しないので、FILE-008・STRUCT-009・STRUCT-013 は欠番になり、テスト 32 件の名前が変わります）。案は「詰める」です
2. **詰めた文で、意味が変わった箇所が無いか。** 上の表の言い換えを読んで確かめてください。迷った箇所は 2 つです
   - FILE-008 の「圧縮オブジェクト」。1 回目に「（オブジェクトストリームの中のオブジェクト）」と添えています
   - STRUCT-009 の冒頭から「鍵と値を受け取り、」を外したこと。関数が鍵と値を受け取ることは、続きの「鍵が…葉に…項目を入れる」から読める、と考えました
3. **版。** 上げない案です（CHANGELOG に書く項目もありません）
