# 子チャット（`features/childChats`）

親のチャットの下に作るチャット。

## 地図
- `core/`: ルート `routes.ts`・作る `children.ts`・分岐 `fork.ts`・親から外す `detach.ts`・サブエージェントについて聞く `subagentChild.ts`・親に渡す `handBack.ts`・カード用の要約 `cards.ts`（変われば SSE `child_card`）・親子の文脈 `context.ts`・AI の `create_chat` は `aiCreateChat.ts`（決まりは chat）。
- `ui/`: 親の流れのカード `cards/`（置き場 `childCardHostsOf`・出し方 `@shared/childChats/cardModel`）・入力欄の上の知らせ `ChildCallNotice`・`ChildCreatedNotice`・親に渡す `HandBackButton`・系譜の行 `LineageRow`・タブの印 `ChildActivityMark`・親から外す `detachChild.ts`。

## 決まり
- 子チャットは `parent_chat_id`・`parent_event_id` を持つふつうのチャット。親が作業中でも作れる。選択は親から引き継がず設定どおり（`resolveChatOptions`）。
- 聞いた記録（`parent_event_id`）は必ず入れる: 指さなければ親のいちばん新しい記録（`anchorEventId`）、AI はその呼び出し（`ownCallEventId`）。親を巻き戻したらお知らせへ付け替える（`reanchorChildren`）。
- カードは聞いた記録の区切りの下に出し、親は子の記録を読まない（`useChildCard`）。モデルと深さは作業ごとの実行値（`latestTurnRuntime`・`childCardRunSpec`）を出し、次の実行値まで前回値を保つ（未取得は補わず、親比較は `parentRunSpec`）。答える・送るのは子の中。回答待ちは入力欄の上で知らせ、右の欄・別ウィンドウで表示中の子は重ねない。
- 引き継ぐのは親のいまの作業より前に終わったところまで（写せない時点・失敗も記録で。`continuationAt`）。写すのは作ってから（`inheritThenExecute`）で、その間は作業中（`preparing_for: inherit`）で「いま」は預かる。
- 親と違う AI ならお知らせを残して引き継がない。写すのは直近の区切りだけ（`CHILD_FORK_KEEP`）。親子の文脈は変わったときだけ添える。
- 移動・削除・アーカイブは子孫ごと。アーカイブは `store.chats.archive` だけで変え、戻すのは `archived_with_parent` の印のあるものだけ。
- 分岐は最後まで終わった作業からだけで、ファイルは戻さない。親から外すは親なしか先祖の子にだけ上げる（作業中は外さない）。元の親に `child_moved` を残し、右の欄のタブを閉じる。
- サブエージェントについて聞くは記録を添付にし、会話は引き継がない。
- 親に渡すのはその作業の最後の返答（`lastReplyOfTurn`）だけ。操作は `HandBackButton` 1 つ。親の発言に `handoff_from`、子に `handoff` を残し既読にする。まとめは自動渡し（`autoHandoffVia`）、渡したあとの削除は `handoffAfterFor`。
- 一覧（`selectChats`）に出さず親の中だけに置く（`useChildChats`）。子孫の数え方は `descendantStates`。引用は入力欄に入れて送る。
- テスト: `core/`・`ui/`・`@shared/childChats/` の `*.test.ts`。

## 落とし穴
- 作った子は知らせを待たず `addChat` して開く。別ウィンドウからはメインへ頼む。カードへ移るのは `revealChildCard`。
- 右の欄の子チャットには右の欄を重ねない（`ChatHost.side` を null）。親の画面が見えていなければ先に開く（`openInRootSide`）。
- 親のチップの 1 回押しは待つ（`useClickOrDouble`）。新しい子の明滅（`freshChildren`）は、会話の欄を隠している間は出さない。
- 親への依頼文は `@shared/chat/handoff` と `core/context.ts` の 1 行（変えたら両方）。
- タブの印は `role="button"` の span、一覧は body に出す（中のクリック・キーをタブに届かせない。Esc は止めない）。
