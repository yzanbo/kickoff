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
- 送信待ちと預かりは出す箱 `Outbox` 1 つで、変わるたびに `chat_outbox` に丸ごと書く。起動の確かめ（`gates.restart`）・止まったあと（`gates.recovery`）は送らない（門は保存しない）。
- 信頼の門（`provideTrustGate`・`env.trustHold`）で始めない作業は送信待ちに留め（`gates.trust`）、回答待ちは承認 `trust`。
- 上の機能は `addTurnContributor` で実行に足す（order 順。門・砂場・圧縮前指示は 1 つ）。`afterTurn` は集める前の失敗でも 1 回呼ぶ。`hiddenDirs` の中は読める場所から外す。
- 選択は `resolveChatOptions`。砂場と編集先の制限は作るときにアプリの既定を書く（分岐は元を引き継ぐ）。
- 巻き戻し・分岐・子チャットは写せなければ記録で引き継ぐ（`continuation.ts`・`transcriptHandoff*.ts`。写した元も `conversation_copied` から）。ファイルは控えから戻す（AI・区切りによらない）。
- AI のツールは呼ぶたびに相手・設定・深さを引き直し、先に確かめてから変える。自分を含む操作は `reserveAtTurnEnd` で終わりに。承認を聞くのは `create_chat`・`move_workplace` の carry・ほかのプロジェクトへの書き込み。

## 落とし穴
- `chat_delta` は先に配り（`streaming_text`＋`offset` で重複除去）、失敗は未読の失敗と `error` 記録にする。
- `ChatLive` は詳細と SSE で同形、変更ごとに丸ごと配る（`status` 変更時は `chat` 直後も）。
- 終了時は作業中に `resume_pending` を付け待たずに DB を閉じる。起動時は `endInterruptedTurns` が抜けた `result` を足し、未読失敗か再開確かめ（`recoverInterrupted`）へ回す。
- `active_at` 更新と `failure_handling` 消去は `status` 変更時のみ。ゴミ箱チャットは読み取りから外す（`sessionInUse` は数える）。
- ターンの頭は `result` 直後（`user` で数えない）。消失時は `after_missing`。枠回復は時計で見る。
- MCP 検証失敗は `host.ts` の `onInvalidInput`（`tools/list` 不変）で通知し、`visual.parent` は `tool_result` 時に `setParent` で事後確定する。
