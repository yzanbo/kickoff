# チャットの実行（`features/chat/core`）

送ってから終わるまでの 1 回の実行と、送信待ち・再開・巻き戻し。純粋な `step` と、命令を実行する殻 `ChatRunner`。

## 地図
- `run/machine/`: `step`・型 `types.ts`・預かる理由 `state.ts`（`holdOf`）・終わりにすること `turnEnd.ts`・再開の決まり `recovery.ts`
- `run/chatRun.ts`: チャットごとの `ChatRun`（`run` は `step` の答えだけで変わる）
- `run/turn/`: 1 回の実行（`execute`・`params`・`standing`・`providerEvents`・`result`）。`run/recovery/`: 見張り・カード
- `input.ts`（`beforeRun`）・`sessionSwitch.ts`・`tools/`（`kickoff_chat` の組・`lateTools.ts`）・`transcript.ts`・`autoArchive.ts`・控え `snapshots/`

| 状態機械 | 中身 |
|---|---|
| 状態 `Phase` | `idle` → `preparing` → `turn`（`tell`・`compaction`）→ `settling` → `idle` |
| 出来事 `RunEvent` | 利用者（`send`・`queue*`・`editing`・`cancel`・`compact`・`clear`）・実行（`turn_*`・`tell_*`・`compacting`・`settled`）・再開（`online`・`clock`・`answer_*`）・門 |
| 命令 `Effect` | `start_turn`・`tell`・`abort_turn`・`record`・`reply` / `reject`・`watch`・`ask_*`・`run_turn_end_tasks` |

## 決まり
- 作業中（`isBusy`）= `phase` が `idle` でない（これ 1 つ）。作業中にできない操作は `requireIdle` で 409、用意して確定する流れは `withIdleChat`。
- 送る関数は `message`（`when`）1 本と `queue`・`queueSend`。`now` は預かりに置き、`tell_ready` で頭から足す。発言の印はどの道も `marksOf`。
- 送信待ちと預かりは `Outbox` 1 つで、変わるたびに `chat_outbox` に丸ごと書く。`gates.restart`・`gates.recovery` は送らない。
- 信頼の門（`provideTrustGate`・`env.trustHold`）で始めない作業は送信待ち（`gates.trust`）、回答待ちは承認 `trust`。
- 上の機能は `addTurnContributor` で足す（`afterTurn` は失敗でも 1 回呼ぶ）。`hiddenDirs` は読める場所から外す。
- 選択は `resolveChatOptions`。砂場と編集先の制限は作成時にアプリの既定を書く（分岐は引き継ぐ）。
- 巻き戻し・分岐・子チャットは記録で引き継ぎ（`continuation.ts`・`transcriptHandoff*.ts`）、ファイルは控えから戻す。
- ToDo: `ProviderCallbacks.todos` を直前の写しに重ね変化時だけ `todo_snapshot` を書き（`todoSnapshot.ts`）、`POST /api/chats/:chatId/todo-resolutions`（`requireIdle`・SSE）で `todo_resolution` を書く（どちらも `INDEX_TYPES`）。
- AI のツールは都度対象を引き直す。自分を含む操作は `reserveAtTurnEnd` で終わりに。承認は `create_chat`・`move_workplace` の carry・他プロジェクト書き込み。

## 落とし穴
- `chat_delta` はほかの知らせより先に配る（詳細の `streaming_text` と `offset` で重なりを捨てる）。失敗は投げずに未読の失敗と `error` の記録に。
- `ChatLive` は詳細の `live` と SSE の `chat_live` が同じ形で、変わるたびに丸ごと配る（`status` が変われば `chat` の直後も）。
- 終えるとき `shutdown` は作業中に `resume_pending` を付け、待たずに DB を閉じる。起動では抜けた `result` を `endInterruptedTurns` が足し、残ったチャットは未読の失敗に、印のものは再開の確かめへ（`recoverInterrupted`）。
- `chats.active_at`（一覧の並び）を進め、`failure_handling` を消すのは `status` を変える更新だけ。ゴミ箱のチャットは `store.chats` の読み取りから外す（足すときも。`sessionInUse` は数える）。
- ターンの頭は `result` の直後（自分の発言で数えない）。`after` の記録が消えていれば `after_missing`。
- 枠が戻る時刻は待つ時間でなく時計で見る。
