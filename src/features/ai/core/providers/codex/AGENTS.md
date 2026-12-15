# Codex のつなぎ込み（`providers/codex`）

`codex app-server` と JSON-RPC で話す実装。外の形を写すのは `protocol.ts`（`TESTED_VERSION`）だけ。

## 地図
- `config.ts`（スレッド上書き・権限プロファイル・起動引数）・`turn.ts`（1 回実行）・`hooks.ts`・`hookServer.ts`・`hookTrust.ts`（PreToolUse フックと信頼）・`preToolUse.ts`（フック判定）・`approvals.ts`（砂場外・質問）・`protectedWrites.ts`（守る場所書き込み。カードは `shared/protectedPlaces.ts`）・`subagents.ts`（サブエージェント）

## 決まり
- 承認は `on-request`、回し先はいつも `user`（`approvals_reviewer` による Codex 審査を禁止）。守りと権限モードはフック（`preToolUse.ts`）、砂場外は `approvals.ts` で答える。
- 砂場は実行ごとの権限プロファイル（`codexPermissions`）。名前は `newCodexProfileName` で毎回変える（`.codex/config.toml` の同名表混入を防ぐ）。書ける場所直下の `.git`・`.aws` と守る置き場（`shared/protectedPlaces.ts`、`.claude/worktrees` は書ける）、書ける `.git` の `hooks`・`config` は読むだけ。効かなければ始めない（`PERMISSIONS_INACTIVE`）。
- 守る場所（`codexProtectedPlaces`）のファイル変更・追加権限は権限モードによらず（Auto mode も）承認カードで聞く。計画モードは断る。
- 深さは `listCodexModels` の一覧に寄せ（`codexEffort`）、ファストモードは `priority` があるときだけ `turn/start` の `serviceTier` で送る（オフは `default` で標準に戻す。`null` は config.toml の指定に戻りうる）。
- サブエージェント（`subAgentActivity`・`spawnAgent`）は Agent 行にし、中の作業はそのスレッド ID の知らせをその行の下に出す（`subagents.ts`）。中の操作も同じフックで守る。
- 起動引数（`appServerLaunch`）に `-c features.memories=false` を付け、Codex のメモリを切る。
- `protocol.ts` の `TESTED_VERSION` を上げる際は、砂場外で `npm run probe:mcp -- codex` を流し、`mcpToolCall`・`tool_result` の `visual_id`・`elicitation` 承認停止・計画モード非自動許可を確かめる（手順 `docs/dev-guide.md`）。

## 落とし穴
- 使用枠は短命 app-server の `account/read`・`account/rateLimits/read`。作業フォルダ信頼は毎回 `trusted` で入れ子渡し（`thread/fork` も信頼と止める MCP を渡す）。断り理由は `turn/steer`。
- 作業場所 MCP 停止は `.codex/config.toml` の表を写し `enabled = false` を足す（`enabled` だけは「invalid transport」で失敗、`projectMcps.ts`）。名前は `^[a-zA-Z0-9_-]+$` のみ。途中起動 API はなく次作業から反映。
- MCP の様子は `mcpServer/startupStatus/updated` で受ける（`mcpStatus.ts`、スレッド ID 前から届くのでスレッドごと保持）。`mcpServerStatus/list` は信頼上書き時に作業場所 MCP を出さず、`config/mcpServer/reload` は開いたスレッドを再接続しない（失敗したものは次の作業で再接続）。
