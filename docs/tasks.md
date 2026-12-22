# タスクの流れの決まり

タスク（`src/features/tasks`）の状態・ステップ・レビュー・指摘・ロック・頼むボタンの細かい決まりと語彙。地図は `src/features/tasks/AGENTS.md`・`src/features/tasks/core/AGENTS.md`・`src/features/tasks/ui/AGENTS.md`、受け入れは `docs/features/tsk.md`。

## コア

- 状態は `edit_task` の `state` でどこへでも聞かずに移す（取消も。完了だけは人が完了確認から。終えたら `nextStateOf` の先へ）。実装・直しへ入ると同プロのチャットの作業場所を記録（`aiImplWorkplaceOf`。直なら確かめられる記録は残す）。
- ロック中の外の AI（`underWorker` でない）の移し・作業の書き込み（`isWorkWrite`）は `aiLockRefusal` で断り、外れていれば `claimWorker` で入れ替える。
- 片付け（知らせの印・手順・途中の断り・再開の取り消し）は `src/features/tasks/core/closing/AGENTS.md`。
- AI への文（使い方・状態ごとの案内・移したあとの案内・ツールの説明・頼み方の既定の文）と ⚙ の頼み方の説明は、状態の名前と id・移す先を表（`TASK_STATE_LABELS`・`nextStateOf`・`taskStateRef`・ボタンの `askMoveTo`・`promptKindUsageText`）から作る。手で書く文は `stateTextMismatches` で照らす（`aiTextTables`・`prompts` のテスト）。
- 状態ごとの表は `Record<TaskState, … | null>` で全部の状態を書く（一部だけの表にしない。状態を足したときの書き忘れを型の誤りにする）。作業のリストの種類と役目は `workListOf`、ステップ作成 → 作業中は `isStepsWrittenMove`（次の状態から引く）、作業の書き込みは種類ごと（`WRITE_WORKS`）と状態ごと（`STATE_WORKS`）の作業の組で決める。
- 見張り（`lockWatch`）はロックと片付けの知らせが変わったタスクだけ tasks を出し直す。求め直すのは、前に見たチャット（作業を頼まれたチャット・片付けの知らせのチャットと子孫・つないだチャット）か、その子になった・タスクにつながったチャットの知らせが来たタスクと、行が変わったタスクだけ（見張るタスクは年単位でたまるため）。状態の履歴は新しい方から要る行だけ読む。
- 作業を頼まれたチャットを新しいチャットへ入れ替える（`setWorker`）ときは、トランザクションの中でロックを見直し、前のチャットが動き出していれば入れ替えずに断る（頼む前の確かめはチャットを作る前の 1 回なので）。
- 止まった作業（`stoppedWork.ts`）: 青で作業を頼まれたチャットが替わる・人か外の AI が青から移すと、前のチャットと子孫の分を消す（`chatsToCancel`）。残すのは頼まれる前に始まり、印（AI が青へ移した・作業の書き込み。`db/workChains.ts`）のない一続きの作業だけ（AI が作った子・孫は作った側に従う）。人が移したら次の実行に一度 `movedWhileStoppedNote`（`chatsToNote`）。
- 指摘は `edit_task` の `add_finding`（チップと問い。AI に任せてよいなら ☑）・`update_finding`・`answer_finding`（「直さない」はすぐ見送り）・`select_findings`（範囲の ☑ だけ）。☑ は未対応だけ（戻すときは `reopenEffectOf`）。修正の状態へ入ると `enterFixing` が ☑（0 件なら付け、付けられなければ断る）と修正の記録をそろえる。
- AI が変えられる指摘の状態の組は `AI_FINDING_MOVES` の 1 つの表（ツールの説明もここから）。見送りは頼まれたときだけ、見送り → 修正済みは人だけ（AI は未対応へ戻して答えを受けてから直す）。
- `listOnEnter`: ステップ作成ではその種類の最新にチェックがなければ使い、あれば次を作る。実装中・修正中では続きを確定し、印がなければ最下行へ（修正中へ直に入ると、終えたレビュー後の直し）。選んだリストがいまのリスト（`used_at`）。
- 足す行は印の上へ（`add_step` の `goal` は最下行に印を付け、`set_goal` は印だけ移す）。AI は ☑ の行を直す・消す・外すを断る（`aiStepBlock`。人はいつでも）。観点も同じ（`aiViewpointBlock`。`write_viewpoints` は ☐ だけ書き直す）。
- 回は AI が始めたときに始める（`onStart`・レビュー中へ移す（実装後は呼んだチャットの作業場所を記録）・書き込みの `ensure`）。中断中の回は見ていたもの（`reviewSnapshot`）が同じなら続き、違えば閉じて新しい回（`beginPlanOf`。進行中は比べない）。抜けるのは確認へ終えるか中断して戻すだけ（人 `reviewExitBlockReason`・AI `reviewLeaveOf`。AI はほかへは中断して戻してから、人の undo は確認へ戻しても中断）。
- 頼むボタンは押すと（送信待ちでも）移し（`startButtons`）、タスクの行 ID と依頼の番号（`request_number`・戻さない `last_request_number`）を印に入れ、送る直前に行 ID・番号か状態がずれたら保留せず外して知らせる。番号は人の移しと `worker_chat_id` の入れ替えで消え、いまの依頼を人が消すと両方を空にする。レビューは頼む前と送る直前に実装場所を照らす。
- 依頼の印の行 ID は、消して取り込み直した前の行の依頼を見分けるため（新しい行は依頼の番号を 1 から振り直す）。行 ID のない前の印も古い依頼として外す。
- 指示に添える文脈（`taskContext`）は、済んだ指摘（修正済み・見送り）を 1 行（ID・題・状態）にし、根拠・内容・答え・修正内容は `read_task` だけに出す（`reviewLines` の `brief`。文脈は変わるたびに丸ごと添え直し、指摘はタスクごとにたまり続けるため）。未対応と、今回直す ☑ の未対応は全文。
- GitHub の状態はメモリだけ（アカウント・ホスト・リポジトリ・番号ごと）。待つのは送るたび 2 秒・`read_task` と詳細画面 10 秒（間に合わなければ前の答え）。聞いている途中は聞き直さず、つながらなかったアカウント・ホストだけ 5 分待たない（裏は 1 分に 1 回）。失敗は投げず、文脈の行に理由と時刻を入れない（同じ文なら添え直さない。理由は `read_task` だけ）。

