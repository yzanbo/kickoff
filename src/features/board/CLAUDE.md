# ボード（`features/board`）

チャットのカンバン（プロジェクトのボード `KanbanBoard` と全プロジェクトのボード `AllProjectsKanban`。中身は共通の `KanbanView`）。まとまりは `bucketChats`（`src/features/chatList/CLAUDE.md`）、受け入れ: `docs/features.md` の `LST-`。

## 地図
- `ui/BoardShell`・`BoardHeader`（ボードの操作の行。画面の文言では「見出し」と呼ばない）・`KanbanBoard`・`KanbanBody`・`KanbanView`
- `ui/StateColumn`・`BoardLanes`・`FlatTasks`・`ProjectGroupColumns`・`useBoardCards`・`ChatCard`
- `ui/layout.ts`（見え方 `BoardViewState`・`boardLayout`）・`BoardContext`（`useBoard`）・`savedViews.ts`・`initialViews.ts`
- `ui/useFeed`・`feed.ts`・`FeedList`・`useKanbanFilters`・`archiveFilter.ts`・`chatSort.ts`・`cardFields.ts`
- `ui/allViews.ts`（「全」の画面の全プロジェクト `AllProjectsPage`。初めに開く画面なので遅延読み込みにしない）

## 決まり

- 状態の列は AI の状態から `boardColumnOf` で決め、人は動かさない。並びは `URGENCY_ORDER`（失敗は既読の後）。タスクの状態の列（`taskState`）は流れの順で、落としても変わらない。
- グループの列・レーンへ落とすのは `useGroupDropTargets`（選んだカードはまとめて・サイドバーと同じ決まり・アーカイブ済みは確かめて戻してから）。タスクのレーンは `useTaskLaneDrop` でつなぐ・外す。
- プロジェクトのボードはチャットを開かず、カードを押すと「チャット」タブへ移って開く（`useChatsTabLinks` の `BoardChats`）。全プロジェクトのボードはそのプロジェクトへ移って開く。ボードはパネルを持たない。
- ボードごとの違いは `useBoardCards` の `classFor` などだけで渡す（カードを描く所を増やさない）。
- 見え方は 1 つの設定 `BoardViewState`。全プロジェクトとプロジェクトのボードで別のキー（`layoutAll`・`layoutProject`）。部品は `useBoard()` から読み、`allProjects` を props で渡さない。列・レーンの決まりは純粋な `boardLayout` に足す。
- ビューは見え方の組を覚え、当てるときに各設定へ書く（`apply`）。名前の検索・作業場所の絞り込みは入れない。タブはサイドバーと共通の chatList の `NamedViewTabs`、一覧の操作は `@/foundation/ui/lib/namedViews.ts`。
- 初めのビューは `ui/initialViews.ts` の `DEFAULT_PROJECT_VIEWS` など。すべて消したら `[]` を覚えて戻さない。
- 狭いときは `@container` と `useWrapCompact` で詰める（決め打ちの幅で切り替えない）。

## 落とし穴

- アーカイブの絞り込み（見え方の `archive`）はサイドバーの `chatList:show-archived` と連動させない（両方のビューが同じ設定を取り合い、どちらも「変えている」になる）。
- 全プロジェクトのボードの開閉の場所は `board:kanban:all` のまま（覚えた開閉を消さない）。
- 複数選択はボードごとに `useChatSelectionState`（範囲は `boardCardIds`。サイドバーの選択とは別）。
- アーカイブ済みは下に畳む部品 `ArchivedFold`。カードはどこも `ProgressiveItems` で描く。範囲の選択・ドラッグでは、先に `ensureAllRows` で残りを描く。⌘F は名前の検索欄（データで絞るので描いていないカードも）。
- フィードは届いた返答を 1 フレームの分まとめて `upsertFeedItems` で当てる（1 件ごとに描き直さない）。
- グループの並びは DB（`groupsApi.reorderGroups`）、「No Group」の位置は画面に覚える（`groups:ungrouped-at`。サイドバーと共通。並べ方は groups の `groupOrder.ts`）。
- レーン・グループの数は下書きも数える（サイドバーと同じ）。
- テスト: `ui/*.test.ts`（並べ方・カードの項目・ビュー）。
