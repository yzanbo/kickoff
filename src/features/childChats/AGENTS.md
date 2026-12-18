# 子チャット（`features/childChats`）

親のチャットの下に作るチャット。

## 地図
- `core/`: `routes.ts`・`children.ts`・`fork.ts`・`detach.ts`・`subagentChild.ts`・`handBack.ts`・`cards.ts`（SSE `child_card`）・`context.ts`・`aiCreateChat.ts`（AI の `create_chat`）。
- `ui/`: `cards/`（`childCardHostsOf`・`@shared/childChats/cardModel`）・`ChildCallNotice`・`ChildCreatedNotice`・`HandBackButton`・`LineageRow`・`ChildActivityMark`・`detachChild.ts`。

## 決まり
- 子チャットは `parent_chat_id`・`parent_event_id` を持つふつうのチャット（親の作業中でも作成可。`create_chat` は作った一続きの作業 `creator_chain_*` も）。選択は設定どおり（`resolveChatOptions`）、制限指定はローカル専用（`assertCreateRestrictions`）、引き継ぎ時の差分は `restrictions_changed` に残す。
- 聞いた記録（`parent_event_id`）は必ず入れる: 指さなければ親のいちばん新しい記録（`anchorEventId`）、AI はその呼び出し（`ownCallEventId`）。親を巻き戻したらお知らせへ付け替える（`reanchorChildren`）。
- カードは聞いた記録の区切りの下に出し、親は子の記録を読まない（`useChildCard`）。モデルと深さは作業ごとの実行値（`latestTurnRuntime`・`childCardRunSpec`）を出し、次の実行値まで前回値を保つ（未取得は補わず、親比較は `parentRunSpec`）。答える・送るのは子の中。回答待ちは入力欄の上で知らせ、右の欄・別ウィンドウで表示中の子は重ねない。
- 引き継ぐのは親のいまの作業より前に終わったところまで（写せない時点・失敗も記録で。`continuationAt`）。写すのは作ってから（`inheritThenExecute`）で、その間は作業中（`preparing_for: inherit`）で「いま」は預かる。
- 親と違う AI ならお知らせを残して引き継がない。写すのは直近の区切りだけ（`CHILD_FORK_KEEP`）。親子の文脈は変わったときだけ添える。
- 移動・削除・アーカイブは子孫ごと。アーカイブは `store.chats.archive` だけで変え、戻すのは `archived_with_parent` の印のあるものだけ。
- 分岐は完了作業からだけでファイルは戻さない（分岐点後の `restrictions_changed` は引き継ぐ）。外すは親なしか先祖の子だけ（作業中不可）で `child_moved` を残し右の欄タブを閉じる。
- サブエージェントについて聞くは記録を添付にし、会話は引き継がない。
- 親に渡すのは最後の返答（`lastReplyOfTurn`）だけ（`HandBackButton`）。親に `handoff_from`、子に `handoff`、子を既読。自動渡しは `autoHandoffVia`、あと削除は今すぐ・送信待ち時だけ（`handoffAfterFor`）。
- 一覧（`selectChats`）に出さず、親の中だけに置く（`useChildChats`）。子孫の数え方は `descendantStates`。引用は入力欄の文に入れて送る。

## 落とし穴
- 作った子は知らせを待たず `addChat` して開く。別ウィンドウからはメインへ頼む。カードへ移るのは `revealChildCard`。
- 右の欄の子チャットには右の欄を重ねない（`ChatHost.side` を null）。親の画面が見えていなければ先に開く（`openInRootSide`）。
- ツールパネルの「AI に渡す」の「新しい子チャットで聞く」（`childChatHandOff`）はいちばん上の親のみ出す（子チャットだと親へ画面が移るため）。
- 親のチップ 1 回押しは待つ（`useClickOrDouble`）。新しい子の明滅（`freshChildren`）は会話欄を隠す間出さない。
- 親への依頼文は `@shared/chat/handoff` と `core/context.ts` の 1 行（変えたら両方）。
- タブの印は `role="button"` の span、一覧は body に出す（中のクリック・キーをタブに届かせない。Esc は止めない）。
- テスト: `core/`・`ui/`・`@shared/childChats/` の `*.test.ts`。
