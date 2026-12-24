# 作業場所を移す（`features/workplaceMove`）

チャットの作業場所（本体 / ワークツリー・プロジェクト・作業フォルダ）を変える。受け入れ: `docs/features/run.md`。

## 地図
- `core/move.ts`: `moveChatWorkplace`（手順の順は頭のコメント）・`core/routes.ts`・付け替え `afterRepoMove`
- `core/userMove.ts`（利用者が移す）・`core/reserve.ts`（AI が移す予約）・`core/aiWorkplace.ts`（`move_workplace`）・`core/tools.ts`（組と知らせの contributor）・`core/target.ts`（`RunningTerminalsPort`）
- `ui/`: チップ `WorkplaceMoveChip`・予約行 `WorkplaceMoveRow`・右クリック `WorkplaceMoveItem`・移動 `moveChatWorkplace`・設定 `ui/{storage,contributes,settings/}`

## 決まり
- 作業場所が変わる道はすべて `workplaceMove.api.move`（`withIdleChat` → `moveChatWorkplace`）を通す（別プロジェクトへ: `/move`・`noteTransfer.ts`。子孫ごとは `withIdleChats`）。移せない先（`isMoveTargetProject`）は `move` が断る（戻す `returning`）。
- ファイルは区切り前へも戻せる（控えは作業場所ごと）。起点は区切りで止まり、区切り前への巻き戻し・分岐は chat が記録で引き継ぐ（区切りは写しを置き直す）。画像はそのときの作業場所から解く。
- 移したあと最初の実行にだけ知らせを添える（`store.events.pendingWorkplaceMove` で決める）。ぶつかりは直すまで。
- 続けられない AI（`workplace_resume` なし。Gemini の続きは元フォルダのまま動く）は写さず新しい会話にし（`NO_CONTEXT_LIMITS`）、会話記録（`prepareTranscriptHandoff`。写して始めたチャットは元の記録も）を区切りの `handoff_context` に置く。新会話で作業が最後まで終わるまで chat が添える（`store.events.pendingHandoff`）。
- AI の移動は予約（`reserveAtTurnEnd`）だけで、作業が最後まで終わってから移す（続きは `placeContinuation`）。取り消しは AI にも伝える。
- AI の `move_workplace` の `project` はほかのプロジェクト・共通へ移す予約（`/move` と同じく子チャットごと・`to: main` だけ・親のないチャットだけ）。共通のチャットから利用者のプロジェクトへは設定「共通のチャットがほかのプロジェクトに書くとき」に従って聞き、プロジェクトのチャットからは聞かない。
- 共通のチャットは作業場所を移せない（`workplaceMoveBlocked`。利用者が移すのは 409。作業フォルダが Git の中でも）。Git の作業場所を持つかはワークツリーの一覧と同じ `hasGitWorkplace`（projects）。画面の移す先は一覧が空なら出ない。プロジェクトと共通の間は `/move` で、ワークツリー・グループ・手動の並びは外れる（ワークツリーは残す）。`group_id`・`archived: false` も 1 回で。
- ほかのプロジェクトへ移したら `onProjectMoved` に登録した関数を呼ぶ（子チャットもそれぞれ。`by` は移したのが人か AI の予約か）。元のプロジェクトのものは、それを持つ機能が外す。移すたびに `onMoved` も呼ぶ。
- 人が移すときは子チャットを移さない。確認は「次回以降表示しない」で省け設定「チャット」で戻せる（新ワークツリーへ未コミット変更があると省かない）。変更持出（`core/carry.ts`。ぶつかっても移す）は `docs/worktree-carry.md`、失敗は `undo` で戻す。

## 落とし穴
- 写せないとき、利用者・AI は 400（会話がもうなければ記録で引き継ぐ）、ほかは写さず移す。
- チップの印と説明は作業場所の飾り `workplaceDecor`（PR・実行環境の機能を読まない）。
- テスト: `ui/moveWorkplace.test.ts`・`core/routes.*.test.ts`・`core/prompts.snapshot.test.ts`・`src/app/core/scenarios/workplaceReservation.test.ts`。
