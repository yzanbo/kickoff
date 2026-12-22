# MCP の実機の確かめ（`features/ai/core/mcpProbe`）

`npm run probe:mcp`。AI の CLI・SDK を上げたとき、AI の操作ツール（MCP）の呼び出しと承認の形が変わっていないかを、本物の CLI で確かめる。会話を消す命令の確かめは `../sessionProbe.ts`（`npm run probe:sessions`）。

## 使い方と確認項目
- Electron を起動せず、仮 HTTP MCP サーバー（`onInvalidInput` 経路付き `show_visual` 等）を立て、空の一時フォルダで本物の CLI / SDK（サブスク既定）を流す。砂場外で手動実行する（`npm test`・Git フック外）。
- 実行: `npm run probe:mcp`（全 3 AI）、個別は `npm run probe:mcp -- agy|codex|claude`。枠切れ回避・軽量モデルは `--model <名前>`、伏せ字済み JSON は `--out <パス>`、1 ケースの上限は `--timeout <ms>`（既定 `120000`）。
- 確認項目: ① コア自動許可（`show_visual` 複数引数・`open_note` の `tool_use` 抽出と誤分類なし、`tool_result` の `is_error: false`・`visual_id`・結果文面印の保持、承認カードなし）、② コア承認あり（`probe_manual` が止まる）、③ 外部 MCP（同名 `open_note` がコアへ誤爆せず、通常・計画モードとも自動許可されない。計画モードは `agy` が `seatbeltPolicy` 付きで `PLAN_MODE_DECLINED`、Claude は `canUseTool`（2.1.351 で実測。モデルが控えると `2`））。
- 終了コード: `0` = 全 OK / `1` = プロトコル・判定 NG / `2` = 環境要因（未導入・未ログイン・利用枠切れ・ツール未呼び出し等）。

## 決まり
- agy で作った会話は、1 ケースごとに agy を止めてから消す（`removeProbeSession`）。消せなければ会話の ID を標準エラーに出すので、`docs/dev-guide.md` の 4 のとおり手で消す。
- テスト: 隣の `*.test.ts`（偽の CLI）。