## 画面

- 1 件の画面で押したものはタスク関連ウィンドウで開く（`ui/related/AGENTS.md`）。
- 片付けの選びは知らせと取消のダイアログで同じ部品（`ui/closing/`）。計画は開くたびに調べ、選びはフォルダごとに残す。注意と消せるものは消すほうを選んだときだけ出し、たどれなくなるコミットがあれば確かめ直す。
- ロック中（`lock`）は状態のメニューを知らせの文と「チャット「名前」を開く」だけにし、ドラッグ・知らせのボタン・［続ける］も止める（文は `@shared/tasks/lock`）。開くボタンは頼むボタンの行（青の状態でも）と片付けの知らせにも出し、ID で開く（`lockChatOpenOf`・`openLockChat`）。
- 頼む先: 実装後レビューは直結とその子孫で実装場所が同じもの（違えば［実装の作業場所をここにする］、不明なら新規で作業場所を選び記録）、仕様側は直結だけ。初期は `byActive` 最上位（なければ新規）。`checkBusyWorkplace` なし。
- 頼み方の文にいまない言葉（前の状態の id・知らない `edit_task` の種類。`stalePromptWordsOf`）があれば、⚙ の欄（保存した文）とポップオーバー（送る文）で知らせる。ポップオーバーの［既定に戻す］は ⚙ の文も戻す（保存した文は移行で書き換えないため）。
- 回の見出しに「☑ N 件」（`checkedLabelOf`）を出し、直す範囲の ☑ がある回は初めから開く。直すボタンのポップオーバーに直す指摘の題と最後に出た回（`fixListOf`）を並べる（古い回で付けた ☑ が、見えないまま直しに入らないように）。
- ポップオーバー（直すボタンも）はチャット枠（候補・AI・頼む文。Enter で開始）→作業場所枠（なければ省く）→下固定ボタン。止まるチェックは `canStopAfterSteps`。
- `TaskChatAiField` は権限モード除外、表記「推論の深さ」、ファストモードは `providerCan`＋対応モデル統一で、`toTaskChatOptionsPatch` は `effectiveFastMode` を必ず送る。初めは 1 行に畳み・変えた値に色。開閉と値は開始まで残す。
- ブランチ左端選択は今回限り、［∨］で 1 回設定・プロジェクト既定を変え、待機中の入力や設定変更時は古い応答を破棄する。［∨］の欄は ai の `AskPickFields`・`useAskPick`、指示の欄は変換中の Enter で提案しない。

