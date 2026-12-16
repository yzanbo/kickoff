# プロバイダーの実装（`features/ai/core/providers`）

AI ごとの CLI・SDK のつなぎ方。共通の型は `types.ts`、共有は `shared/`、MCP の実機確認は `../mcpProbe/`。

## 地図
| AI | 動かし方 | 外の形を写す所（確かめた版） |
|---|---|---|
| `claude/` | Agent SDK の `query`（違いは `claude/AGENTS.md`） | `wire.ts`（`TESTED_VERSION`）・`internals.ts`（会話記録の場所・環境変数） |
| `codex/` | `codex app-server`（`stdioRpc.ts`。違いは `codex/AGENTS.md`） | `protocol.ts`（`TESTED_VERSION`） |
| `copilot/` | `@github/copilot-sdk` | `sdk.ts`（使うときに `import()`） |
| `acp/`・`cursor/`・`gemini/` | ACP（違いは `AcpProviderSpec`・`acp/AGENTS.md`） | `protocol.ts`・`gemini/provider.ts` の `TESTED_VERSION` |

## 決まり
- SDK・外の CLI の形を読むのは上の 1 ファイルだけ（構造の検査 `ai-*`）。版を上げたら写した形と見比べ、`TESTED_VERSION` を上げる際は砂場外で `npm run probe:mcp` を流す（`docs/dev-guide.md`）。
- 守り: Claude はフック（PreToolUse・スキル本文シェル拒否 PreSkillShellCommand）、聞く CLI は `guard` → `byMode`（`permissionMode.ts`）。Codex は `on-request` とフック、砂場は権限プロファイル（`codex/AGENTS.md`）。効かなければ始めない（`HOOK_INACTIVE`・`PERMISSIONS_INACTIVE`）。ACP は「毎回聞く」か `plan` で権限の頼みに当てる（Gemini は `acp/sandbox.ts`）。
- 守る置き場（`shared/protectedPlaces.ts`）は、どの AI でも砂場で書かせない。変更は Claude・Codex はカードで聞き（Claude 自身の置き場は判定役）、agy は断る。
- 守る置き場は `foldPlacePath` で大文字・小文字を畳んで比べる。agy の砂場は上のフォルダの名前変更・削除も止める。
- 見せないノートと保存先（`store`。例外は `storeGuardOf`）は Claude・Gemini・Codex の砂場で読みも止める（ほかは門だけ）。Claude は `allowRead` で例外を戻し、書ける場所が保存先を含めば `unwritable` を止める。見せないノートは deny にも。
- 設定は各 CLI と同じく読む（Claude は `settingSources`、Codex はスレッド上書き）。MCP 停止（`stoppedMcps`）は `*/projectMcps.ts`、様子は `*/mcpStatus.ts`。持たない深さは `effortWithin` で寄せる。
- 鍵は引数・環境変数に載せない（ACP の MCP は `mcpCapabilities.http` のみ）。Codex の API キーは `CODEX_API_KEY`。Gemini は agy ログインか API キー（`acp/auth.ts`）。
- ToDo 通知は `ProviderCallbacks.todos?` へ共通形で渡す（ツール名を `TodoWrite` に変えない）。Cursor は `cursor/update_todos` を受け、`session/load` 中と子の分は捨てる（`toolCallId` 付きは親の `tool_call` まで保留）。

## 落とし穴
- 中断済みの signal は後から登録しても知らせが来ない（起動の途中は `turnLifecycle.ts` が先に見る）。
- Copilot: 環境から GitHub トークンを外し、`memory: { enabled: false }` と `memory` 拒否でメモリを切る。使用枠は `account.getQuota`（認証に触れない）。用事は `withClient`（期限付き）。`session.todos_changed` はターン終了前に期限付きで `readSqlTodos` を待ち、終了時遮断・`update_todo`（`event.agentId` でも除外）との世代共有で古い結果を捨てる。
- Gemini: 使用枠は `agy usage --json`（`gemini/usage.ts`）。`ask` の上限の文は `askFailure` で失敗に。
- 実際の深さ（`actual_effort`）は Claude がフック、Codex が開いた応答と `thread/settings/updated`、Gemini（agy）が `configOptions` と子記録（`transcript_full.jsonl` 優先、不在時 `transcript.jsonl`）。子の手順・進捗・報告・入れ子も `gemini/subagents.ts` で補う。
- `tell` は受け付けた時点で true。届かなければ `tellFailedNotice` で知らせる。
- テスト: `contract.test.ts`・隣の `*.test.ts`。
