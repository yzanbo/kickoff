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
- 選択は `resolveChatOptions`。制限は作成時に既定かローカル指定（`assertCreateRestrictions`・端末 403）を書き、途中変更は `PUT /api/chats/:chatId/restrictions` で `notice`（`restrictions_changed`）と 1 取引で保存し SSE 同期（分岐は引き継ぐ）。
- 巻き戻し・分岐・子チャットは記録で引き継ぎ（`continuation.ts`・`transcriptHandoff*.ts`）、ファイルは控えから戻す。
- ToDo: `ProviderCallbacks.todos` を直前の写しに重ね（空除外・文上限 `TODO_CONTENT_MAX`、`provider_switched` / `stale` 境界後の再送は再記録）変化時のみ `todo_snapshot` を書き（`todoSnapshot.ts`）、`POST /api/chats/:chatId/todo-resolutions`（`requireIdle`・SSE）で `todo_resolution` を書く（どちらも `INDEX_TYPES`）。
- AI のツールは都度対象を引き直す。自分を含む操作は `reserveAtTurnEnd` で終わりに。承認は `create_chat`・`move_workplace` の carry・他プロジェクト書き込み。

## 落とし穴
- `chat_delta` は先に配り（`streaming_text`＋`offset` で重複除去）、失敗は未読の失敗と `error` 記録にする。
- `ChatLive` は詳細と SSE で同形、変更ごとに丸ごと配る（`status` 変更時は `chat` 直後も）。
- 終了時は作業中に `resume_pending` を付け待たずに DB を閉じる。起動時は `endInterruptedTurns` が抜けた `result` を足し、未読失敗か再開確かめ（`recoverInterrupted`）へ回す。
- `active_at` 更新と `failure_handling` 消去は `status` 変更時のみ。ゴミ箱チャットは読み取りから外す（`sessionInUse` は数える）。
- ターンの頭は `result` 直後（`user` で数えない）。消失時は `after_missing`。枠回復は時計で見る。
- MCP 検証失敗は `host.ts` の `onInvalidInput`（`tools/list` 不変）で通知し、`visual.parent` は `tool_result` 時に `setParent` で事後確定する。
