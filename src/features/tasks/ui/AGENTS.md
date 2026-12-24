# タスクの画面（`features/tasks/ui`）

受け入れ: `docs/features/tsk.md`。

## 地図
- `TasksViewPage.tsx`: 一覧 `list/` か 1 件 `detail/`（`projectViews.ts`・`openTargets.ts`・`useTaskChatFollow.ts`・`taskFollowModel.ts`）。⌘K `paletteSource.tsx`
- `stores.ts`・`*Actions.ts`・`*Model.ts`・`chatMenu/`・`parts/`: 店・操作・計算・右クリック・小部品
- `proposal/`: 確かめカード `ProposalCard`・ツール行の下 `ToolCards.tsx`
- `headerTasks/`: 見出しのボタンで開く一覧
- `related/`: タスク関連ウィンドウ
- `detail/`: 1 件の画面（地図と決まりは `detail/AGENTS.md`）
- `closing/`: 片付けの知らせ・取消のダイアログ・選び
- `settings/`: ⚙「タスク」節（接頭辞＋ 7 種の頼み方。共通は接頭辞非表示。いまない言葉の知らせ `StalePromptNote` はポップオーバーも使う）。`chatTaskSource.ts`・`noteTasks.ts`: 連携

## 決まり
- 欄の並び・作業の流れの印・片付けの知らせ・ロック中の画面は `docs/task-screen.md`、頼む先・ポップオーバーは `docs/task-asking.md`（変えたら同じコミットで直す）。
- 削除済みのタスクは別ウィンドウでも詳細を閉じ、書きかけを消す。プロジェクト削除では ⚙ の書きかけも消す。最初のリストは送信後に引き継ぐ。
- ツールパネル表示中の同一プロジェクトでチャット切替時は別タスク詳細へ自動切替。
- 1 件の画面の中は `useOpen()` で開く（候補のノートは資料のウィンドウ）。ロック中のチャットは `openLockChat`。
- 一覧の行は状態の見出しへ落として移す。
- 確かめカードは 3 か所共通。押せるのはつなぎ替え・候補の完了/取消だけ（`isPressable`。ほかは押せない「済み」）。
