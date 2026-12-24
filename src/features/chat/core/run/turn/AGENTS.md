# 1 回の実行（`chat/core/run/turn`）

作業場所を決めてプロバイダーを動かし、知らせを記録に残し、結果をチャットに反映する。

## ワークフロー
Claude が Workflow ツールで動かす、多くのサブエージェント。

- 1 回につき記録 `workflow` の 1 行を持ち、動いている間は書き換える（`workflowRecorder.ts`。1 秒に 1 回まで。かかった時間だけの変化では書かない。再開の ID と終わりはすぐ）。終わった所には印 `workflow_end` を足し、中身は `workflow` の行から引く。
- 途中で止まったこと（`cut`）も同じ行の `status` に書く。`close()` を `applyResult` の前と例外の道の両方で呼ぶ。コアが落ちたら、起動のときに `endInterruptedTurns` が直す。書き換えたら、お知らせ（`stopped_workflows`）も一緒に足す。
- 作業の中断では、AI が「停止」で閉じる。これだけを止めた `stopped` と分けるため、`cut` にする。
- 1 件だけ止めたものの終わりは、次に Claude Code が起きたときにもう一度届く。ワークフローの印がなくサブエージェントの終わりに見えるので、`providerEvents.ts` が `workflow` の行と突き合わせて外す。
- 書き換えは `updateWorkflow`（索引の覚えは 1 件だけ差し替え）。持っている画面が追いつけるよう、`?after=` は `workflow` の行を送り直し、会話の乗り換えは付け替えた行を届け直す。
- 再開の判断は `@shared/chat/workflows.ts`（画面もコアも同じ）。頼むものは発言の印 `resume_workflows`（`task_id`。API は `"stopped"` = 止まった作業の全部も受ける）で運び、`core/workflowResume.ts` が送る直前に確かめ直して値を添える。記録には実際に頼んだものだけを残す。
- 「再開した」は持たない: 同じ Run ID の新しい行があれば再開済み。`args` は呼び出しの記録から、スクリプトの場所は `sessions.workflowScript` で組み立てる。
- `ultracode` を効かせるかは `turnUltracode`（オンのチャットだけモデルの一覧を読む。待つのは上限まで・中断まで）。
- 例外で終わった作業は `result` が残らないので、`error` に `turn_end` を付ける。作業の終わりは `@shared/chat/turnEnds.ts` で両方を読む。途中で足す `error` には付けない。
