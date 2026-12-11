# プロジェクトの信頼（`features/projectTrust`）

リポジトリ（作業場所）の AI の設定（フック・MCP サーバー・プラグイン）を、利用者が信頼したプロジェクトでだけ動かす。Claude・Codex・Gemini（agy）で同じ決まり。

## 地図
- `@shared/projectTrust/`: 型 `types.ts`・帯と始めさせない理由と止める MCP `found.ts`（`trustBannerOf`・`startHoldOf`・`stoppedMcpsOf`）・帯の文 `banner.ts`・MCP のピルの行 `mcpRows.ts`・ルート `contract.ts`・SSE `events.ts`
- `core/scan.ts`（置き場を読む）・`core/parse.ts`（3 つの CLI の設定の形）・`core/db/trust.ts`（表 `project_trust`・`project_trust_mcps`）・`core/service.ts`（見つける・決める・答える・忘れる）・`core/routes.ts`
- 実行の門 `core/gate.ts`（chat の `provideTrustGate`）・実行に足すもの `core/turnParts.ts`（止める MCP・MCP の様子。門を通らずに始めた作業は失敗で止める）・作業の MCP の様子 `core/chatMcps.ts`
- `ui/useTrustGate.tsx`（帯と送れない理由）・`ui/TrustBanner.tsx`・`ui/FoundDetails.tsx`・MCP のピル `ui/McpPill.tsx`・`ui/McpDialog.tsx`・店 `ui/trustStores.ts`・設定の節 `ui/settings/`。スマホは `mobile/src/chat/TrustBand.tsx`

## 決まり
- 聞くきっかけは置き場（`CONFIG_PLACES`: `.claude`・`.mcp.json`・`.codex`・`.agents`）があるか。中身で決めない。ルートの CLAUDE.md・AGENTS.md・GEMINI.md だけなら聞かない。
- 読むのは決まった設定ファイルだけ（大きさに上限）。ほかは名前を並べるだけで、信頼するまでどの CLI も動かさない（/ のコマンドも門と同じく設定を読ませずに聞く。ai の `provideCommandsScope`・画面は `refreshSlashCommands`）。
- 行のないプロジェクトは未確認（`trust: null`）。信頼したら（帯・設定の「信頼」）見つけた MCP を「使う」と覚える。前に答えた MCP は書き換えない（取り消して信頼し直しても、使わないにしたものは戻さない。消すのは設定の「忘れる」）。
- 共通は Kickoff が用意する作業フォルダで動くので、信頼を決めない・作業場所を見ない。
- 門は帯と同じ `startHoldOf` で決め、始めないものは chat が送信待ちに留める（AI が作ったチャットも）。答えを待つ理由（未確認・増えた MCP）なら回答待ち（承認の種類 `trust`。帯で答え、カードの答えは 409）。決める・答える・忘れる・帯を読み直すたびに `recheckTrust` で送る。
- 1 つずつ止められる AI（Claude・Codex）は、まだ答えていない・使わないにした MCP を止めて始める（`stoppedMcps`）。使うと答えたら、Claude は作業中でも起動し、Codex は次の作業から。
- MCP のピル（Mac だけ）は、AI が知らせた様子（`mcpStatus`。Kickoff の道具は除く）・止めたもの・作業場所の名前を `mcpRowsOf` で 1 つにする。様子はコアのプロセスの中だけで覚え、作業ごとに空にする（SSE `chat_mcps`）。つなぎ直しは作業中の `mcp_reconnect` の AI だけ（ほかは 409）。
- 帯は入力欄を持つ所（5 つ）が `useTrustGate` で置き、送れない理由を `ComposerSend.blocked` に渡す。届くまでは出さず止めない（届く前に送ったものはコアが止める）。見つけたものは開く・ウィンドウに戻る・作業が終わるたびに読む。
- MCP は設定ファイルと名前で覚える（`mcpKey`。AI ごとの設定ファイルが違えば別の MCP）。設定自身が止めているもの（`enabled = false`・Claude の `disabledMcpjsonServers`）は数えない。

## 落とし穴
- `.claude/worktrees`（Claude Code が作るワークツリー）と、置き場の中の隠しファイルは並べない。
- テスト: `core/*.test.ts`・`ui/settings/*.test.ts`・`@shared/projectTrust/*.test.ts`。
