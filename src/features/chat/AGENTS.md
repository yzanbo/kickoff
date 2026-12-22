# チャット（`features/chat`）

会話（`Chat`・表 `chats`）と記録（`ChatEvent`・表 `chat_events`）、実行（`core/AGENTS.md`）、画面（`ui/AGENTS.md`）。受け入れ: `docs/features/`の`cht.md`・`run.md`。

## 地図
- `@shared/chat/`: `contract.ts`・`chatEvent.ts`（`visualEvent.ts`）・`state.ts`・`chatIndex.ts`・`visualReplies.ts`・`outbox.ts`・`streamingRules.ts`・`openView.ts`（`WORK_OPEN_PLACES`: `tool_panel`/`window`）
- `core/`: `run/`・`routes/`・`family.ts`・`chatLogQuery.ts`・`rewind.ts`・`tools/`

## 決まり
- 記録は `type` の判別共用体。`e.type` で絞り、`data as …` と書かない（`ChatEventOf<T>`・外すのは `DistributiveOmit`）。AI が出す記録は `@shared/ai/turnEvents.ts`、コアが作るのは `chatEvent.ts` に足す。
- 状態は `agentStateOf`・列は `boardColumnOf`。数は `stateCounts`、並びは `STATE_ORDER`、文と色は `stateLooks`。場所ごとに判定・並べない。回答待ちは状態に持たない（ターンの中の回答待ちは `asksInTurn`）。
- AI へ送る定型文・子から親への受け渡しの文は `@shared/chat/prompts.ts`・`handoff.ts` に足す。
- 指示に添える文脈は、いまの様子（`standingContext`。前に届けた文と同じ・手での圧縮なら添えない: `run/turn/standing.ts`。覚えは `ChatRun.standing`）と一度だけの知らせ（`turnContext`）に分ける。
- 一続きの作業 `WorkChain`: `turn_started` で作り、続き（再開・起動時の確かめ・圧縮後・移動後）は引き継ぎ `work_chain_*` に残す。止まった作業は `stoppedWork`・`forgetStoppedWork` で読み・消す。
- モデルを呼ばない CLI のコマンド（プロバイダーの `isLocalCommand`）は単独で送る。作業中は次の実行に預け、文脈は次の通常の指示に残す（`result.local_command` は作業場所の移動・会話の引き継ぎを届けた印にしない）。
- `prompt/system.ts` は、共通（`!isUserProject`）に作業フォルダを、共通チャット（ノート除く）に利用者プロジェクト名を伝える。共通にはワークツリーを作らない（`startNewChat` 409）。
- 他プロジェクトを指せる AI ツールは共通チャットのみ（`tools/projectScope.ts`。`move_workplace` 先除く）。読むのは無承認、書く（`create_chat`・`update_chat`・`write_project_note`・`move_note`・自己移動）のは設定（`@shared/chat/aiWritePolicy`）で `aiWriteApproval.ts` が聞く。
- 既読は最下部記録 ID を渡し（`button` なら付けない）新結果は残す。`setChatRead`（`readToggleOf`）は失敗も確認済みにし、まとめて既読（`planBulkSeen`）は残す。並びは変えない。
- アーカイブ・削除は `chatActions.ts` で確認（設定時のみ省く）。名前は `useChatRename`＋`ChatTitleInput`（上限 `CHAT_TITLE_MAX`）。
- `task` は `provideTaskOf` が決め（失敗は `null`。見分けは `requireTaskOf`）、親・ノート変更時は子孫も再通知。作成時の `task_number` は `provideTaskLinker` が初回実行前につなぐ。表示だけ `ChatLabel`。
- ✕ は `closeChatWithChoice`、Esc・タブ閉じるは無確認。

## 落とし穴
- `isUnreadEvent` はコア `store.events.latestUnreadId` の SQL と一致させる。
- 画面は末尾と索引を `mergeById` で重ねる。規則は `selectIndexIds` だけ（SQL にしない）。変更時は `chatIndex.test.ts`（図は `aiVisual.test.ts`）を通す。
- `visual` は `setParent`（索引破棄・`reduceChatDetail`・FTS5 更新）・二重索引抑制（`chatIndex`）・v20 検索/`mainTexts`/`visualReplies` で図の前の文と題名も扱う（`visuals/AGENTS.md`）。
- `streamingEffectOf`・`queueStops.ts` はコア・画面・スマホ共通。削除チャットの書きかけは `chat_deleted` で消す。
- テスト: `core/routes.*.test.ts`・`run/machine/*.test.ts`・`run/scenarios.runner.test.ts`・`@shared/chat/*.test.ts`。
