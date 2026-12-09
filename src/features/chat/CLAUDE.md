# チャット（`features/chat`）

会話（`Chat`・表 `chats`）と記録（`ChatEvent`・表 `chat_events`）、1 回の実行（`core/CLAUDE.md`）、画面の店と操作。受け入れ: `docs/features.md` の `CHT-`・`RUN-`。

## 地図
- `@shared/chat/`: 取り決め `contract.ts`・記録 `chatEvent.ts`・状態 `state.ts`・索引 `chatIndex.ts`・出す箱 `outbox.ts`・書きかけ `streamingRules.ts`
- `core/`: 実行 `run/`・ルート `routes/`・家系 `family.ts`・記録の読み方 `chatLogQuery.ts`・巻き戻し `rewind.ts`・AI のツール `tools/`
- `ui/store/`: 店・知っているチャット `knownChats.ts`・回答待ち `approvals.ts`・セレクター `defineChatSelector`
- `ui/chatActions.ts`（アーカイブ・削除・移動）・キーの操作 `chatCommands.ts`・`closeChat.ts`・`places.ts`（右の欄・パネルの住所）

## 決まり
- 記録は `type` の判別共用体。`e.type` で絞り、`data as …` と書かない（`ChatEventOf<T>`・外すのは `DistributiveOmit`）。AI が出す記録は `@shared/ai/turnEvents.ts`、コアが作るのは `chatEvent.ts` に足す。
- 状態は `agentStateOf`・列は `boardColumnOf`。数は `stateCounts`、並びは `STATE_ORDER`、文と色は `stateLooks`。場所ごとに判定・並べない。回答待ちは状態に持たない。
- AI へ送る定型文・子から親への受け渡しの文は `@shared/chat/prompts.ts`・`handoff.ts` に足す（手で組み立てない）。
- `prompt/system.ts` のプロジェクトの節は、共通（`isUserProject` でない）には作業フォルダを、共通のチャット（ノートのを除く）には概要と利用者のプロジェクト名も伝える。共通にはワークツリーのチャットを作らない（`routes/chats.ts` の 409）。
- AI のツールでほかのプロジェクトを指せるのは共通のチャットだけ（`tools/projectScope.ts`。`move_workplace` の行き先は除く）。読むのは聞かず、書く（`create_chat`・`update_chat`・`write_project_note`・`move_note`・自分を移す）のは効く設定 1 つ（`@shared/chat/aiWritePolicy`）で `tools/aiWriteApproval.ts` が聞く。
- 既読は最下部まで見た記録の ID を渡し（`read_timing` が button なら付けない）新しい結果は消さない。手の `setChatRead`（`readToggleOf`。作業中・回答待ちは不可）は失敗も確認したにし、見出しのまとめて既読（`planBulkSeen`）は残す。並び順は変えない。
- アーカイブ・削除は `chatActions.ts` を通し、どこからでも確かめる（通知で代えない。省くのは利用者の設定だけ）。名前は `useChatRename`＋`ChatTitleInput`（上限 `CHAT_TITLE_MAX`・番号は欄の前）。
- `task` は `provideTaskOf` で読むとき決まる。親・ノートを変えたら子孫も知らせ直す。名前の番号・状態は表示だけ（`chatLabel.ts`・`ChatLabel`）。
- ✕ は `closeChatWithChoice`（既定は `chat:close-action`）、Esc・タブの「閉じる」は聞かずに閉じる。

## 落とし穴
- 未読の条件 `isUnreadEvent` はコアの `store.events.latestUnreadId` が SQL で同じものを持つ（変えたら両方）。
- 画面は記録の末尾と索引を読む。記録全体から作る関数には両方を `mergeById` で重ねて渡す。選ぶ規則は `selectIndexIds` 1 か所（コアの `buildIndex` も通す。SQL に書き直さない）。規則の変更・関数の追加では `chatIndex.test.ts` の「どの切れ目でも全件と同じ」（図は `@shared/visuals/aiVisual.test.ts`）を通す。
- 書きかけの足し・消し（`streamingEffectOf`）・送信待ちの止める印（`queueStops.ts`）は、コア・画面・スマホで共通（変えたら 3 つに効く）。
- 削除したチャットの書きかけは composer・conversation が `chat_deleted` で消す。
- テスト: `core/routes.*.test.ts`・`run/machine/*.test.ts`・`run/scenarios.runner.test.ts`・`@shared/chat/*.test.ts`。
