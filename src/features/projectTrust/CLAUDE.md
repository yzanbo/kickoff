# プロジェクトの信頼（`features/projectTrust`）

リポジトリ（作業場所）の AI の設定（フック・MCP サーバー・プラグイン）を、利用者が信頼したプロジェクトでだけ動かす。Claude・Codex・Gemini（agy）で同じ決まり。

## 地図
- `@shared/projectTrust/`: 型 `types.ts`・帯と始めさせない理由と止める MCP `found.ts`（`trustBannerOf`・`startHoldOf`・`stoppedMcpsOf`）・帯の文とボタン `banner.ts`（Mac とスマホで同じ）・ルート `contract.ts`・SSE `events.ts`
- `core/scan.ts`（置き場を読む）・`core/parse.ts`（3 つの CLI の設定の形を吸収）・`core/db/trust.ts`（表 `project_trust`・`project_trust_mcps`）・`core/service.ts`（見つける・決める・答える・忘れる）・`core/routes.ts`
- 実行の門 `core/gate.ts`（chat の `provideTrustGate`）・実行に足すもの `core/turnParts.ts`（止める MCP。門を通らずに始めた作業は失敗で止める）・止めて始めた MCP `core/stopped.ts`
- `ui/useTrustGate.tsx`（帯と送れない理由）・`ui/TrustBanner.tsx`・`ui/FoundDetails.tsx`・店 `ui/trustStores.ts`。スマホは `mobile/src/chat/TrustBand.tsx`

## 決まり
- 聞くきっかけは置き場（`CONFIG_PLACES`: `.claude`・`.mcp.json`・`.codex`・`.agents`）があるか。中身で決めない。ルートの CLAUDE.md・AGENTS.md・GEMINI.md だけなら聞かない。
- 読むのは決まった設定ファイルだけ（大きさに上限）。そのほかは名前を並べるだけで、どの CLI も動かさない（信頼する前に動かすと、止めたかった「知らないプログラムが勝手に動く」になる）。
- 行のないプロジェクトは未確認（`trust: null`）。信頼したら、帯に並べた MCP を「使う」と覚える。前に答えた MCP は書き換えない（取り消して信頼し直しても、使わないにしたものは戻さない）。
- 共通は Kickoff が用意する作業フォルダで動くので、信頼を決めない・作業場所を見ない（いつも空）。
- 門は帯と同じ `startHoldOf` で決め、始めないものは chat が送信待ちに留める（AI が作ったチャット・自動の送信・帯が出る前に送ったもの）。答えを待つ理由（未確認・増えた MCP）なら回答待ち（承認の種類 `trust`。カードは描かず帯で答え、カードの答えは 409）。決める・答える・忘れる・チャットの帯を読み直すたびに `recheckTrust` で送る。
- 1 つずつ止められる AI（Claude・Codex）は、まだ答えていない・使わないにした MCP を止めて始める（`stoppedMcps`。帯の「止めて始めました」は SSE `chat_mcps_stopped`）。使うと答えたら、Claude は作業中でも起動し、Codex は次の作業から。
- 帯は入力欄を持つ所（チャット欄・新しいチャット・新しい子チャット・ノートのチャットの 2 つ）が `useTrustGate` で置き、送れない理由を `ComposerSend.blocked` に渡す。信頼と見つけたものが届くまでは出さず止めない（届く前に送ったものはコアが始めずに止める）。見つけたものは開くたび・ウィンドウに戻るたび・その作業場所のチャットの作業が終わるたびに読み直す。
- MCP は設定ファイルと名前で覚える（`mcpKey`）。同じ名前でも AI ごとの設定ファイルが違えば別の MCP。設定自身が止めているもの（`enabled = false`・Claude の `disabledMcpjsonServers`）は数えない。

## 落とし穴
- `.claude/worktrees`（Claude Code が作るワークツリー）と、置き場の中の隠しファイルは並べない。
- テスト: `core/*.test.ts`・`@shared/projectTrust/*.test.ts`。
