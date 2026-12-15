# プロバイダーの実装（`features/ai/core/providers`）

AI ごとの CLI・SDK のつなぎ方。共通の型は `types.ts`、共有は `shared/`、CLI 更新時の MCP 実機疎通プローブは `../mcpProbe/`。

## 地図
| AI | 動かし方 | 外の形を写す所（確かめた版） |
|---|---|---|
| `claude/` | Agent SDK の `query`（`claude/AGENTS.md`） | `wire.ts`（`TESTED_VERSION`）・`internals.ts`（記録の場所・環境変数） |
| `codex/` | `codex app-server`（`stdioRpc.ts`・`codex/AGENTS.md`） | `protocol.ts`（`TESTED_VERSION`） |
| `copilot/` | `@github/copilot-sdk` | `sdk.ts`（使うとき `import()`） |
| `acp/`・`cursor/`・`gemini/` | ACP（`AcpProviderSpec`・`acp/AGENTS.md`） | `protocol.ts`・`gemini/provider.ts`（`TESTED_VERSION`） |

## 決まり
- SDK・外の CLI の形を読むのは上の 1 ファイルだけ（構造検査 `ai-*`）。版を上げたら写した形と見比べ、`TESTED_VERSION` を上げる際は砂場外で `npm run probe:mcp` を流し（`docs/dev-guide.md`）、`tool_use`・`tool_result`・権限判定を確かめる。
- 守り: Claude はフック（PreToolUse・断るだけの PreSkillShellCommand）、聞いてくる CLI は `guard` → `byMode`（`permissionMode.ts`）。Codex は承認 `on-request` ＋フック＋権限プロファイル（`codex/AGENTS.md`）。効かなければ始めない（`HOOK_INACTIVE`・`PERMISSIONS_INACTIVE`）。ACP は「毎回聞く」か `plan` で権限の頼みを受け、Gemini は `acp/sandbox.ts` で包む。
- 守る置き場（`shared/protectedPlaces.ts`。AI 設定と git フック・設定）はどの AI でも砂場で書かせない。ファイル変更は権限モードに関係なく Claude・Codex はカードで聞き（Claude 自身の置き場は Claude Code 判定役）、agy は断る。
- 守る置き場は macOS が大小文字（ſ 等）を区別しないため畳んで比べる（`foldPlacePath`。Seatbelt も区別しない）。agy の砂場は上のフォルダの名前変更・削除も止める（Claude と同じ）。
- 見せないノートと保存先（`store`・例外は `storeGuardOf`）は Claude・Gemini・Codex の砂場で読みも止める（ほかは門だけ）。Claude は例外を `allowRead` で戻し、書きは戻せないため保存先内の `unwritable` を止める。見せないノートは deny にも。
- 設定は各 CLI と同じく読む（Claude `settingSources`、Codex スレッド上書き）。作業場所の MCP 停止（`stoppedMcps`。Claude `disabledMcpjsonServers`、Codex `enabled = false`）は `*/projectMcps.ts`、様子は `*/mcpStatus.ts`。モデル・深さは未指定なら送らず `effortWithin` で寄せる。
- 鍵は引数・環境変数に載せない（ACP の MCP は `mcpCapabilities.http` のみ）。Codex API キーは `CODEX_API_KEY`（ログイン API 不使用）。Gemini は agy ログインか API キー（`acp/auth.ts`）。

## 落とし穴
- 中断済み signal は後から登録しても発火しない（起動途中は `turnLifecycle.ts` が確認）。
- Copilot: 環境から GitHub トークンを外し、`memory: { enabled: false }` と `memory` 拒否でメモリ無効化。使用枠は `account.getQuota`（認証に触れない）、用事は期限付き `withClient`。
- Gemini: 使用枠は `agy usage --json`（`gemini/usage.ts`）。
- `actual_effort` は Claude がフック `effort`、Codex は開いた応答と `thread/settings/updated`（`effort.ts`）。
- `tell` は受付時点で true、届かなければ `tellFailedNotice`。テスト: `contract.test.ts`・隣の `*.test.ts`。
