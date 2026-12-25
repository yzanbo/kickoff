# 前の名前のフォルダの引っ越し（`features/folderMove`）

日本語の名前だったフォルダ・ファイル（`タスク`・`録音`・`設計` など）を、いまの名前（`_tasks`・`_recordings`・`_design` など）へ、最初の起動で 1 回だけ移す。**済んだら機能ごと消す**（消すものは下の一覧）。受け入れの一覧: `docs/features/note.md`（NOTE-048）。

## 地図
- `core/run.ts`（`runFolderMove`。`startCore.ts` が、DB を開いたあと・機能を組み立てる前に呼ぶ）→ `units.ts`（ノートのフォルダの実体ごとの単位）・`build.ts`・`plan.ts`（手順を作る）・`steps.ts`（進める・戻す）・`record.ts`（記録）・`backup.ts`（控え）・`marks.ts`（済んだ印）・`special.ts`（決めておいた 3 つのタスク）
- `@shared/folderMove/pathMap.ts`（前のパス → いまのパス）・`types.ts`（結果）
- ほかの機能の表のパスは、その機能の `core/folderMove.ts` の関数が直す（`moveRows` が並べて呼ぶ）

## 決まり
- 起動は止めない。失敗は単位ごとの結果（`pending`）にして、動かしたファイルは元に戻す。
- どこまで済んだかは、記録ではなく実物を見て決める（`steps.ts`。記録を書く前後のどちらで落ちても同じ所から続く）。手順は記録に書いてから始める。
- DB を直すのは最後で、1 つのトランザクションに済んだ印まで入れる。中ではファイルに触らない（取り消しで戻らないため）。
- 記録は DB と別のファイルに置く（DB だけ前の控えに戻しても、ファイルがどこまで動いたかが分かる）。
- 中のファイルの名前は、フォルダを動かす前に変える（あとにすると、途中の名前が別のファイルのいまの名前と同じになり、パスを当て直すと取り違える）。
- 上書きしない。同じ名前があれば元の名前のまま残し、結果の `conflicts` に出す。
- 開発版（`scope: "devOnly"`）は、既定の親フォルダと保存先の中だけを動かす。
- 続けて 2 回途中で止まった単位は、次の起動では飛ばす。

## 消すとき
- このフォルダ・`src/shared/folderMove`・`src/shared/foundation/pathMoves.ts`・各機能の `core/folderMove.ts` と入口の行（「引っ越しのプログラムと一緒に消す」のコメント）・`startCore.ts` の呼び出し・`CoreEnv.folderMove`・`packaged`・`DEV_DATA_SEED_RULES` の `folder-move` と `folder_move%`・`FEATURES` と機能の表の行。

## テスト
- `core/plan.test.ts`・`core/run.test.ts`（全部の区切りで落とす・失敗させる）・`src/app/core/scenarios/folderMoveStart.test.ts`。準備は `core/testing.ts`。
