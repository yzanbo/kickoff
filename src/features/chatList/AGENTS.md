# チャットの並べ方と見せ方（`features/chatList`）

サイドバー・ボード・タブのまとまり・状態ごとの一覧・⇧⌘A で共通の、まとめ方・数え方・開閉・並び順・行の操作（場所ごとに書かない）。

## 地図

| ファイル | 中身 |
|---|---|
| `ui/buckets.ts`・`useChatBuckets.ts` | 分ける `bucketChats`・並び `sortBuckets`（純粋）・画面の hook |
| `ui/BucketTree.tsx`・`ChatRowList.tsx` | まとまりの木（見出しは使う側の表 `HeadTable`）・行の一覧 |
| `ui/bucketHeads.ts`・`bucketHues.ts` | まとまりのキーと見出し・色 |
| `ui/chatLayout.ts`・`chatGrouping.ts`・`chatOrder.ts`・`manualOrder.ts` | まとめ方と並び順（`useChatLayout`・`useChatOrder`）・手動の並び。要対応・太字は `@shared/chat/state.ts` |
| `ui/selection/`・`NamedViewTabs.tsx` | 複数選択・ビューのタブ（サイドバー・ボード） |
| `ui/State*` | 角の数・タブのまとまりのチャットの一覧・バッジ |
| `ui/ChatRowFace.tsx`・`chatItemProps.ts` | 行の中身（チャット・下書き。行の部品 `ChatRow` は sidebar）・行とカードの同じ操作（付けたキーの操作も） |
| `ui/activeChats/` | 状態ごとの一覧（`activeChatsView`・`ActiveChatsList`。まとめ方は 1 つ）・⇧⌘A（`activeChatGroups`。下書きは chatPanel の `ActiveChatsDialog`）・見出しの組（`StateScopeGroup`） |

## 決まり

- まとまりのキーはプロジェクトを根にした道のりの形（`p3/g5/status:read`）。開閉の記憶・React の key・タブのまとまりにそのまま使う。
- 状態ごとの数は `stateCounts`、角の丸は `cornerCounts` だけで数える（`bucketChats` の `counts`・`chatsByState` も）。バッジの印は行と同じ `StatusSlot`（`bucketMark`）。
- 開閉は `ui:fold` 1 つに `<場所>:<キー>` で覚え、`useFold` を通す。
- まとめ方の選択肢と文言はサイドバーとタブの列で共通（`CHAT_GROUPINGS`）、覚えるのは別々。まとめ方・並び順は全プロジェクトで 1 つの設定。
- 手動の並びはプロジェクトに 1 本（`Chat.position`）。どの並び順でも落とすと見えている並びで保存し手動にする。
- タスク別（`task`）はタスクの一覧の並びでタスクなし（`untasked`）が下。閉じていないタスクは空でも作り、完了・取消は閉じる（`opensByDefault`）。一覧とつなぎ方は tasks が `chatTaskSources` に登録。
- 行の一覧は `ChatRowList` で描く（`ul.chat-rows` に手で `.map` を書かない）。
- 右クリックと「…」はパネルのタブと同じ `ChatMenuItems` / `DraftMenuItems`（「移す」は `MoveItems.tsx`、上の機能は `chatMenuActions`。場所 `place` で出し分ける）。固定・アーカイブ・削除のボタンを行に並べない。
- 複数選択はサイドバー全体で 1 つ（範囲は画面の並び `visibleRows` の押した行から。ボードも）。消えたものは外す。

## 落とし穴

- パネルの一覧のペインのタブも `useChatOrder` の並び（変えたら chatPanel も見る）。
- 範囲の選択・↑↓・ドラッグは先に `ensureAllRows` で残りを描く。
- 色は出ているまとまりでなく、なりうるもの全部から決める（`projectBucketHues`）。
- `useFolds` の開閉は購読した snapshot から読む（直に読むと React Compiler が描画を使い回す）。
- アーカイブ済みを出すかは、サイドバー・タブの列・ボードで別々。
- ドラッグは `drag.ts`（選んだ行をつかめば選んだ全部）。扱いは純粋な `dropPlan.ts`（作業中・親を選ばない子は除いて知らせる。全部がそうか、プロジェクトが混ざる・移せない先は落とせない）、落としたら `dropActions.ts`（確かめ 1 回）。グループは `useGroupDrop`、タスクは `useTaskDropTargets`。
- テスト: `ui/**/*.test.ts`。
