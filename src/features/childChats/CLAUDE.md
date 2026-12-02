# 子チャット（`features/childChats`）

親のチャットの下に作るチャット。

## 地図
- `core/`: ルート `routes.ts`・作る `children.ts`・分岐 `fork.ts`・親から外す `detach.ts`・サブエージェントについて聞く `subagentChild.ts`・親に渡す `handBack.ts`・カード用の要約 `cards.ts`（変われば SSE `child_card`）・親子の文脈 `context.ts`・AI の `create_chat` は `aiCreateChat.ts`（決まりは chat の `CLAUDE.md`）。
- `ui/`: 親の流れのカード `cards/`（置き場 `childCardHostsOf`・出し方 `@shared/childChats/cardModel`）・入力欄の上の知らせ `ChildCallNotice`・`ChildCreatedNotice`・親に渡す `HandBackButton`・上の帯 `ChildBarFrame`・タブの印 `ChildActivityMark`・親から外す `detachChild.ts`。

## 決まり
- 子チャットは `parent_chat_id`・`parent_event_id` を持つふつうのチャット。親が作業中でも作れる。選択は親から引き継がず設定どおり（`resolveChatOptions`）。
- 聞いた記録（`parent_event_id`）は必ず入れる: 指さなければ親のいちばん新しい記録（`anchorEventId`）、AI はその呼び出し（`ownCallEventId`）。親を巻き戻したらお知らせへ付け替える（`reanchorChildren`）。
- カードは聞いた記録の区切りの下に出し、親は子の記録を読まない（コアの要約 `useChildCard`）。答える・送るのは子チャットの中。回答待ちは自動で開かず入力欄の上で知らせる。
- 引き継ぐときは、親の最後まで終わった作業から `fork` で写す。写すのは作ってから（`inheritThenExecute`）で、その間は準備（`preparing_for: inherit`）で作業中に数え「いま」は預かる。
- 写せない・親と違う AI なら、お知らせを残して引き継がない。写すのは直近の区切りだけ（`CHILD_FORK_KEEP`）。親子の文脈は送るたびに指示に添える。
- 移動・削除・アーカイブは子孫ごと（どれかが作業中なら 409）。アーカイブは `store.chats.archive` だけで変え、戻すのは `archived_with_parent` の印のあるものだけ。
- 分岐は最後まで終わった作業からだけで、ファイルは戻さない。親から外すは親なしか先祖の子にだけ上げる（作業中は外さない）。元の親に `child_moved` を残し、右の欄のタブを閉じる。
- サブエージェントについて聞くは記録を添付にし、会話は引き継がない。
- 親に渡すのはその作業の最後の返答（`lastReplyOfTurn`）だけ。操作は `HandBackButton` 1 つ。親の発言に `handoff_from`、子に `handoff` を残し、子を既読にする。渡したあとの削除は、今すぐ送った・送信待ちに入れたときだけ（`handoffAfterFor`）。
- 一覧（`selectChats`）に出さず、親の中だけに置く（chat の `useChildChats`）。子孫の数え方は `descendantStates`。引用は入力欄の文に入れて送る。

## 落とし穴
- 作った子チャットは、知らせを待たずに `addChat` で一覧に入れてから開く（入っていないと、ふつうのタブで開く）。別ウィンドウからはメインのウィンドウに頼む。
- カードへ移るのは `revealChildCard`（畳んだ札は広げる）。
- 右の欄の子チャットには右の欄を重ねない（`ChatHost.side` を null）。親の画面が見えていなければ先に開く（`openInRootSide`）。
- 親の札の 1 回押しは待つ（`useClickOrDouble`）。新しい子の明滅（`freshChildren`）は、会話の欄を隠している間は出さない。
- 親への依頼文の頼み方は `@shared/chat/handoff` と `core/context.ts` の 1 行（変えたら両方）。
- タブの印は `role="button"` の span、一覧は body に出す（中のクリック・キーをタブに届かせない。Esc は止めない）。
- テスト: `core/routes.*.test.ts`・`ui/**/*.test.ts`・`@shared/childChats/*.test.ts`。
