# Codex のつなぎ込み（`providers/codex`）

`codex app-server` と JSON-RPC で話す実装。外の形を写すのは `protocol.ts`（`TESTED_VERSION`）だけ。

## 地図
- `config.ts`（スレッドの上書き・権限プロファイル・起動引数）・`turn.ts`（1 回の実行）・`hooks.ts`・`hookServer.ts`・`hookTrust.ts`（PreToolUse フックと信頼の覚え）・`preToolUse.ts`（フック判定）・`approvals.ts`（砂場から出る頼み・質問）・`protectedWrites.ts`（守る場所への書き込み識別。カードは `shared/protectedPlaces.ts`）・`subagents.ts`（サブエージェント）

## 決まり
- 承認は `on-request`、回し先はいつも `user`（`.codex/config.toml` の `approvals_reviewer` で Codex 審査に回させない）。守りと権限モードはフック（`preToolUse.ts`）、砂場外は `approvals.ts` で答える。
- 砂場は実行ごとの権限プロファイル（`codexPermissions`）。名前は `newCodexProfileName` で毎回変える（設定重ねと `.codex/config.toml` 同名表の混入防止）。書ける場所直下の `.git`・`.aws` と守る置き場（`shared/protectedPlaces.ts`、`.claude/worktrees` は深い指定で書ける）、書ける `.git` の `hooks`・`config` は読むだけ（AI 設定と git フックは砂場外で動くため）。効かなければ始めない（`PERMISSIONS_INACTIVE`）。
- 守る場所（`codexProtectedPlaces`）へのファイル変更と追加権限は権限モードに関係なく（Auto mode も）承認カードで聞く（AI が書いた MCP・フックが次会話から砂場外で動くため。単独 Codex も聞く）。計画モードは断る。
- 深さは開いたスレッドのモデル一覧（`listCodexModels`）に寄せ（`codexEffort`）、ファストモードは `priority` があるときだけ `turn/start` の `serviceTier` で送る（オフは `default` で標準に戻す。`null` は config.toml の指定に戻りうる）。
- サブエージェント（`subAgentActivity`・`spawnAgent`）は Agent の 1 行と `subagent`（子スレッド ID・モデル）・`effort`（`agent_id`）を残し、中の作業はそのスレッド ID 付きの知らせでその行の下に出す（`subagents.ts`）。中の操作もメインと同じフックで守る。
- 計画ツール（`PLAN_TOOL_OVERRIDE` / `tools.update_plan.enabled`）を start・resume・fork に入れ、`turn/plan/updated` はメインだけ `cb.todos` に渡す（行は出さない）。起動引数に `-c features.memories=false` を付けメモリを切る。
- 自動圧縮の上限は `model_auto_compact_token_limit` にそのまま渡す（元の上限の 90% へは Codex が収める）。
- `protocol.ts` の `TESTED_VERSION` を上げる際は、砂場外で `npm run probe:mcp -- codex` を流し、`mcpToolCall`・`tool_result` の `visual_id`・`elicitation` 承認停止・計画モード非自動許可を確かめる。
- 会話を消すのは `removal.ts`（`thread/delete`）。写し先が残る会話は Codex が断るので `referenced` で残す。

## 落とし穴
- 使用枠は短命 app-server の `account/read`・`account/rateLimits/read`。作業フォルダ信頼は毎回 `trusted` で入れ子渡し（分岐 `thread/fork` も信頼と止める MCP を渡す）。断った理由は `turn/steer` で伝える。
- 作業場所の MCP 停止は `.codex/config.toml` の表を写し `enabled = false` を足す（`enabled` だけは「invalid transport」で失敗、`projectMcps.ts`）。名前は `^[a-zA-Z0-9_-]+$` のみ。途中起動 API はないため、使うに変えたら次の作業から。
- MCP の様子は起動の知らせ `mcpServer/startupStatus/updated` で受ける（`mcpStatus.ts`、スレッド ID 前から届くのでスレッドごと保持）。`mcpServerStatus/list` は信頼上書き時に作業場所 MCP を出さず、`config/mcpServer/reload` は開いたスレッドを再接続しない（失敗したものは次の作業で再接続）。
