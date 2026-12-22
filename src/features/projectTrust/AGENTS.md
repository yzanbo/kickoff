# プロジェクトの信頼（`features/projectTrust`）

リポジトリ（作業場所）の AI の設定（フック・MCP サーバー・プラグイン）を、利用者が信頼したプロジェクトでだけ動かす。Claude・Codex・Gemini（agy）で同じ決まり。

## 地図
- `@shared/projectTrust/`: 型 `types.ts`・信頼の確かめと始めさせない理由と止める MCP `found.ts`（`trustConfirmOf`・`startHoldOf`・`stoppedMcpsOf`）・その文 `confirm.ts`・MCP のピルの行 `mcpRows.ts`・ルート `contract.ts`・SSE `events.ts`
- `core/scan.ts`（置き場を読む）・`core/parse.ts`（3 つの CLI の設定。`core/index.ts` から `scanWorkplace`・`parseConfig`・`trustStateOf` を公開）・`core/db/trust.ts`（表 `project_trust`・`project_trust_mcps`）・`core/service.ts`・`core/routes.ts`
- 実行の門 `core/gate.ts`（`provideTrustGate`）・実行に足すもの `core/turnParts.ts`（門を通らず始めた作業は失敗で止める）・作業の MCP の様子 `core/chatMcps.ts`
- `ui/useTrustGate.tsx`・`ui/TrustConfirm.tsx`・`ui/FoundDetails.tsx`（ファイルを開く登録先 `ui/trustFileOpener.ts`）・`ui/McpPill.tsx`・`ui/McpDialog.tsx`・`ui/trustStores.ts`・`ui/settings/`。スマホは `mobile/src/chat/TrustConfirm.tsx`

## 決まり
- 聞くきっかけは置き場（`CONFIG_PLACES`: `.claude`・`.mcp.json`・`.codex`・`.agents`）があるか。中身で決めない（`.claude` が `.cc-writes` だけなら、ないとみなす）。ルートの CLAUDE.md・AGENTS.md・GEMINI.md だけなら聞かない。
- 読むのは決まった設定ファイルだけ（大きさに上限）。ほかは名前を並べるだけで、信頼するまでどの CLI も動かさない（/ のコマンドも設定を読ませずに聞く。ai の `provideCommandsScope`・画面は `refreshSlashCommands`）。
- 行のないプロジェクトは未確認（`trust: null`）。信頼したら（信頼の確かめ・設定の「信頼」）見つけた MCP を「使う」と覚える。前に答えた MCP は書き換えない（信頼し直しても「使わない」は残る。消すのは設定の「忘れる」）。
- 共通は Kickoff が用意する作業フォルダで動くので、信頼を決めない・作業場所を見ない。
- 門は信頼の確かめと同じ `startHoldOf` で決め、始めないものは chat が送信待ちに留める（AI が作ったものも）。答えを待つ理由（未確認・増えた MCP）なら回答待ち（承認の種類 `trust`。信頼の確かめで答え、カードの答えは 409）。決める・答える・忘れる・読み直すたびに `recheckTrust` で送る。
- 1 つずつ止められる AI（Claude・Codex）は、まだ答えていない・使わないにした MCP を止めて始める（`stoppedMcps`）。使うと答えたら、Claude は作業中でも起動し、Codex は次の作業から。
- MCP のピル（Mac だけ）は、AI が知らせた様子（`mcpStatus`。Kickoff の道具は除く）・止めたもの・作業場所の名前を `mcpRowsOf` で 1 つにする。様子はコアのプロセスの中だけで覚え、作業ごとに空にする（SSE `chat_mcps`）。つなぎ直しは作業中の `mcp_reconnect` の AI だけ（ほかは 409）。
- 信頼の確かめは入力欄のある 5 か所が `useTrustGate` で置き、送れない理由を `ComposerSend.blocked` に渡す。届くまでは出さず止めない（届く前に送ったものはコアが止める）。見つけたものは開く・ウィンドウに戻る・作業が終わるたびに読む。
- MCP は設定ファイルと名前で覚える（`mcpKey`。設定ファイルが違えば別の MCP）。設定が止めているもの（`enabled = false`・Claude の `disabledMcpjsonServers`）は数えない。

## 落とし穴
- `.claude/worktrees` と、置き場の中の隠しファイルは並べない。
- テスト: `core/*.test.ts`・`ui/settings/*.test.ts`・`@shared/projectTrust/*.test.ts`。
