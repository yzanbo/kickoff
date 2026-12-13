# パレットのコア（`features/palette/core`）

AI が Kickoff の中を探して開くツール（kickoff_chat の `search_kickoff`・`open_tool_view`・`open_settings`。order 46）。受け入れ: `LST-105`。

## 地図
- `tools.ts`: ツールの組と使い方の文。`aiSearch.ts`: 候補・並べ方・返す文・画面と設定の引き方（純粋）。登録の形は `aiTargets.ts`
- 名前は `src/app/shared/paletteNames.ts`（ツールパネルの画面・設定の節と欄。`@shared/<機能>/viewNames.ts` と、`settingsNames.ts` の機能ごとの束 `…_SETTINGS_NAMES` を機能の順に並べる）を `createPalette({ names })` で受ける。点数が同じものはこの順に出す（束の中は画面の並び）

## 決まり
- 探すのはツールパネルの画面・設定の節と欄・ゴミ箱の中身・Docker のコンテナだけ（チャット・タスク・ファイルなどはそれぞれのツール）。照合・並べ方・使える節と欄の絞り方は ⌘K と同じ（`nameMatch`・`nameRank`・`@shared/settings/settingsNames` の `usableSettings`）で、並べる点数は合い方だけ（最近開いたもの・使い方の点数は渡さない）。返すのは種類・名前・手がかり・開くツールの引数だけ。
- 範囲はそのチャットのプロジェクト（共通のチャットは共通にもある画面・欄だけ）とアプリの設定。
- 画面の 1 件は持ち主がコアの `addAiItems` に登録する（探す `search`・引く `resolve`。tasks・git のブランチ・docker・database・github・projects のゴミ箱）。AI に見せない DB の接続とゴミ箱の中の見せないノートは探さず、指されても名前を出さずに断る。
- チャットの所と頼み方は chat が `provideChats` で渡す（`tools/paletteChats.ts`）。所にはチャットのプロジェクト（形 `P` は組み立てが決める）を確かめて入れ、持ち主は引き直さない。頼みは SSE の `open_view`（形は `@shared/palette/aiOpen.ts`）で、作業場所はそのチャットの作業場所。画面では chat の `aiToolViewItems` が開く。
- 3 つとも読む・開くだけなので聞かない。開けたかは返さない。

## 落とし穴
- 画面を足したら `paletteNames.ts` に、設定の節・欄を足したら持ち主の束 `…_SETTINGS_NAMES` に画面の並びで入れる（`app/renderer/registry.test.ts`・`settingsOrder.test.ts` が見張る）。束はモジュールの書き出しから集めない（製品版では書き出しの名前の abc 順になる）。
- ツールの名前・引数・使い方の文を変えたら `app/core/net/mcpTools.test.ts` の記録を `--update` で直す。
- テスト: `aiSearch`・`tools`・持ち主の `core/paletteItems.test.ts`・chat の `tools/paletteChats.test.ts`。表示の文は `app/shared/aiToolViews.test.ts`。