## 語彙

| 画面の言葉 | コードの名前 | ひとこと |
|---|---|---|
| 足す欄の書きかけ | `useAddDraft`・`addDraft` | ステップ・観点を足す欄の文。タスクと欄ごとに保存 |
| タスクの状態 / 大グループ | `TaskState`・`handMoveBlockReason` / `TaskPhase` | 17 個を流れの順に 6 つ（仕様 5・実装 3・レビュー 6・完了確認・完了・取消）へ分ける。どこへでも移せる（例外はロック・メニューとドラッグで青へ・レビュー中の抜け方・完了） |
| 完了確認 | `done_checking`・`doneEntryBlockReason` | 人が結果を確かめ、片付けを選んで完了にする状態（黄）。完了へはここからだけ |
| 誰の番 / 次へ | `taskTurnOf`・`isAiTurnState` / `nextStateOf`・`workFinishOf` | 色: 紫 = 仕様作成・黄 = 人・青 = AI（〜中・〜ステップ作成）・緑 = 完了・灰 = 取消 / AI が作業を終えたときの移り先と、作業が全部済んだか（実装中はステップ・仕様レビュー修正中は ☑・実装後レビュー修正中は両方。1 件の画面の知らせと AI への案内が同じものを引く） |
| 移し方 / 入ったときに起きること | `TaskMoveVia`（PATCH の `via`）/ `enterState` | 人が移す道: メニュー（menu）・ドラッグ（drag）・知らせ（notice）・元に戻す（undo）・頼むボタン（start）/ 状態ごとに 1 つ（どの移し方でも同じ）。移しても消さない |
| 作業を頼まれたチャット | `worker_chat_id`・`workerOnMove`・`releaseWorkers` | 頼むボタンの先・青へ移した・作業を書き込んだ AI のチャット（そのチャットと子孫では替えない）。青でない状態へ移る・いまの依頼を消すと空。1 つのチャットが作業を頼まれるのは 1 つのタスクだけで、ほかのタスクの作業を頼まれる・そのチャットか親をほかのタスクにつなぐ・つながりを外す・ほかのプロジェクトへ移すと、前のタスクから外す（止まった作業は取り消さない） |
| 依頼の番号 | `request_number`・`last_request_number`・印 `task_request` | 頼むボタンで頼むたびに出す（戻らない）。人の移しと作業を頼まれたチャットの入れ替えで消え、合わない依頼は送る直前に外す |
| ロック | `TaskLock`・`taskLockOf`・`lockMoveNotice` | 作業を頼まれたチャットか子孫が作業中（回答待ちも）は、人とほかの AI の移し・［続ける］・ほかの AI の作業の書き込みを断る |
| 片付けの知らせ | `TaskClosing`・`cleanup_notice_at`・`ClosingNotice` | 完了確認と、AI が取消にしたときに出す。［完了にする］か［片付ける］・［〇〇にしない］（前の状態へ）・×（完了確認にはない） |
| 片付け / 計画 / 選んだもの | `TaskClosings` / `ClosingPlan` / `ClosingPick` | チャットのアーカイブとワークツリー・ブランチを消すこと / 何が残っているか / 消すもの |
| 止まった作業 / その取り消し | `stoppedWork`・`forgetStoppedWork` / `chatsToCancel`・表 `task_work_chains` | 通信・使用枠の待ち・確かめのカード・起動時の確かめで止まった作業 / 青で作業を頼まれたチャットが替わる・人か外の AI が青から移すと、前のチャットと子孫の分を消す（頼まれる前に始まり印のない一続きの作業は残す） |
| ステップ / リスト（実装 N・直し N）/ いまのリスト | `TaskStep` / `TaskStepList`・表 `task_step_lists` / `currentStepList`・`used_at` | 実装と直しのステップ（AI の ToDo とは別）/ 作った順に並べる。ステップ作成・実装中・修正中へ入ると作る・使う / 最後に使い始めたリスト |
| 完了条件 / 確定 | `is_goal` / `confirmed_at` | リストに 1 つの行の印 / 実装中・修正中へ入ったときにする |
| レビューの回 / 側 / 回の状態 | `TaskReview`・表 `task_reviews` / `ReviewSide` / `ReviewStatus` | 1 回の記録（終えると指摘数を固定）/ 仕様レビュー・実装後レビュー（番号は側ごと）/ 進行中・中断中・中断して閉じた・完了 |
| 見ていたもの / 観点 / 部分 | `snapshot` / `TaskReviewViewpoint`・表 `task_review_viewpoints` / `ReviewPart` | 中断した回を続けるか閉じるかを比べる .md と Git / レビューごとに見るもの / 実装後レビューのコード・仕様 |
| 終えて確認にする / 中断して戻す | `reviewExitActionsOf`・`reviewLeaveOf` | レビュー中から抜ける 2 つだけ（AI はほかへ移すと中断して戻してから） |
| レビュー指摘 | `TaskReviewFinding`・表 `task_review_findings` | 未対応・修正済み・見送りと再指摘の経緯。側（`side`）と、実装側は部分（`part`）を持つ |
| チップ / 問いと選択肢 / 答え | `needs_human` / `question`・`FindingOption`（「直さない」の理由は `skip_reason`）/ `FindingAnswer` | AI に任せてよい・人の判断が要る / 人の判断が要る指摘に AI が添える / 選択肢・そのほか・直さない（すぐ見送り） |
| ☑（直す指摘）/ 直す範囲 | `selected_for_fix` / `fixScopeOf` | 未対応だけに付く。直すのは ☑ だけ / 大グループが仕様なら仕様側、ほかは両方の側 |
| 修正の記録 / 「指摘なし」のバッジ | 表 `task_fix_records` / `noFindingsLabelOf` | 修正を始めるたびに側ごとに作り（元に戻す・ステップ作成から修正中へは続ける）、進みの分母と分子を数える / 確認の状態で直す範囲の未対応が 0 件 |
| 実装した作業場所 / レビュー先 | `impl_workplace_kind`・`ImplWorkplaceResolution` / `reviewChatCandidatesOf`・`setImplWorkplaceHere` | 実装した本体かワークツリー / 頼むチャット（実装した作業場所だけ。違えば［実装の作業場所をここにする］） |
| 進み / 進みのバー | `progressKindOf` / `StepProgressBar` | 一覧の行で状態ごとに数えるもの（観点・直す指摘・いまのリスト。仕様作成・仕様レビュー確認と修正済み・実装待ちは出さない）/ レビュー中・修正中・実装中だけ |
| 頼むボタン / 直すボタン | `startButtonsOf` / `fixButtonOf` | 状態ごとの名前・頼み方・押すと移す先（送信待ちでも）: 仕様レビュー開始・続ける・再レビュー・実行する・実装後レビューを頼む / 確認の状態の仕様修正開始・実装後レビュー指摘を直す |
| ステップを書いたら止まる / 自動の再開待ち | `STEP_STOP_TEXT` / `chatStateTextOf` | ステップ作成へ移すボタンのチェック（文末に 1 文を足す）/ 頼む先の行で自動の再開を待つチャットに出す |
