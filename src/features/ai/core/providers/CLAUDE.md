# プロバイダーの実装（`features/ai/core/providers`）

AI ごとの CLI・SDK のつなぎ方。共通の口は `types.ts`、共有の小物は `shared/`。

## 地図
| AI | 動かし方 | 寄りかかる所（外の形を写す 1 ファイル・確かめた版） |
|---|---|---|
| `claude/` | Agent SDK の `query` | `wire.ts`（`TESTED_VERSION`）・`internals.ts`（会話記録の場所・環境変数） |
| `codex/` | `codex app-server`（`stdioRpc.ts`） | `protocol.ts`（`TESTED_VERSION`） |
| `copilot/` | `@github/copilot-sdk` | `sdk.ts`（SDK を読む唯一の所。使うときに `import()`） |
| `acp/`・`cursor/`・`gemini/` | Agent Client Protocol（違いは `AcpProviderSpec`。決まりは `acp/CLAUDE.md`） | `protocol.ts`・`gemini/provider.ts` の `TESTED_VERSION` |

## 決まり
- SDK・外の CLI の形を読むのは上の 1 ファイルだけ（構造の検査 `ai-*`）。版を上げたら写した形と見比べる。
- 守り: Claude はフック（ツールは PreToolUse、スキルの本文のシェルは PreSkillShellCommand。後者で効くのは断るだけ）、聞いてくる CLI は `guard` → `byMode`（`permissionMode.ts`）。Codex は承認を `on-request` にしてフックで当て、フックが有効にならなければ始めない（`HOOK_INACTIVE`）。ACP はモードを「毎回聞く」か `plan` にして権限の頼みで当てる（Gemini は `acp/sandbox.ts` で包む）。
- AI に見せないノートは、Claude は砂場の `denyRead`（`deniedReadDirs`）と権限の deny（門の `hiddenDirs` を `toDeniedTools` で Read・Edit に。Grep・Glob の結果からも外れる）、Gemini は包んだ砂場でも断る。Codex 等は門だけ。
- 設定は各 CLI と同じく読む（Claude は `settingSources`、Codex は config.toml を書き換えずスレッドの上書きで渡す）。モデル・深さは決めていなければ指定しない。
- 鍵は引数・環境変数に載せない（ACP の MCP は `mcpCapabilities.http` のときだけ）。Codex の API キーは `CODEX_API_KEY`（ログインの口は使わない）。Gemini は agy のログインか API キー（`acp/auth.ts`）。

## 落とし穴
- 中断済みの signal は後から登録しても知らせが来ない（起動の途中の止めは `turnLifecycle.ts` が `signal.aborted` を先に見る）。
- Claude: 入力を閉じるのは `session_state_changed` の `idle` で裏の作業がないとき（`result` だけでは閉じない）。`promptId` を渡す（巻き戻しの目印）。送るたびの文脈は `turnContextHook`。承認の待ち時間は `APPROVAL_WAIT_S`。圧縮では要約の `compact` を先に出す。
- Claude の実行の外（使用枠・モデル・ファイルを戻す）は送らないセッション `withIdleSession`。使用枠とプラン種別は SDK の実験的な使用状況 API だけから取る。`askOnce` は空の一時フォルダで動かす。分岐は直近の区切りだけを写す。
- Codex: 使用枠は短命の app-server の `account/read` と `account/rateLimits/read`。作業フォルダの信頼は毎回 `trusted` で伝える（入れ子で渡す）。断った理由は `turn/steer` で伝える。
- Copilot: ランタイムの環境から GitHub のトークンを外す。使用枠はチャットと同じ SDK のログインで、実験的な `account.getQuota` だけで取る（SDK 内の認証には介入しない）。短い用事は `withClient` で起動・終了し、使用枠には起動からの期限を設ける。
- Gemini: 使用枠は `agy usage --json`（`gemini/usage.ts`。決まりは `acp/CLAUDE.md`）。
- 実際の推論の深さ（`actual_effort`）は、Claude がフックの `effort`（`claude/effortHook.ts`）、Codex が開いた応答と `thread/settings/updated`（`codex/effort.ts`）。
- `tell` は受け付けた時点で true を返す（記録も残る）。あとで届かなかったら `tellFailedNotice` で知らせる。
- テスト: `contract.test.ts`・隣の `*.test.ts`。
