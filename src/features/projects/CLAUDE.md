# プロジェクト（`features/projects`）

プロジェクトの印・色・タグ・並び・メニュー・画面・編集のダイアログ（節は settings の `settingsSections`）・新しいプロジェクト・ツールパネル。サイドバーの見出しは `src/features/sidebar/CLAUDE.md`、ボードは `src/features/board/CLAUDE.md`。受け入れの一覧: `docs/features.md` の `PRJ-`。

## 地図
- `core/service.ts`（HTTP を知らない手順）・`core/routes.ts`（取り決め `@shared/projects/contract.ts`）・上の機能の口 `ProjectsApi`
- `ui/page/`（プロジェクトの画面）・`ui/projectViews.ts`（拡張点 `projectViews`・`ProjectViewHost`）・`ui/settings/`・`ui/new/`・`ui/toolPanel/`
- `ProjectMark`（名前と並べるなら `ProjectMarkedName`）・`useVisibleProjects`・`projectOrder.ts`・作成先 `projectTargets.ts`・`tagActions.ts`・`folderOverlaps.ts`

## 決まり
- プロジェクトの色を出すのは印 `ProjectMark` だけ。札の地と枠の色は `ProjectMark.css`（サイドバーの見出しは `ProjectList.css`）。色は店の `Project.hue`（部品は `useProjectHue(id)`、塗る要素は `projectTone`。共通は灰色）。
- 見せるプロジェクトは `useVisibleProjects`。並びは `@shared/projects/order.ts`（スマホも。共通は先頭・絞っても残す・`reorderableIds` の外）。
- 共通（`kind` あり）は API・店に残す。判定と呼び名は `@shared/projects/kinds`（操作の所は `isUserProject`、Git の作業場所は `hasGitWorkplace`、画面は `useIsCommonProject`）。HTTP の口は `requireUserProject` で 409（PATCH は共通でも `COMMON_PATCH_KEYS` を通す）、店の `update` は断らない。持ち主がフォルダを変えるときは `ProjectsApi.changeOwnedFolder`（作業中なら 409、チャットは `afterRepoMove` で移す）。
- アーカイブする・戻すは必ず確かめる（`confirmArchiveProject` / `confirmRestoreProject`）。
- 操作は右クリックの `useProjectMenu` に入れる（共通は `CommonMenu`）。すべてのプロジェクトに効く設定はサイドバーの見出しに置く。
- 印の中身は `@shared/projects/icon.ts`、欄と切り抜きは `settings/icon/`。画像は表 `project_icons`（一覧に入れない。`core/icon.ts`）。
- タグの整え方は `@shared/projects/tags.ts`、名前の変更・削除は `tagActions.ts`。
- フォルダの被りは `folderOverlaps.ts`（ノートは `NoteOverlapNotice`）で知らせる。
- `openNewProject(request)` で開く（作ったあとの処理は値で渡す）。プロジェクトがなければ先に `NoProjectsGuide`。
- 上の機能の力は `ProjectsApi` の口に登録してもらう（作業中か・ゴミ箱は chat、確かめの選択は notes（`addTrashChoice`・`projectTrashChoices`。値は行に持ち chat の `addProjectPurgeStep` へ）、フォルダ・設定の変更後は workplaceMove・github）。画面の口: `projectGit`・`projectChats`・`projectGroups`・`newProjectAfters`。

## 落とし穴
- タグの絞り込み（`useProjectTagFilter`）は一覧・ショートカット・要対応の数・⌘⇧A に効く。
- もうないプロジェクト（`missing`）は中身を出さない。
- プロジェクトの画面は拡張点 `projectViews` に登録し、どこも `ProjectViewHost` で描く（違いは `place`。右の欄は `chatSideView.ts`）。出すかは `canShowProjectView`。書きかけは `viewLeave.ts`。
- 真ん中はボード・チャットだけ（`ProjectViewSwitch`）。ほかの画面はどこからも `openToolView` でツールパネルに開く（別ウィンドウならそこへ送る）。並べ替えは `useToolBarOrder.ts`、置く辺は `toolPanelPosition`（全体で 1 つ）、出す辺は `toolPanelLayoutModel.ts`。
- 見出しの行は隠せない（切り替えがある）。「寄せたときだけ表示」はドラッグ領域にしない。
- テスト: `core/*.test.ts`（API は `routes.*`）・`ui/**/*.test.ts`。
