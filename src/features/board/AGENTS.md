# ボード（`features/board`）

チャットのカンバン（プロジェクトのボード `KanbanBoard` と全プロジェクトのボード `AllProjectsKanban`。中身は共通の `KanbanView`）。まとまりは chatList の `bucketChats`、受け入れ: `docs/features/lst.md`。

## 地図
- `ui/BoardShell`・`BoardHeader`（ボードの操作の行。文言で「見出し」と呼ばない）・`KanbanBoard`・`KanbanBody`・`KanbanView`
- `ui/boardModel.ts`・`useShownBoard`・`StateColumn`・`BoardLanes`（1 本は `BoardLane`・グループの見出しは `ProjectGroupLanes`）・`FlatTasks`・`ProjectGroupColumns`・`useBoardCards`・`ChatCard`（完了待ちは `docs/task-waits.md`）
- `ui/layout.ts`（見え方 `BoardViewState`・`boardLayout`）・`BoardContext`（`useBoard`）・`savedViews.ts`
- `ui/useFeed`・`feed.ts`・`FeedList`・`useKanbanFilters`・`archiveFilter.ts`・`chatSort.ts`・`cardFields.ts`
- `ui/allViews.ts`（「全」の全プロジェクト `AllProjectsPage`。初めに開く画面なので遅延読み込みにしない）

## 決まり

- 描き分け（プロジェクトのグループの見出し・レーン・列・開閉のキー・No Chat Group の位置）は純粋な `boardLayout` と `buildBoardModel` が決め、部品は描くだけ。範囲の選択はモデルの並び（`boardRange`）。
- 状態の列は AI の状態（`boardColumnOf`）かタスクの大グループ（`taskPhase`）で決め、落としても変わらない。並びは `URGENCY_ORDER`（失敗は既読の後）と流れの順（下書きはタスクなしの頭）。
- 落とす所は根の受け手が表 `boardDrops.ts` で決める。グループの列・レーンは `useGroupDropTargets`（アーカイブ済みは確かめて戻してから）、タスクのレーンは `useTaskLaneDrop`（つなぐ・外す。中のグループの列はつないでから移す）。
- ボードはパネルを持たず、カードは「チャット」タブで開く（`useChatsTabLinks` の `BoardChats`。全プロジェクトのボードはそのプロジェクトへ移る）。
- ボードごとの違いは `useBoardCards` の `classFor` などだけで渡す（カードを描く所を増やさない）。
- 見え方は 1 つの設定 `BoardViewState`。全プロジェクトとプロジェクトのボードで別のキー。部品は `useBoard()` から読み、`allProjects` を props で渡さない。
- ビューは見え方の組を覚え、当てるときに各設定へ書く（`apply`）。名前の検索・作業場所の絞り込みは入れない。タブと一覧の操作は chatList（`NamedViewTabs`・`namedViews.ts`）。
- 初めのビューは `ui/initialViews.ts` の `DEFAULT_PROJECT_VIEWS` など。すべて消したら `[]` を覚えて戻さない。
- 狭いときは `@container` と `useWrapCompact` で詰める（決め打ちの幅で切り替えない）。

## 落とし穴

- アーカイブの絞り込み（見え方の `archive`）はサイドバーの `chatList:show-archived` と連動させない（両方のビューが同じ設定を取り合い、どちらも「変えている」になる）。
- 全プロジェクトのボードの開閉の場所は `board:kanban:all` のまま（覚えた開閉を消さない）。
- 複数選択はボードごとに `useChatSelectionState`。
- カードはどこも `ProgressiveItems`、アーカイブ済みは下に畳む `ArchivedFold` で描く。範囲の選択・ドラッグは先に `ensureAllRows` で残りを描く。⌘F は名前の検索欄（データで絞るので描いていないカードも）。
- フィードは届いた返答を 1 フレームの分まとめて `upsertFeedItems` で当てる。
- グループの並びは DB（`groupsApi.reorderGroups`）、「No Chat Group」の位置は画面に覚える（`groups:ungrouped-at`。サイドバーと共通。並べ方は groups の `groupOrder.ts`）。
- レーン・グループの数は下書きも数える（サイドバーと同じ）。
