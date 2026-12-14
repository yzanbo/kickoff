# 作業場所を移す（`features/workplaceMove`）

チャットの作業場所（本体 / ワークツリー・プロジェクト・作業フォルダ）を変える。受け入れの一覧: `docs/features.md` の `RUN-`。

## 地図
- `core/move.ts`: `moveChatWorkplace`（手順の順は頭のコメント）・`core/routes.ts`・付け替え `afterRepoMove`
- `core/userMove.ts`（利用者が移す）・`core/reserve.ts`（AI が移す予約）・`core/aiWorkplace.ts`（`move_workplace`）・`core/tools.ts`（組と知らせの contributor）・`core/target.ts`（`RunningTerminalsPort`）
- `ui/`: チップ `WorkplaceMoveChip`・予約の行 `WorkplaceMoveRow`・右クリック `WorkplaceMoveItem`・移す `moveChatWorkplace`（移せたかを返す）

## 決まり
- 作業場所が変わる道はすべて `workplaceMove.api.move`（`withIdleChat` → `moveChatWorkplace`）を通す。道を足すときも通す（ほかのプロジェクトへ: 右クリックの「プロジェクトを移動」・ノートを欄の間で動かす notes の `noteTransfer.ts`）。
- ファイルは区切りより前へも戻せる（chat の控えは作業場所ごとで、移す前の作業場所のファイルを戻す）。起点は区切りで止まり、区切りより前の時点への巻き戻し・分岐は chat が記録で引き継ぐ（区切りは写しを置き直す）。画像はそのときの作業場所から解く。
- 移したあと最初の実行にだけ知らせを添える（知らせたかは保存せず `store.events.pendingWorkplaceMove` で決める）。
- 移しても会話を続けられない AI（表の `workplace_resume` がない。Gemini の続きは元の作業フォルダのまま動く）は、写さずに新しい会話にし、会話の記録（chat の `prepareTranscriptHandoff`。写して始めたチャットは写した元の記録も）を区切りの `handoff_context` に置く。新しい会話で作業が最後まで終わるまで chat が添える（`store.events.pendingTranscriptHandoff`）。
- AI の移動は予約（`reserveAtTurnEnd`）だけで、作業が最後まで終わってから移す（続きは `placeContinuation`）。取り消しは AI にも伝える。
- AI の `move_workplace` の `project` はほかのプロジェクト・共通へ移す予約（`/move` と同じく子チャットごと・`to: main` だけ・いちばん上の親チャットだけ。子チャットは断る文 `CHILD_PROJECT_MOVE_REFUSAL` も同じ）。共通のチャットから利用者のプロジェクトへは設定「共通のチャットがほかのプロジェクトに書くとき」に従って聞き、プロジェクトのチャットからは聞かない。
- 共通のチャットは作業場所を移せない（`workplaceMoveBlocked`。利用者が移すのは 409。作業フォルダが Git の中でも）。Git の作業場所を持つかはワークツリーの一覧と同じ `hasGitWorkplace`（projects）。画面の移す先は一覧が空なら出ない。プロジェクトと共通の間は `/move` で、ワークツリー・グループは外れる（ワークツリーは残す）。
- ほかのプロジェクトへ移したら `onProjectMoved` に登録した関数を呼ぶ（子チャットもそれぞれ。`by` は移したのが人か AI の予約か）。元のプロジェクトのもの（tasks のタスクとのつながり）は、それを持つ機能が外す。
- 利用者が移すときは子チャットを移さない。持っていく変更は `@/foundation/core/workplace/carry.ts`、移せなければ `undo` で戻す。

## 落とし穴
- 写せないとき、利用者・AI なら移さずに 400、自動の道・写す関数がない・会話がないなら写さずに移す。
- チップの印と説明は作業場所の飾り `workplaceDecor`（PR・実行環境の機能を読まない）。
- テスト: `core/routes.test.ts`・`core/prompts.snapshot.test.ts`・`src/app/core/scenarios/workplaceReservation.test.ts`。
