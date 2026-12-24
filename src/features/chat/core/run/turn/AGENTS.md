# 1 回の実行（`chat/core/run/turn`）

作業場所を決めてプロバイダーを動かし、知らせを記録に残し、結果をチャットに反映する。

## ワークフロー
Claude が Workflow ツールで動かす、多くのサブエージェント。

- 1 回につき記録 `workflow` の 1 行を持ち、動いている間は書き換える（`workflowRecorder.ts`。1 秒に 1 回まで。再開の ID と終わりはすぐ）。終わった所には印 `workflow_end` を足し、中身は `workflow` の行から引く。
- 途中で止まったこと（`cut`）も同じ行の `status` に書く。`close()` を `applyResult` の前と例外の道の両方で呼ぶ。コアが落ちたら、起動のときに `endInterruptedTurns` が直す。
- 作業の中断では、AI が「停止」で閉じる。これだけを止めた `stopped` と分けるため、`cut` にする。
- 書き換えは `updateWorkflow`（索引の覚えは 1 件だけ差し替え）。持っている画面が追いつけるよう、`?after=` は `workflow` の行を送り直し、会話の乗り換えは付け替えた行を届け直す。
- `ultracode` を効かせるかは `turnUltracode`（オンのチャットだけモデルの一覧を読む）。
