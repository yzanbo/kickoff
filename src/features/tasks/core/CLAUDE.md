# タスクのコア（AI のツール・送るたびの指示の節）

AI がタスクと受け箱を扱うツール（kickoff_chat の 8 つ）と、送るたびの指示の「タスク」の節。受け入れ: `docs/features.md` の `TSK-023`。

## 地図
- `tools.ts`: ツールの組（order 65）と使い方の文（共通のチャットには足す）。操作は種類の引数 `kind` でまとめる。名前・種類・表示の文は `@shared/tasks/tools.ts`
- `aiTaskBase.ts`: 呼んだチャットと指したプロジェクト `toolTarget`・承認 `approveTaskWrite`・つながりの文。中身は `aiTaskReads.ts`・`aiTaskWrites.ts`・`aiTaskProposals.ts`
- `aiView.ts`: AI に見せる形（AI に見せないノートを除く・参考資料の場所・足す先を相対パスに）。文は純粋な `aiText.ts`
- `turnParts.ts`: 送るたびの節（chat の `addTurnContributor`。contributor の order 65、節は notes 500 と chat 600 の間の 550）

## 決まり
- どれも聞かずに使わせ、記録は `ai`。作る・名前を変える・取消の理由を直す・候補をゴミ箱へ入れるのは頼まれたときだけ（使い方の文で伝える）。
- 聞かずに移せるのは実行待ち → 実行中（`edit_task` の `start`）だけ。ほかの移り方・確定したステップを消す / 書き換える・つなぎ替え・候補の済 / 取消は `propose_task` の確かめで、AI を待たせない。合わない状態は出す前に断る（`proposalApplies`）。結果に確かめ ID（`proposalMark`）を書く。
- 確定したステップは足すだけ（`edit_step`・`remove_step` は断り、`edit_steps` の確かめへ案内する）。
- つなぐのは呼んだチャットだけで、どこにもつながっていないときだけ。ほかのタスクにつながっていれば断り、`relink_chat` の確かめへ（その chat_id はいつも呼んだチャット）。外すのはよい。タスクを消す・ほかのチャットをつなぐツールは作らない。
- 共通のチャットは `project` でほかのプロジェクトのタスクも読む（聞かない）。変える・確かめを出すときは `approveAiWrite`（設定 `ai_write_other_projects`）で、先に全部確かめてから聞く。ほかのプロジェクトのタスクには呼んだチャットをつながず、移すか作るかを利用者に聞かせる。
- AI に見せないノート（notes の `hiddenDirs`）: タスクの置き場がその中なら断り、節も出さない。中を指す参考資料・フォルダは文に出さず、足すのも断る（symlink の先も見る）。
- 一覧は済・取消を省く（`include_closed` で出す）。結果の文は短く、番号を入れる。
- 節は送るたびに書き直す（圧縮しても次の作業でまた入る）。つながったタスクの中身（番号・名前・状態・ステップとチェック・フォルダ・参考資料とメモ・取消の理由・使い方・次にすること）と、このチャットに関わる確かめ（押されていないもの・前に送ったあとの結果）。つながっていなくても、自分が出した確かめがあれば出す。
- 伝えた結果の ID はチャットごとにメモリーで覚える（時刻で比べると、同じミリ秒で漏れる・重なる）。起動し直した・初めて・タスクが変わったときは「最近の」として 3 件。圧縮の回（`pre_compact`・`compact`）では覚えない。チャットを忘れたら（`onForget`）捨てる。

## 落とし穴
- ツールの名前・引数・使い方の文を変えたら、`src/app/core/net/mcpTools.test.ts` の記録を `--update` で直す（`taskToolGroup` は `unused` の力で組む。使い方の文は `store` を読む）。
- テスト: `tools`・`tools.proposals`（確かめ・受け箱・共通のチャット）・`turnParts`・`aiText`（`.test.ts`）。表示の文は `src/app/shared/aiToolViews.test.ts`。
