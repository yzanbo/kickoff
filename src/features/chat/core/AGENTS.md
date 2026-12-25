# チャットの実行（`features/chat/core`）

## 地図
- `run/machine/`: 純粋な `step`・`types.ts`・預かり理由 `state.ts`（`holdOf`）・終了 `turnEnd.ts`・再開 `recovery.ts`（やめる `run/waitingWork.ts`）
- `run/chatRun.ts`: チャットごとの `ChatRun`（`step` の答えだけで変わる）
- `run/turn/`: 実行（`execute`・`params`・`standing`・`providerEvents`・`result`）。`run/recovery/`: 見張り・カード
- `input.ts`（`beforeRun`）・`tools/`（`kickoff_chat`・`lateTools.ts`）・`transcript.ts`・`snapshots/`

| 種類 | 中身 |
|---|---|
| 状態 `Phase` | `idle` → `preparing` → `turn`（`tell`・`compaction`）→ `settling` → `idle` |
| 出来事 `RunEvent` | 利用者（`send`・`queue*`・`editing`・`cancel`・`compact`・`clear`）・実行・再開・門 |
| 命令 `Effect` | `start_turn`・`tell`・`abort_turn`・`record`・`reply`/`reject`・`watch`・`ask_*`・`run_turn_end_tasks` |

## 決まり
- 作業中（`isBusy`）= `phase !== "idle"`。断るのは `requireIdle`・`occupiedBy`（しまう・消すは `requireNoWork`）、準備確定は `withIdleChat`・`withIdleChats`。
- 作業場所を移してから送る予約（`run/reservations.ts`）: `docs/move-reservation.md`。
- 送る関数は `message`・`queue`・`queueSend`。`now` は預かりに置き、`tell_ready` で頭から足す。印は `marksOf`。
- 送信待ちと預かりは `Outbox` 1 つ（`chat_outbox`。送る途中の `sending` も記録まで残す）。`gates.restart`・`gates.recovery` は送らない。
- 留める門: 信頼（`gates.trust`。回答待ちは承認 `trust`）・片付け中（`run/workplaceHolds.ts`）・ノートの準備（`gates.note`。`provideNoteGate`・`recheckNote`。待つのは `fromUser` と送信待ち）。フォルダを使う入口は `enterWorkplace` で包む。
- 送る直前の照合 `ChatQueueGate`（`registerQueueGate`・`QueuedMessage.gate`）: `startTurn` が組み立て前に `check` し、合わない行は外して `notice` を残し次を送る（新しい指示 `fresh` は 409）。人が消した印の行は `queue_removed` で `onRemoved` へ。作業中［すぐ送る］は `tell` せず先頭予約、結合（`merge`/`all`）は除外、`providerSwitch` は gate 保持で `resetOptions`。
- 上の機能は `addTurnContributor`（`afterTurn` は失敗でも）。
- 選択は `resolveChatOptions`。制限は作成時（端末 403）か `PUT /api/chats/:chatId/restrictions` で `notice` と 1 取引保存＋SSE 同期（分岐引継）。自動圧縮の上限は `setAutoCompactTokens` だけ。
- 巻き戻し・分岐・子は記録で引き継ぐ（`continuation.ts`。AI の会話は `sessions/AGENTS.md`）。
- ToDo: `ProviderCallbacks.todos` を重ね（空除外・`TODO_CONTENT_MAX` まで、`provider_switched`/`stale` 後は再記録）変化時のみ `todo_snapshot`（`todoSnapshot.ts`）、`POST /api/chats/:chatId/todo-resolutions`（`requireIdle`・SSE）で `todo_resolution`（両方 `INDEX_TYPES`）。
- AI ツールは都度対象を引き直す。自分を含む操作は `reserveAtTurnEnd` で終わりに。承認は `create_chat`・`move_workplace` carry・他プロジェクト書き込み。

## 落とし穴
- `chat_delta` 先配布（`streaming_text`＋`offset` で重複除去）、失敗は未読＋`error` 記録。
- `ChatLive` は詳細・SSE 同形（`status` 変更時は `chat` 直後も）。
- 終了時は `stopsMidWork` なら `resume_pending` を付け即閉じ。起動時 `endInterruptedTurns` が `result` を補い未読失敗か `recoverInterrupted`へ。
- `active_at` 更新と `failure_handling` 消去は `status` 変更時。ゴミ箱は読み取り外（`sessionUse` は数える）。
- ターン頭は `result` 直後（`user` 不可）。消失時は `after_missing`。枠回復は時計で見る。
- MCP 検証失敗は `onInvalidInput` で通知し、`visual.parent` は `tool_result` 時に `setParent` で確定する。
- `db/eventReferences.ts` の種類は部分索引と同じ並び順。
