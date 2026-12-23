// 作業の始めと終わりにブランチを記録する contributor（指示には何も足さない）。作業の途中で切り替えると、始めと終わりの両方が残る
import type { TurnContributor } from "@/features/chat/core/index";
import type { BranchRecorder } from "./recorder";

/** 始めの記録（終わりの記録と前後しないように、終わりで待つ） */
const STARTED_KEY = "taskBranches.started";

export const branchTurnPart = (recorder: Pick<BranchRecorder, "recordChat">): TurnContributor => ({
  name: "taskBranches",
  // 終わりの処理は order の大きいものから呼ばれ、どれかが投げると残りは呼ばれないので、どの機能よりも先に記録する
  order: 1000,
  contribute({ chat, cwd, perTurn }) {
    // 送るのを待たせない（AI がブランチを切り替えるより先に読み終える）
    perTurn(STARTED_KEY, () => recorder.recordChat(chat.id, cwd));
    return null;
  },
  async afterTurn({ chatId, cwd, perTurn }) {
    await perTurn<Promise<void> | null>(STARTED_KEY, () => null);
    // つながりは、いまのものを見る（作業中につなぎ替えたら、終わりのブランチは新しいタスクにだけ残す）
    if (cwd !== null) await recorder.recordChat(chatId, cwd);
  },
});
