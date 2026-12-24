# チャットの画面の店と操作（`features/chat/ui`）

チャットの店・操作と、AI のツールの開く頼みを画面で開くところ。

## 地図
- `store/`: 店・知っているチャット `knownChats.ts`（部品から ID で引く `useKnownChat`・並びで引く `useKnownChats` は `knownChatHooks.ts`）・確かめに出す子孫と固定の数 `chatFamilies.ts`（コアはアーカイブ済みの子の下まで片付ける・移すので、アーカイブ済みの一覧も読んでから数える）・回答待ち `approvals.ts`・セレクター `defineChatSelector`
- `chatActions.ts`（アーカイブ・削除・移動。まとめては `eachChat` で 1 件ずつ送り、断られたものを知らせ、済んだもの（`settledOf`）を `onSettled` に渡す。移す確かめの文は `moveProjectModel.ts`）・キーの操作 `chatCommands.ts`・`closeChat.ts`・`places.ts`（右の欄・パネルの住所）・`screen/mainChat.ts`（`MainChatContext`・ツールパネルが見ているチャット `ViewingChatContext`）・`screen/chatHost.ts`（`ChatHost.inToolPanel`）・設定 `storage.ts` の `fileOpenIn`（既定 `toolPanel`）
- `restrictions/`: 制限ボタンとポップオーバー `ChatRestrictionsControl`・警告 `RestrictionNotice`・下書き選択 `useDraftRestrictions`・純粋計算 `chatRestrictionsModel`（`provider` は props で受け、オフ時のみ確認ダイアログ）
- `open/aiOpenRequests.ts`: AI の開く頼み（`open_view`）を、画面のいまの開き方で開く。開く前に `recordAiOpened`（`open/aiOpenRecents.ts`）が、AI が開いた印を付けて ⌘K の最近開いたものに載せる（開く受け手は印を知らない）
- `open/openChat.ts`: チャットを開く。場所（パネル・流れの中・右の欄・別ウィンドウ）の条件は `chatOpenPlace` 1 つ（開いたあとのピントなど、場所で変わる処理もこれで決める）
- ノート・画面の中のもの（ファイル・差分・コミット・SQL の接続。頼んだチャットの作業場所で）の最近開いたものの形は、持ち主の機能が登録先 `aiOpenRecents` に登録する（chat は形を知らない）。共通のチャットのものは `common` を付けた形（ノート）だけ載せる。チャットは chat 自身の形
- `open/aiToolViewItems.ts`: palette の `open_tool_view`・`open_settings` の頼みを、ツールバーのアイコン・⌘K と同じ所に開く。画面の 1 件の開き方と最近開いたものの形は、持ち主が登録先 `aiToolViewItems` に `defineAiToolViewItem` で登録する（⌘K の行の ↵ と同じ開き方。ゴミ箱の行は chat）。画面だけなら、作業場所に付く画面を頼んだチャットの作業場所へ切り替える（頼み `workplace`）。最近開いたものには、共通のチャットが開いた画面・1 件・設定も載せる
- `selection/chatSelection.ts`・`chatSelectionModel.ts`: 中央のチャット（`route`・`reopened`）と右の欄の子チャット（`agents` パネル）の表示選択を検知し、`windowBus` の `chatSelection` で別ウィンドウへ届ける（`chatSelectionHosts`）。親を開いてから右の欄に子を出す操作（`openChildSide`）は親の移動を 1 回の子の選択にまとめる
