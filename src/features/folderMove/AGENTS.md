# 前の名前のフォルダの引っ越し（`features/folderMove`）

日本語の名前だったフォルダ・ファイル（`タスク`・`録音`・`設計` など）を、いまの名前（`_tasks`・`_recordings`・`_design` など）へ、最初の起動で 1 回だけ移す。**済んだら機能ごと消す**（消すものは下の一覧）。受け入れ: `docs/features/note.md`（NOTE-048〜050）。

## 地図
- `core/run.ts`（`startCore.ts` が、DB を開いたあと・機能を組み立てる前に呼ぶ）→ `units.ts`（ノートのフォルダの実体ごとの単位）・`build.ts`・`plan.ts`（手順を作る）・`steps.ts`（進める・戻す）・`record.ts`（記録）・`backup.ts`（控え）・`marks.ts`（済んだ印）→ `textRewrite.ts`（文の中のパス。`places.ts`・`textLinks.ts`）
- `@shared/folderMove/`: `pathMap.ts`（前のパス → いまのパス。決めておいたタスクは `special.ts`）・`textPaths.ts`・`promptNames.ts`（文）・`types.ts`
- `core/index.ts`（起動の結果を受け取る）→ `holds.ts`（止める理由）・`notice.ts`（知らせ）・`paths.ts`（画面に渡すパス）
- `ui/`: 上の知らせ（`noticeModel.ts`）。［もう一度］はコアを起こし直す（`core.rerun`）。画面の保存は `storageMove.ts` が部品を読む前に直す（キーの表は `storageRules.ts`）
- ほかの機能の表は、その `core/folderMove.ts` が直す

## 決まり
- 起動は止めない。失敗は単位ごとの `pending` で、ファイルは戻す。
- どこまで済んだかは、実物を見て決める（`steps.ts`）。記録してから始める。
- DB は最後に、1 つのトランザクションで済んだ印まで入れる。中ではファイルに触らない（取り消しで戻らない）。
- 記録は DB の外に置く（DB だけ前の控えに戻しても分かるように）。
- 中のファイルの名前は、フォルダより先に変える（あとだと、パスを当て直すときに取り違える）。
- 上書きせず、同じ名前があれば元の名前で残す（`conflicts`）。
- 文は、全部の単位のあとに、済んだ単位の分だけで直す。失敗しても戻さず次の起動で続け、単位が増えたら全体に当て直す。
- 開発版（`scope: "devOnly"`）は、既定の親フォルダと保存先の中だけに書く（`mayTouch`）。外は、動かすものがなければ済みにする。
- 続けて 2 回止まった単位は、次の起動では飛ばす。
- 済んでいないプロジェクトは、置き場に触るタスクの操作・頼むボタン・AI の書き込み（`addProjectHold`）と、新しい録音（`addStartHold`）を 409 で断る。古いフォルダは動かさせない（`addFolderHold`）。読み書きは止めない。送信待ちの依頼は、先頭へ戻して止める（`QueueGateCheck.hold`）。
- 起動のあとに作ったプロジェクトは、古いフォルダがなければ使うときに印を付ける。
- 記録があるのにフォルダがなければ動かさず、［フォルダがないまま済ませる］が選ばれたら（`setAbsent`）、次の起動で済ませる。

## 消すとき
- 丸ごと: このフォルダ・`src/shared/folderMove`・`src/shared/foundation/pathMoves.ts`・各機能の `core/folderMove.ts` と入口の行（「引っ越しのプログラムと一緒に消す」のコメント）・`src/app/renderer/folderMoveStorage.test.ts`。
- 呼び出し: `startCore.ts`・`main.tsx` の `applyFolderMoves`・`CoreEnv.folderMove`・`CorePrepared.folderMove`・`packaged`・`core.rerun`・`CoreProcess.rerun`。
- 登録先: 上の 4 つ。
- 表と記録: `DEV_DATA_SEED_RULES` の `folder-move` と `folder_move%`・`FEATURES` と機能の表の行・ルートと SSE の種類の記録。

## テスト
- `core/run.test.ts` は全部の区切りで落とす・失敗させる。起動の通しは `src/app/core/scenarios/folderMoveStart.test.ts`。準備は `core/testing.ts`。
