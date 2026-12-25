# タスクの画面（`features/tasks/ui`）

受け入れ: `docs/features/tsk.md`、タスク候補は `docs/features/cand.md`。

## 地図
- `TasksViewPage.tsx`: いつも出すタブの下に、一覧 `list/` か 1 件 `detail/`。何を見せるかは `taskScreenModel.ts`、状態と操作は `useTaskScreen.ts`（一覧だけのものは `list/useTaskList.ts`）、覚えは `taskPlace.ts`
- `projectViews.ts`・`openTargets.ts`・`paletteSource.tsx`: 画面の登録・開く行き先・⌘K。`useTaskChatFollow.ts`・`taskFollowModel.ts`: チャットに合わせた切り替え
- `useCandidateEdit.ts`・`candidateEditModel.ts`・`candidateActions.ts`: タスク候補・フォルダを作る・名前を変える（行で名前を書く。決まりは `docs/task-screen.md`「タスク候補の一覧」）
- `stores.ts`・`*Actions.ts`・`*Model.ts`・`chatMenu/`・`parts/`: 店・操作・計算・右クリック・小部品
- `proposal/`: 確かめカード `ProposalCard`・ツール行の下 `ToolCards.tsx`
- `headerTasks/`: 見出しのボタンで開く一覧
- `related/`: タスク関連ウィンドウ
- `waits/`: 完了待ちのダイアログ・枠の並び・チャットの行・操作（決まりは `docs/task-waits.md`）
- `detail/`: 1 件の画面（地図と決まりは `detail/AGENTS.md`）
- `closing/`: 片付けの知らせ・取消のダイアログ・選び
- `settings/`: ⚙「タスク」節（接頭辞＋ 7 種の頼み方。共通は接頭辞非表示。いまない言葉の知らせ `StalePromptNote` はポップオーバーも使う）。`chatTaskSource.ts`・`noteTasks.ts`: 連携

## 決まり
- 1 件を開く入口は `showTask` を通す（番号だけを書くと、候補のタブを見ている間は出ない）。利用者が開いたものは `useTaskScreen` の `openTask`（「✓ 待ちが終わりました」を消す）に着かせ、AI が開いたものは `revealTask`。
- タブ・欄の並び・作業の流れの印・片付けの知らせ・ロック中の画面は `docs/task-screen.md`、頼む先・ポップオーバーは `docs/task-asking.md`（変えたら同じコミットで直す）。
- 削除済みのタスクは別ウィンドウでも詳細を閉じ、書きかけを消す。プロジェクト削除では ⚙ の書きかけも消す。最初のリストは送信後に引き継ぐ。
- ツールパネルで 1 件を見せているとき、同じプロジェクトのチャットを選ぶと、そのタスクの 1 件へ切り替える（一覧・候補を見ている間は替えない）。
- 1 件の画面の中は `useOpen()` で開く（候補のノートは資料のウィンドウ）。ロック中のチャットは `openLockChat`。
- 一覧の行は状態の見出しへ落として移す。
- 確かめカードは 3 か所共通。押せるのはつなぎ替え・候補の完了/取消だけ（`isPressable`。ほかは押せない「済み」）。
