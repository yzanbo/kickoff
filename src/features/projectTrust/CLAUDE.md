# プロジェクトの信頼（`features/projectTrust`）

リポジトリ（作業場所）の AI の設定（フック・MCP サーバー・プラグイン）を、利用者が信頼したプロジェクトでだけ動かす。Claude・Codex・Gemini（agy）で同じ決まり。

## 地図
- `@shared/projectTrust/`: 型 `types.ts`（状態・置き場・見つけたもの）・帯と始めさせない理由 `found.ts`（`trustBannerOf`・`startHoldOf`・`foundSummary`）
- `core/scan.ts`（置き場を読む `scanWorkplace`）・`core/parse.ts`（3 つの CLI の設定の形から、コマンド・MCP・プラグインを拾う）

## 決まり
- 聞くきっかけは置き場（`CONFIG_PLACES`: `.claude`・`.mcp.json`・`.codex`・`.agents`）があるか。中身で決めない。ルートの CLAUDE.md・AGENTS.md・GEMINI.md だけなら聞かない。
- 読むのは決まった設定ファイルだけ（大きさに上限）。そのほかのファイルは名前を並べるだけで、どの CLI も動かさない（信頼する前に動かすと、止めたかった「知らないプログラムが勝手に動く」になる）。
- MCP は設定ファイルと名前で覚える（`mcpKey`）。同じ名前でも AI ごとの設定ファイルが違えば別の MCP。設定ファイル自身が止めているもの（`enabled = false`）は数えない。

## 落とし穴
- `.claude/worktrees`（Claude Code が作るワークツリー）と、置き場の中の隠しファイルは並べない。
- テスト: `core/*.test.ts`・`@shared/projectTrust/*.test.ts`。
