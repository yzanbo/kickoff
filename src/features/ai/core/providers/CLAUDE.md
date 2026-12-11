# プロバイダーの実装（`features/ai/core/providers`）

AI ごとの CLI・SDK のつなぎ方。共通の型は `types.ts`、共有は `shared/`。

## 地図
| AI | 動かし方 | 外の形を写す所（確かめた版） |
|---|---|---|
| `claude/` | Agent SDK の `query` | `wire.ts`（`TESTED_VERSION`）・`internals.ts`（会話記録の場所・環境変数） |
| `codex/` | `codex app-server`（`stdioRpc.ts`。違いは `codex/CLAUDE.md`） | `protocol.ts`（`TESTED_VERSION`） |
| `copilot/` | `@github/copilot-sdk` | `sdk.ts`（使うときに `import()`） |
| `acp/`・`cursor/`・`gemini/` | ACP（違いは `AcpProviderSpec`・`acp/CLAUDE.md`） | `protocol.ts`・`gemini/provider.ts` の `TESTED_VERSION` |

## 決まり
- SDK・外の CLI の形を読むのは上の 1 ファイルだけ（構造の検査 `ai-*`）。版を上げたら写した形と見比べる。
- 守り: Claude はフック（ツールは PreToolUse、スキルの本文のシェルは断るだけの PreSkillShellCommand）、聞いてくる CLI は `guard` → `byMode`（`permissionMode.ts`）。Codex は承認を `on-request` にしてフックで当て、砂場は権限プロファイル（`codex/CLAUDE.md`）。効かなければ始めない（`HOOK_INACTIVE`・`PERMISSIONS_INACTIVE`）。ACP はモードを「毎回聞く」か `plan` にして権限の頼みで当てる（Gemini は `acp/sandbox.ts` で包む）。
- 見せないノートと保存先（`store`。例外は `storeGuardOf`）は Claude・Gemini・Codex の砂場で読みも止める（ほかは門だけ）。Claude は例外を `allowRead` で戻す。書きは戻せないので、書ける場所が保存先を含めば中の項目 `unwritable` を止める。見せないノートは deny にも。
- 設定は各 CLI と同じく読む（Claude は `settingSources`、Codex は config.toml を書き換えずスレッドの上書き）。作業場所の MCP を止める（`stoppedMcps`。Claude は `disabledMcpjsonServers`、Codex は表を写して `enabled = false`）のは `*/projectMcps.ts`、様子（`mcpStatus`）は `*/mcpStatus.ts`。モデル・深さは決めていなければ指定しない。
- 鍵は引数・環境変数に載せない（ACP の MCP は `mcpCapabilities.http` のときだけ）。Codex の API キーは `CODEX_API_KEY`（ログインの API は使わない）。Gemini は agy のログインか API キー（`acp/auth.ts`）。

## 落とし穴
- 中断済みの signal は後から登録しても知らせが来ない（起動の途中は `turnLifecycle.ts` が先に見る）。
- Claude: 入力を閉じるのは `session_state_changed` の `idle` で裏の作業がないとき（`result` だけでは閉じない）。`promptId` を渡す（巻き戻しの目印）。送るたびの文脈は `turnContextHook`。承認の待ち時間は `APPROVAL_WAIT_S`。圧縮は要約の `compact` を先に出す。
- Claude: `auto_mode_unchecked` の拒否による is_error の success は断った訳を失敗の理由に（`turnTracker.ts`）。`unfinished_at_resume` は記録しない（前の作業は終わりで閉じた）。
- Claude の実行の外（使用枠・モデル・/ のコマンド）は送らないセッション `withIdleSession`。使用枠とプラン種別は SDK の実験的な API だけで取る。`askOnce` は空の一時フォルダで動かす。分岐は直近の区切りだけを写す。
- Copilot: ランタイムの環境から GitHub のトークンを外す。使用枠は実験的な `account.getQuota` だけ（SDK の認証に触れない）。短い用事は `withClient`（使用枠は期限付き）。
- Gemini: 使用枠は `agy usage --json`（`gemini/usage.ts`）。
- 実際の推論の深さ（`actual_effort`）は Claude がフックの `effort`、Codex が開いた応答と `thread/settings/updated`（`effort.ts`）。
- `tell` は受け付けた時点で true（記録も残る）。届かなければ `tellFailedNotice` で知らせる。
- テスト: `contract.test.ts`・隣の `*.test.ts`。
