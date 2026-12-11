# プロジェクトの信頼（`features/projectTrust`）

リポジトリ（作業場所）の AI の設定（フック・MCP サーバー・プラグイン）を、利用者が信頼したプロジェクトでだけ動かす。Claude・Codex・Gemini（agy）で同じ決まり。

## 地図
- `@shared/projectTrust/`: 型 `types.ts`（状態・置き場・見つけたもの）・帯と始めさせない理由 `found.ts`（`trustBannerOf`・`startHoldOf`・`foundSummary`）
- `core/scan.ts`（置き場を読む `scanWorkplace`）・`core/parse.ts`（3 つの CLI の設定の形から、コマンド・MCP・プラグインを拾う）
- `@shared/projectTrust/contract.ts`（ルート）・`events.ts`（SSE `project_trust`: そのプロジェクトの信頼と覚えた MCP を丸ごと）
- `core/db/trust.ts`（表 `project_trust`・`project_trust_mcps` の店）・`core/service.ts`（見つける・決める・答える・忘れる）・`core/routes.ts`
- 実行の門 `core/gate.ts`（chat の `provideTrustGate`）・最後の守り `core/turnParts.ts`（門を通らずに始めた作業を、プロバイダーを動かす前に失敗で止める）
- 帯の文・ボタン・押したときに送るもの・送れない理由 `@shared/projectTrust/banner.ts`（Mac とスマホで同じ）・見つけたものの一覧 `foundSections`
- `ui/useTrustGate.tsx`（入力欄の上の帯と送れない理由）・`ui/TrustBanner.tsx`・`ui/FoundDetails.tsx`・店 `ui/trustStores.ts`。スマホは `mobile/src/chat/TrustBand.tsx`

## 決まり
- 聞くきっかけは置き場（`CONFIG_PLACES`: `.claude`・`.mcp.json`・`.codex`・`.agents`）があるか。中身で決めない。ルートの CLAUDE.md・AGENTS.md・GEMINI.md だけなら聞かない。
- 読むのは決まった設定ファイルだけ（大きさに上限）。そのほかのファイルは名前を並べるだけで、どの CLI も動かさない（信頼する前に動かすと、止めたかった「知らないプログラムが勝手に動く」になる）。
- 行のないプロジェクトは未確認（`trust: null`）。信頼したら、帯に並べた MCP を「使う」と覚える。前に答えた MCP は書き換えない（取り消して信頼し直しても、使わないにしたものは戻さない）。
- 共通は Kickoff が用意する作業フォルダで動くので、信頼を決めない・作業場所を見ない（いつも空）。
- 門は帯と同じ `startHoldOf` で決め、始めないものは chat が送信待ちに留める（AI が作ったチャット・自動の送信・帯が出る前に送ったもの）。答えを待つ理由（未確認・増えた MCP）なら回答待ち（承認の種類 `trust`。カードは描かず帯で答え、カードの答えは 409）。決める・答える・忘れる・チャットの帯を読み直すたびに `recheckTrust` で送る。1 つずつ止められる AI は増えた MCP を止めて始める。
- 帯は入力欄を持つ所（チャット欄・新しいチャット・新しい子チャット・ノートのチャットの 2 つ）が `useTrustGate` で置き、送れない理由を `ComposerSend.blocked` に渡す。信頼と見つけたものが届くまでは出さず止めない（届く前に送ったものはコアが始めずに止める）。見つけたものは開くたび・ウィンドウに戻るたび・その作業場所のチャットの作業が終わるたびに読み直す。
- MCP は設定ファイルと名前で覚える（`mcpKey`）。同じ名前でも AI ごとの設定ファイルが違えば別の MCP。設定ファイル自身が止めているもの（`enabled = false`）は数えない。

## 落とし穴
- `.claude/worktrees`（Claude Code が作るワークツリー）と、置き場の中の隠しファイルは並べない。
- テスト: `core/*.test.ts`・`@shared/projectTrust/*.test.ts`。
