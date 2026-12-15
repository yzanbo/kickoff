# Codex のつなぎ込み（`providers/codex`）

`codex app-server` と JSON-RPC で話す実装。外の形を写すのは `protocol.ts`（`TESTED_VERSION`）だけ。

## 地図
- `config.ts`（スレッドの上書き・権限プロファイル・起動の引数）・`turn.ts`（1 回の実行）・`hooks.ts`・`hookServer.ts`・`hookTrust.ts`（PreToolUse のフックと信頼の覚え）・`preToolUse.ts`（フックの判定）・`approvals.ts`（砂場から出る頼み・質問）・`protectedWrites.ts`（守る場所への書き込みを見分ける。カードは `shared/protectedPlaces.ts`）・`subagents.ts`（サブエージェント）

## 決まり
- 承認は `on-request`、回し先はいつも `user`（リポジトリの設定の `approvals_reviewer` で Codex の審査に回させない）。守りと権限モードはフック（`preToolUse.ts`）で当て、砂場から出る頼みは `approvals.ts` で答える。
- 砂場は実行ごとの権限プロファイル（`codexPermissions`）。名前は `newCodexProfileName` で毎回変える（Codex は設定の層を深く重ね、リポジトリの `.codex/config.toml` の同じ名前の表が混ざるため）。書ける場所の直下の `.git`・`.aws` と守る置き場（`shared/protectedPlaces.ts`。中の `.claude/worktrees` は深い指定で書ける）、書ける `.git` の `hooks`・`config` は読むだけ（AI の設定と git のフックは砂場の外で動くため）。効かなければ始めない（`PERMISSIONS_INACTIVE`）。
- その守る場所（`codexProtectedPlaces`）へのファイルの変更と、そこを書けるようにする追加の権限は、権限モードに関係なく（Auto mode でも）承認カードで聞く（AI が書いた MCP・フックが次の会話から砂場の外で動くため。単独の Codex も聞く）。計画モードは断る。
- 深さは開いたスレッドのモデルの一覧（`listCodexModels`）で持つ中に寄せ（`codexEffort`）、ファストモードはそのモデルが速さの区分 `priority` を持つときだけ `turn/start` の `serviceTier` で送る（オフは `default` で標準に戻す。`null` は config.toml の指定に戻りうる）。
- サブエージェント（`subAgentActivity`・`spawnAgent`）は Agent の 1 行と `subagent`（子スレッド ID・モデル）・`effort`（`agent_id`）を残し、中の作業はその行の下に出す（`subagents.ts`）。守りもメインと同じフック。
- 計画ツール（`PLAN_TOOL_OVERRIDE` / `tools.update_plan.enabled`）を start・resume・fork に入れ、`turn/plan/updated` はメインだけ `cb.todos` に渡す（行は出さない）。起動引数に `-c features.memories=false` を付けメモリを切る。

## 落とし穴
- 使用枠は短命の app-server の `account/read`・`account/rateLimits/read`。作業フォルダの信頼は毎回 `trusted` で伝える（入れ子で渡す。分岐の `thread/fork` も新しいスレッドが設定を読むので、信頼と止める MCP を作業と同じく渡す）。断った理由は `turn/steer` で伝える。
- 作業場所の MCP を止めるときは、リポジトリの `.codex/config.toml` の表を写して `enabled = false` を足す（`enabled` だけだと MCP の状態の一覧と読み直しが「invalid transport」で失敗する。`projectMcps.ts`）。名前は Codex が受け付ける `^[a-zA-Z0-9_-]+$` だけ。途中で起動する API はないので、使うに変えたら次の作業から。
- MCP の様子は起動の知らせ `mcpServer/startupStatus/updated` で受ける（`mcpStatus.ts`。スレッドの ID を受け取る前に届くので、スレッドごとに貯める）。`mcpServerStatus/list` は信頼を上書きで渡すと作業場所の MCP を出さない。`config/mcpServer/reload` は開いたスレッドの MCP をつなぎ直さないので、失敗したものは次の作業で、もう一度つなぐ。
