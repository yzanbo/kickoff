# チャットの並べ方と見せ方（`features/chatList`）

サイドバー・ボード・タブのまとまり・状態ごとの一覧・⇧⌘A で共通の、まとめ方・数え方・開閉・並び順・行の操作（場所ごとに書かない）。変え方: `docs/chat-lists.md`。

## 地図

| ファイル | 中身 |
|---|---|
| `ui/buckets.ts`・`useChatBuckets.ts` | 分ける `bucketChats`・並び `sortBuckets`（純粋）・画面の hook |
| `ui/bucketHeads.ts`・`bucketHues.ts` | まとまりのキーと見出し・色 |
| `ui/chatLayout.ts`・`chatGrouping.ts`・`bucketOrderModel.ts`・`chatOrder.ts`・`manualOrder.ts` | まとめ方と並び順（`useChatLayout`）・手動の並び。要対応・太字は `@shared/chat/state.ts` |
| `ui/selection/`・`NamedViewTabs.tsx`・`useGroupActions.ts` | 複数選択・ビューのタブ・グループの操作 |
| `ui/State*` | 角の数・タブのまとまりのチャットの一覧・バッジ |
| `ui/chatItemProps.ts` | 行とカードの同じ操作（下書きは `itemProps`） |
| `ui/activeChats/` | 状態ごとの一覧（`activeChatsView`）・⇧⌘A（`activeChatGroups`。下書きは chatPanel）・見出しの組 |

## 決まり

- まとまりのキーはプロジェクトを根にした道のりの形（`p3/g5/status:read`）。開閉の記憶・React の key・タブのまとまりにも使う。
- 数は `stateCounts`（子孫も `familyCounts`）、角の丸は `cornerCounts` で数える。バッジの印は行と同じ `StatusSlot`（`bucketMark`）。
- 開閉は `ui:fold` 1 つに `<場所>:<キー>` で覚え、`useFold` を通す。
- 設定は、宣言を名前で使うか値を解く関数を持つ機能のうち、いちばん下が持つ（引数で受けるものは数えない）。行の詰め方・アーカイブ済み・色は sidebar、No Chat Group の位置は groups。まとめ方（`SIDEBAR_GROUPINGS`）とアーカイブ済みは、サイドバー・タブの列・ボードで別々。
- 手動の並びはプロジェクトに 1 本（`Chat.position`。プロジェクトを移すと外れる）。どの並び順でも落とすと見えている並びで保存し手動にする。
- 並びは `chatListOptions` → `arrangeBuckets` の 1 か所。絞り込みと No Chat Group の位置はサイドバーの描く行だけに渡し、写す `useChatOrder`（並べ替え・下書きの置き場・chatPanel のタブの列）は No Chat Group が下。
- タスク別（`task`）はタスクの一覧の並びでタスクなし（`untasked`）が下。閉じていないタスクは空でも作り、完了・取消は閉じる（`opensByDefault`）。一覧とつなぎ方は tasks が `chatTaskSources` に登録。
- 右クリックと「…」はパネルのタブと同じ `ChatMenuItems`・`useDraftMenu`（上の機能は `chatMenuActions`）。固定・アーカイブ・削除のボタンを行に並べない。
- 複数選択は画面ごとに 1 つ（サイドバー・ボード。消えた・済んだものは外す）。選ぶ・範囲・キーの操作は DOM を読まず画面のモデルの並び（サイドバーは見えている行と行のキー、ボードはカード）で決め、DOM はピントのある行・要素が残るか・ピントを当てるのにだけ読む。

## 落とし穴

- 範囲の選択・↑↓・ドラッグは先に `ensureAllRows` で残りを描く。
- 色は出ているまとまりでなく、なりうるもの全部から決める（`projectBucketHues`）。
- `useFolds` の開閉は購読した snapshot から読む（直に読むと React Compiler が描画を使い回す）。
- ドラッグは `drag.ts`（選んだ行をつかめば選んだ全部）。落とし先は登録して印を読むだけで、受け手 `useDropReceiver` が判断の表で決める。判断は純粋な `dropPlan.ts`（作業中・親を選ばない子は除いて知らせ、全部がそうか混ざる・移せない先は落とせない）、落としたら `dropActions.ts`（確かめ 1 回）。
