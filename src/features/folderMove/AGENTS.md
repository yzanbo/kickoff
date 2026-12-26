# 前の名前のフォルダの引っ越し（`features/folderMove`）

日本語の名前だったフォルダ・ファイル（`タスク`・`録音`・`設計` など）を、いまの名前（`_tasks`・`_recordings`・`_design` など）へ、最初の起動で 1 回だけ移す。**済んだら機能ごと消す**（下の一覧）。受け入れ: `docs/features/note.md`（NOTE-048〜050）。

## 地図
- `core/run.ts`（`startCore.ts` が、DB を開いたあと・機能を組み立てる前に呼ぶ）→ `units.ts`（ノートのフォルダの実体ごとの単位）・`tops.ts`・`fixedTops.ts`（古いフォルダと記録の有無）・`build.ts`・`plan.ts`（手順を作る）・`steps.ts`（進める・戻す）・`record.ts`・`backup.ts`・`marks.ts`・`settle.ts`（済んだ印）→ `textRewrite.ts`（文の中のパス）
- `@shared/folderMove/`: `pathMap.ts`（前 → いまのパス。決めておいたタスクは `special.ts`）・`textPaths.ts`・`promptNames.ts`
- `core/index.ts` → `holds.ts`（止める理由）・`notice.ts`（知らせ）・`paths.ts`（画面に渡すパス）
- `ui/`: 上の知らせ。［もう一度］は `core.rerun`。画面の保存は `storageMove.ts` が部品を読む前に直し（表は `storageRules.ts`）、つなぎ直して印が変わっていれば読み込み直す（`followFolderMoves`）
- ほかの機能の表は、その `core/folderMove.ts` が直す

## 決まり
- 起動は止めない。失敗は単位ごとの `pending` でファイルを戻し、続けて 2 回止まれば飛ばす。
- 記録（DB の外）してから始め、済んだ所は実物で決める。戻す間は、書けなくても続ける。
- DB は最後に、1 つのトランザクションで印と知らせまで入れる（中でファイルに触らない）。
- 記録のタスク・録音が中に 1 つもなければ、済みにしない。
- 済んだ印は置き場ごと（`dirs`）。誰かが済ませた置き場は動かさず、古い名前の残る別のフォルダに変えたら移す。
- 途中でフォルダが見えなければ、手順は残す。
- 済んだ手順を使い回すときは、行だけを直し、失敗しても戻さない。
- 中のファイルの名前は、フォルダより先に変える（あとだと、パスを取り違える）。上書きしない（`conflicts`）。
- 文は全部の単位のあとに直す。新しく動かした単位の文は全部、ほかはその単位を指すパスだけ（済んだあとの文を変えない）。直せなかったノートは `textsLeft` に覚える。
- 開発版（`devOnly`）は、既定の親フォルダと保存先の中だけに書く（リンクの先も見る）。
- 済んでいないプロジェクトは、タスクの操作（`addProjectHold`）・新しい録音（`addStartHold`）・古いフォルダを動かすことと新しい名前の中へ作ること（`addFolderHold`）を 409 で断る。送信待ちは先頭へ戻す（`QueueGateCheck.hold`）。
- 記録があるのにフォルダがなければ動かさず、［フォルダがないまま済ませる］（`setAbsent`）で次の起動に済ませる。

## 消すとき
- 丸ごと: このフォルダ・`src/shared/folderMove`・`pathMoves.ts`・各機能の `core/folderMove.ts`・名前が `folderMove` で始まるテスト。
- `git grep -iE "folder[_-]?move|引っ越しのプログラム"` に出る `src/app`・入口・`feature.ts`・`devData.ts`・`scripts`・`docs`（NOTE-048〜050）の行。
- 登録先と受け手: 上の 4 つ・`projectHolds.ts`・`startHeld`・`heldRequestNotice`・`holdGated`・`NoteNames.pending`・`packaged`・`core.rerun`・`rerunCore`・`rerunInUseConfirm`・入口の `createNoteDirs` と `createProjectStore`。
- 利用者の Mac: `<保存先>/folder-move`・`meta` の `folder_move%`。

## テスト
- `run.test.ts` は全部の区切りで落とす・失敗させる。端の形は `runEdges.test.ts`、置き場ごとは `runPlaces.test.ts`。準備は `testing.ts`。
