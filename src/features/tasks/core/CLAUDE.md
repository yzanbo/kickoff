# タスクのコア（AI のツール・添える文脈）

AI がタスクとタスク候補を扱うツール（kickoff_chat の 8 つ）と指示に添える文脈。受け入れ: `TSK-023`。

## 地図
- `tools.ts`: ツールの組（order 65）と使い方の文（共通のチャットには足す）。操作は引数 `kind` でまとめる。名前・種類・表示の文は `@shared/tasks/tools.ts`
- `aiTaskBase.ts`: 呼んだチャットと指したプロジェクト `toolTarget`・承認 `approveTaskWrite`・つながりの文。中身は `aiTaskReads.ts`・`aiTaskWrites.ts`・`aiTaskProposals.ts`
- `aiView.ts`: AI に見せる形（見せないノートを除く・参考資料の場所と有無・足す先を相対パスに）。文は純粋な `aiText.ts`
- `turnParts.ts`: 指示に添える文脈（chat の `addTurnContributor`・order 65）。`turnNotes.ts`: 人の番へ移したことを通知へ（`addTurnNote`）

## 決まり
- どれも聞かずに使わせ、記録は `ai`。作る・名前を変える・取消の理由を直す・候補をゴミ箱へ・フォルダの操作は頼まれたときだけ（使い方の文）。
- 状態は `edit_task` の `state` で `aiCanMove` の先へ聞かずに移す（完了は人だけ）。実行待ちにする・取消・取消から戻す・確定したステップを消す / 書き換える・つなぎ替え・候補の完了 / 取消は `propose_task` の確かめで、AI を待たせない。合わない状態は出す前に断る（`proposalApplies`）。結果に確かめ ID（`proposalMark`）を書く。
- 変えるのはいまの回のステップだけ。確定した実行のステップは足すだけ（ほかは `edit_steps` の確かめへ）。レビューのリストは確かめなし（`write_review_steps`）。
- つなぐのは呼んだチャットだけで、どこにもつながっていないときだけ。ほかのタスクにつながっていれば断り、`relink_chat` の確かめへ。`create_task` は作ったタスクに同じ決め方でつなぐ（確かめは出す）。外すのはよい。タスクを消す・ほかのチャットをつなぐツールは作らない。
- 共通のチャットは `project`・`ref_project` でほかのプロジェクトのタスクも指す。変える・確かめを出すときは `approveAiWrite` で、先に全部確かめてから聞く。ほかのプロジェクトのタスクには呼んだチャットをつながず、移すか作るかを利用者に聞かせる。番号だけなら共通のタスク、ほかのプロジェクトは番号の前に名前（`taskRef`）。参考資料のタスクも読み手から見て書く（読めないプロジェクトは出さない）。
- AI に見せないノート（notes の `hiddenDirs`）: タスクの置き場がその中なら断り、文脈も出さない。中を指す参考資料・フォルダは文に出さず、足すのも断る（symlink の先も見る）。
- 一覧は完了・取消を省く（`include_closed`）。結果は短く番号入り。
- 文脈は様子（`standingContext`。同じ文は添えない・手での圧縮には出さない）: タスクの中身・使い方・次にすること・押されていない確かめ（つながっていなくても自分の分）。無くなったら `TASK_CONTEXT_GONE`。押した結果は一度だけ（`turnContext`）。
- 伝えた結果の ID はチャットごとにメモリーで、最後まで終わったら覚える（`afterTurn`）。起動し直した・初めて・タスクが変わったら最近の 3 件。圧縮前指示の回（`pre_compact`）では覚えない。チャットを忘れたら（`onForget`）捨てる。

## 落とし穴
- ツールを変えたら `app/core/net/mcpTools.test.ts` を `--update` で直す。
- テスト: `tools`・`tools.proposals`（確かめ・候補・共通のチャット）・`turnParts`・`turnNotes`・`aiText`・`paletteItems`（`open_tool_view` のタスク）。表示の文は `app/shared/aiToolViews.test.ts`。
