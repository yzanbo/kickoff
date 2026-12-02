# 子チャット（`features/childChats`）

親のチャットの下に作るチャット。

## 地図

- `core/`: ルート `routes.ts`・作る `children.ts`（`startChildChat`）・分岐 `fork.ts`・親から外す `detach.ts`（AI の update_chat は chat の `ChatDetachPort`）・サブエージェントについて聞く `subagentChild.ts`・親に渡す `handBack.ts`・親子の文脈 `context.ts`（`chatContextNote`）・AI の `create_chat` は `aiCreateChat.ts`（組と家系の文脈は `tools.ts`。共通からは `project` でほかへ root。決まりは chat の `CLAUDE.md`）。
- `ui/`: 上の帯は `ChildBarFrame`（系譜は chat の `LineageTrail`）・タブの印 `ChildActivityMark`・親から外す `detachChild.ts`・親に渡す `handBack.ts`。入力欄の上のピルは `AgentListChip`、右の欄の子チャット `SideChildChat` は `@/features/conversation/ui/screens/`。

## 決まり

- 子チャットは `parent_chat_id`・`parent_event_id` を持つふつうのチャット。親が作業中でも作れる。選択は親から引き継がず設定どおり（`resolveChatOptions`）。
- 聞いた記録（`parent_event_id`）は必ず入れる: 指さなければ親のいちばん新しい記録（`anchorEventId`）、AI はその呼び出し（`ownCallEventId`）。親を巻き戻したらお知らせへ付け替える（`reanchorChildren`）。
- 引き継ぐときは、親の最後まで終わった作業から `fork` で写す。写すのは作ってから（`inheritThenExecute`）で、その間は準備（`preparing_for: inherit`）で作業中に数え「いま」は預かる。
- 写せない・親と違う AI なら、お知らせを残して引き継がない。写すのは直近の区切りだけ（`CHILD_FORK_KEEP`）。
- 親子の文脈は送るたびに指示に添える（理由は JSDoc）。
- 移動・削除・アーカイブは子孫ごと（どれかが作業中なら 409）。アーカイブは `store.chats.archive` だけで変え、戻すのは `archived_with_parent` の印のあるものだけ。確かめの文は `chatActions.ts` の `childNote`。
- 分岐は最後まで終わった作業からだけで、ファイルは戻さない。親から外すは親なしか先祖の子にだけ上げる（画面は確かめてから `childChatsApi`。作業中は外さない）。元の親に `child_moved` を残す。外したら右の欄のタブを閉じる（panel の `closeTabsWhere`）。
- サブエージェントについて聞くは記録を添付にし、会話は引き継がない。
- 親に渡すのはその作業の最後の返答（`lastReplyOfTurn`）だけ。親の発言に `handoff_from`、子に `handoff` を残す。渡したあとの削除は、今すぐ送った・送信待ちに入れたときだけ（`handoffAfterFor`。入力欄に入れたときはアーカイブ）。
- 一覧（`selectChats`）に出さず、親の中だけに置く（chat の `useChildChats`）。子孫の数え方は `descendantStates`（ピルは直接の子だけ）。引用は入力欄の文に入れて送る。

## 落とし穴

- 作った子チャットは、知らせを待たずに `addChat` で一覧に入れてから開く（入っていないと、ふつうのタブで開く）。開き方は `openCreatedChild`・`openChat`・`openAskChild`。別ウィンドウからはメインのウィンドウに頼む。
- 右の欄の子チャットには右の欄を重ねない（`ChatHost.side` を null）。親の画面が見えていなければ先に開く（`openInRootSide`）。
- 親の札の 1 回押しは待つ（`useClickOrDouble`）。新しい子の明滅（`freshChildren`）は、会話の欄を隠している間は出さない。
- 親への依頼文の頼み方は `@shared/chat/handoff` と `core/context.ts` の 1 行（変えたら両方）。
- タブの印は `role="button"` の span、一覧は body に出す（中のクリック・キーをタブに届かせない。Esc は止めない）。
- テスト: `core/routes.*.test.ts`・`ui/*.test.ts`。
