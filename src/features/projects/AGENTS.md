# プロジェクト（`features/projects`）

サイドバーの見出しは sidebar、ボードは board。受け入れ: `docs/features/prj.md`。

## 地図
- `core/service.ts`（HTTP を知らない手順）・`core/routes.ts`（取り決め `@shared/projects/contract.ts`）・登録先 `ProjectsApi`
- `ui/page/`（プロジェクトの画面）・`ui/projectViews.ts`（拡張点 `projectViews`）・`ui/settings/`（`openProjectSettings` と `ProjectEditDialog` の `onAppDialogCloseRequested("projectSettings")`）・`ui/new/`・`ui/toolPanel/`・`ui/allViews/`（拡張点 `allViews`）
- `ProjectMark`（名前と並べるなら `ProjectMarkedName`）・`projectOrder.ts`・作成先 `projectTargets.ts`・⌘K の行 `paletteSources.ts`（設定の計算 `settingsRowsModel.ts`。ゴミ箱の中身 `trashPaletteSource.tsx` は画面を出す projects が持ち、頼み `trashItem` で行を光らせる。AI の探す・開くは `core/paletteItems.ts` で、見せないノートは除く）・最近開いたもの `recentRefs.ts`

## 決まり
- プロジェクトの色は印 `ProjectMark` だけが出す（地と枠は `ProjectMark.css`）。色は `Project.hue`（部品は `useProjectHue(id)`、塗るのは `projectTone`。共通は灰色）。
- 見せるプロジェクトは `useVisibleProjects`。並びは `@shared/projects/order.ts`（スマホも。共通は先頭・絞っても残す・`reorderableIds` の外）。
- 共通（`kind` あり）は API・店に残す。判定と呼び名は `@shared/projects/kinds`（操作は `isUserProject`、Git の作業場所は `hasGitWorkplace`、画面は `useIsCommonProject`）。ルートは `requireUserProject` で 409（PATCH は共通でも `COMMON_PATCH_KEYS` を通す）、店の `update` は断らない。持ち主がフォルダを変えるときは `ProjectsApi.changeOwnedFolder`（作業中なら 409、チャットは `afterRepoMove` で移す）。
- アーカイブ・戻すは確かめる（`confirmArchiveProject` など）。削除の前に書きかけも確かめる（一緒に閉じる別ウィンドウは `projectWindows` に登録）。
- 操作は右クリックの `useProjectMenu`（共通は `CommonMenu`）。
- 印の中身は `@shared/projects/icon.ts`、欄と切り抜きは `settings/icon/`。画像は表 `project_icons`（一覧に入れない。`core/icon.ts`）。
- グループは `ui/groups/AGENTS.md`。タグの整え方は `@shared/projects/tags.ts`、操作は `tagActions.ts`。
- フォルダの被りは `folderOverlaps.ts`（ノートは `NoteOverlapNotice`）で出す。
- `openNewProject(request)` で開く（完了後の処理は値で渡す）。0 件なら先に `NoProjectsGuide`。
- 上の機能の力は `ProjectsApi` に登録する（作業中か・ゴミ箱は chat、ノートのフォルダを動かせない・しまえない間（`addFolderLock`）は meetingRecording、確かめの選択は notes（`addTrashChoice`・`projectTrashChoices`。値は行に持ち chat の `addProjectPurgeStep` へ）、フォルダ・設定の変更後は workplaceMove・github）。画面の拡張点: `projectGit`・`projectChats`・`projectChatGroups`・`newProjectAfters`。

## 落とし穴
- グループの絞り込み（`useProjectGroupFilter`）は一覧・ショートカット・要対応の数・見出しの組・⇧⌘A に効く。
- もうないプロジェクト（`missing`）は中身を出さない。
- プロジェクトの画面は `projectViews` に登録し（名前は `@shared/<機能>/viewNames.ts`）、どこも `ProjectViewHost` で描く（違いは `place`）。出すかは `canShowProjectView`。書きかけは `viewLeave.ts`。
- 中央はボード・チャットだけ（`ProjectViewSwitch`・キー `viewSwitchKeys.ts`。見出しの行はいつも出す）。ほかはツールパネル（`ui/toolPanel/AGENTS.md`）。
- 「全」の画面は `allViewContributions` で登録（⌘K・離れる前の確かめも）、`AllViewHost` で描く。
- テスト: `core/*.test.ts`（API は `routes.*`）・`ui/**/*.test.ts`。
