# ツールパネル（`features/projects/ui/toolPanel`）

プロジェクトの画面を開く欄とツールバー（置く辺は設定 `toolPanelPosition`。全体で 1 つ）。受け入れ: `docs/features/lst.md` の `LST-074`〜`LST-083`・`LST-090`・`LST-093`・`LST-104`。

## 地図
- `ToolPanel.tsx`（欄・`TOOL_PANEL_SCOPE_SELECTOR`）・`ToolBar.tsx`・`ToolViewBody.tsx`（`InToolPanelContext` の `useInToolPanel`）・`PopoutToolPanel.tsx`・`PopoutProjectView.tsx`（`viewWindow.ts`）
- 画面 `toolView.ts`・作業場所 `useToolPanelWorktree.ts`・並び `useToolBarOrder.ts`・辺 `toolPanelLayoutModel.ts`・キー `toolViewKeys.ts`・⌘K の行 `viewRowOpeners`（`toolBarViews.ts`。共通の計算は `toolBarViewsModel.ts`）
- 1 件を開く頼み: 形と作る関数 `toolViewRequest.ts`・覚える所と `openToolView`（`toolViewOpenRequests.ts`）・別ウィンドウへ届ける `toolViewDelivery.ts`
- ⌘K のウィンドウのプロジェクト `useWindowProject`・`useWindowProjectId`・ツールパネルを描くか `drawsToolPanel`・ツールパネルの作業場所を聞く `toolPanelWorktreeAsk.ts`
- ⌘K の画面の中のものの持ち主が使う決まり `toolViewSearch.tsx`: 探す所 `useToolPanelPlace(enabled)`（このウィンドウのプロジェクトと作業場所）・プロジェクトと組の最近開いたもの `useProjectRecents`（まだ開けるものは `useToolViewRecents`）・行の添え物 `recentRowParts`・作業場所のチップ `PlaceChip`

## 決まり
- 閉じる印は右上と共通。ピントは中身のアイコンへ。
- 画面の持ち主が、画面の表 `projectViews` に入れるのと一緒に `toolViewContributions(def)` を出す（ツールバーのボタン・開閉の項目）。並びは ⌘1〜⌘9・⌘K の画面の行も同じ。
- `openToolView` はツールパネルへ（別ウィンドウに出しているか、`sideButtonAction` が window ならそこ。ほかの別ウィンドウからは本体に頼み、本体に開いたら本体を前に出す）。返すのはこのウィンドウに見せたか。
- 別ウィンドウの ⌘K は、そのウィンドウが宣言した所のプロジェクト・作業場所で探す（作業場所を宣言しなければツールパネルを描くウィンドウに聞き、答えがなければ本体）。画面の行の右のキーは、そのウィンドウで押して開く行だけ（⌘1〜⌘9 はツールバーのあるウィンドウ・⇧⌘F は本体のツールバーと同じプロジェクト）。
- 頼みの種類は上の機能が `ToolViewOpenRequestMap` に `declare module` で足し、その画面が `ctx.request` で受けて `takeRequest` で片付ける。頼みは画面ごとに 1 つ（ほかの画面の頼みを消さない）。
- 作業場所にあるものは、どの種類も頼みの `worktree` に持つ。作業場所に付く画面は先にそこへ切り替えてから渡す（確かめは `ProjectViewHost`）。切り替えるだけは `workplace`。やめたら捨てる（`followRequestStep`）。
- 別ウィンドウへは知らせ `toolViewOpenRequest` で送り、読み込み中で受けられなかった頼みは、開いた知らせ `toolViewReady` で送り直す（20 秒まで）。URL には入れない（別ウィンドウはルートごとに 1 つで使い回すため）。
- 画面だけの別ウィンドウはプロジェクトと画面ごとに 1 つ。⌘K の ⌘↵ で開いても、本体のツールパネルの画面・作業場所は変えない（作業場所はウィンドウごと）。
- `ToolViewContent` が `InToolPanelContext` を入れる（ツールパネル・別ウィンドウ共通）。`visible` が真の間だけ最近開いたものに数える。

## 落とし穴
- 作業場所に付く画面の頼みは、見せて渡したあとに `ProjectViewHost` が片付ける。中身は受けたら覚えておき、読み終えてから使う（`usePendingRequest`）。
- テスト: `*.test.ts`。
