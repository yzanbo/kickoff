# 前の名前のフォルダの引っ越し（`features/folderMove`）

日本語の名前だったフォルダ・ファイル（`タスク`・`録音`・`設計` など）を、いまの名前（`_tasks`・`_recordings`・`_design` など）へ、最初の起動で 1 回だけ移す。**済んだら機能ごと消す**（消すものは下の一覧）。受け入れの一覧: `docs/features/note.md`（NOTE-048・049）。

## 地図
- `core/run.ts`（`runFolderMove`。`startCore.ts` が、DB を開いたあと・機能を組み立てる前に呼ぶ）→ `units.ts`（ノートのフォルダの実体ごとの単位）・`build.ts`・`plan.ts`（手順を作る）・`steps.ts`（進める・戻す）・`record.ts`（記録）・`backup.ts`（控え）・`marks.ts`（済んだ印）・`special.ts`（決めておいた 3 つのタスク）
- `@shared/folderMove/pathMap.ts`（前のパス → いまのパス）・`types.ts`（結果）
- `core/index.ts`（`createFolderMove`。起動の結果を受け取る）→ `holds.ts`（済んでいないプロジェクトを止める理由）・`notice.ts`・`routes.ts`（知らせ）
- `ui/`: 画面の上の知らせ（文は `noticeModel.ts`）。［もう一度］はコアを起こし直す（`core.rerun`）
- ほかの機能の表のパスは、その機能の `core/folderMove.ts` の関数が直す（`moveRows` が並べて呼ぶ）

## 決まり
- 起動は止めない。失敗は単位ごとの `pending` にして、ファイルは戻す。
- どこまで済んだかは、記録ではなく実物を見て決める（`steps.ts`）。手順は記録に書いてから始める。
- DB を直すのは最後で、1 つのトランザクションに済んだ印まで入れる。中ではファイルに触らない（取り消しで戻らないため）。
- 記録は DB と別のファイルに置く（DB だけ前の控えに戻しても分かるように）。
- 中のファイルの名前は、フォルダを動かす前に変える（あとにすると、パスを当て直すときに取り違える）。
- 上書きしない。同じ名前があれば元の名前のまま残し、結果の `conflicts` に出す。
- 開発版（`scope: "devOnly"`）は、既定の親フォルダと保存先の中だけを動かす。
- 続けて 2 回途中で止まった単位は、次の起動では飛ばす。
- 済んでいないプロジェクトは、置き場に触るタスクの操作・頼むボタン・AI の書き込み（tasks の `addProjectHold`。表は `projectHolds.ts`）と、新しい録音（meetingRecording の `addStartHold`）を 409 で断る。古いフォルダとその中は動かさせない（notes の `addFolderHold`）。読み書きは止めない。送信待ちの依頼は、先頭へ戻して止める（chat の `QueueGateCheck.hold`）。
- 印のないプロジェクト（起動のあとに作った・ノートのフォルダを決めた）は、使うときに古いフォルダがなければその場で印を付ける。
- 記録があるのにフォルダがなければ動かさず、［フォルダがないまま済ませる］が選ばれたら（`setAbsent`）、次の起動で済ませる。

## 消すとき
- このフォルダ・`src/shared/folderMove`・`src/shared/foundation/pathMoves.ts`・各機能の `core/folderMove.ts` と入口の行（「引っ越しのプログラムと一緒に消す」のコメント）・`startCore.ts` の呼び出し・`CoreEnv.folderMove`・`packaged`・`DEV_DATA_SEED_RULES` の `folder-move` と `folder_move%`・`FEATURES` と機能の表の行・上の 4 つの登録先（`addProjectHold`・`addStartHold`・`addFolderHold`・`hold`）・`core.rerun` と `CoreProcess.rerun`・`CorePrepared.folderMove`・記録（ルートと SSE の種類）。

## テスト
- `core/plan.test.ts`・`core/run.test.ts`（全部の区切りで落とす・失敗させる）・`core/routes.test.ts`（止めるもの）・`ui/noticeModel.test.ts`・`src/app/core/scenarios/folderMoveStart.test.ts`。準備は `core/testing.ts`。
