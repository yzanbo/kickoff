# タスクの一覧（`features/tasks/ui/list`）

ツールパネルの「タスク」の一覧（`TaskList`）。状態と操作は `useTaskList.ts`、描くのは `TaskList.tsx`・`TaskListSections.tsx`。ほかの決まりは `src/features/tasks/AGENTS.md`。

## 地図
- `useTaskHighlight.ts`・`highlightModel.ts`: いま見えているチャットのタスクの行に灰色の地（`.list-item.selected`）

## 決まり
- 灰色にするのは、サイドバーで灰色になる行と同じチャット（URL の中央のチャット＋右の欄で見えている子チャット。アーカイブしたチャットも）がつながるタスク。つながり方（直に・子チャット・ファイルのチャット）は分けない。一覧と違うプロジェクトのチャットは、番号が同じでも数えない。
- 中央のチャットは `useRoute`（別ウィンドウでも、一覧はメインのウィンドウの URL の `RouteContext` の内側）、右の欄は `useVisibleChildChats`（別ウィンドウへは chatPanel の `childChatsRelay.ts` が届ける）、チャットは `useKnownChats` の `fetch` で引く（別ウィンドウは中央のチャットの詳細を読んでいないので、一覧にないアーカイブ済みは行を取る）。
- タスク候補の行は目立たせない（`chat.task` は番号付きのタスクだけを指す）。
