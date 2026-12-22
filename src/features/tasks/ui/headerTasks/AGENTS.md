# 見出しのタスクの一覧（`features/tasks/ui/headerTasks`）

プロジェクトの画面の見出しの「タスク」のボタンと、その下に開く一覧。画面を切り替えずにタスクの状態を見て、行からそのタスクとチャットを開く。ツールパネルの一覧は `ui/list/`。

## 地図
- `headerTasksItem.ts`: 見出しの拡張点 `projectHeaderItems` の項目（置き場所 `afterViews`）
- `headerTasksKeys.ts`: コマンド `tasks.toggleHeaderTasks` と、ボタンが受ける 2 つの登録先（開閉・見えているか）
- `HeaderTasksButton.tsx`: ボタンと開閉。`HeaderTasksPopover.tsx`: 一覧
- `openTaskWithChat.ts`: 行を押したとき（どのチャットを開くかは `../taskChatModel.ts` の `taskChatToOpen`）
- `useHeaderTasks.ts`（店・開いた完了と取消）・`useHeaderTasksFocus.ts`（ピント）・`headerTasksModel.ts`（純粋な計算）

## 決まり
- 一覧の店を使うのはポップオーバーを描いている間だけ（読むとコアが置き場を読み直すので、ボタンでは読まない。数のバッジも付けない）。
- まとまり・並び・はじめ畳むもの・行の点は、ツールパネルの一覧と同じ関数（`boardView`・`phaseOpenByDefault`・`useTaskChatStates`・`ChatStatesMark`）を使う。完了・取消の開閉は覚えない（`ui:fold` に入れない）。
- 閉じ方は 2 つ: `onDismiss`（Esc・×・外側・もう一度）は、中にピントがあるときだけボタンへ戻す（上に出した ⌘K などの Esc で先に閉じたときは、そのダイアログが閉じてピントがどこにもなければボタンへ）。`onClose`（行を押した）は戻さず、開いた画面に任せる。
- ピントを置くのは、開いた・初めて一覧が届いた・失われた（`body` にある）ときだけ。失われたときはスクロールさせない。置くかは `focusMoveOf`、行を押したあとの行き先と最大表示を解くかは `rowOpenPlan`（どちらも `headerTasksModel.ts`）。
- ↑↓ は `data-nav-key` のある要素を画面の順にたどる。押せる項目を足すときは、`navKeys` と描く順をそろえる。
- 行を押したときは、タスクを先に、チャットを後に開く。ピントの行き先は 1 つだけに頼む（チャットの入力欄かタスクの画面。両方に頼むと後から奪い合う）。
- コマンドの id は変えない（利用者が付けたキーは id で保存される）。

## 落とし穴
- 最大表示したパネルの裏のボタンは「ある」と出る（`main` の高さが 0 になるだけ）。見えているかは `isButtonShown` で見る。
- 開くとすぐ先頭の行にピントが移るので、押したままの Enter の繰り返しは一覧で捨てる。チャットの入力欄の側でも、送るキーの繰り返しでは送らない（composer の `fieldKeyAction`）。
- 一覧を開いたまま ⌘K を出して Esc を押すと、先に裏の一覧が閉じる（共有の `Popover` の動き）。
