// 1 件の画面の片付けの知らせの文と、ボタンを押せるかの決まり。部品は ClosingNotice.tsx、出すか・戻す先・作業中はコアが要約の closing に載せる
import { isAiTurnState, TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { closingWaitNote, type ClosingBody, type ClosingResult } from "@shared/tasks/closing";
import { lockChatLabel, lockMoveNotice } from "@shared/tasks/lock";
import type { TaskSummary } from "@shared/tasks/types";
import { lockChatOpenOf, type LockChatOpen } from "@/features/tasks/ui/taskStateModel";

/** 知らせの見た目 */
export interface ClosingNoticeView {
  /** 地の色（review = 人の番と同じ黄・done = 完了の緑） */
  tone: "review" | "done";
  title: string;
  /** 片付けたあとの状態（null = いまのまま） */
  to: ClosingBody["to"];
  submitLabel: string;
  /** × を出すか */
  dismissable: boolean;
  /** 選びにかかわらず片付けられない理由（片付けられれば null） */
  blocked: string | null;
  /** 作業中のチャットを開くボタン */
  workingChats: LockChatOpen[];
  /** ［〇〇にしない（〇〇に戻す）］（戻す先が分からなければ null）。blocked = 押せない理由・openChat = そのときに横に出す、作業中のチャットを開くボタン・notes = 戻しても元どおりにならないこと */
  undo: { back: TaskState; label: string; blocked: string | null; openChat: LockChatOpen | null; notes: string[] } | null;
  /** 片付けている途中か（どのボタンも押せない） */
  running: boolean;
  last: ClosingResult | null;
}

/** 開くボタンを並べる数（多ければ、いちばん上から。ほかはチャットの欄で開ける） */
const WORKING_CHATS_MAX = 3;

/** 知らせの見た目（出ていなければ null） */
export function closingNoticeViewOf(task: Pick<TaskSummary, "state" | "closing">): ClosingNoticeView | null {
  const { closing } = task;
  if (closing === null) return null;
  const { back, back_lock, working, last } = closing;
  const checking = task.state === "done_checking";
  const to = checking ? "done" : null;
  const word = task.state === "cancelled" ? "取消" : "完了";
  return {
    tone: checking ? "review" : "done",
    title: checking ? "結果を確かめて、完了にしますか？" : `AI が${word}にしました。片付けますか？`,
    to,
    submitLabel: checking ? "完了にする" : "片付ける",
    // 完了確認で閉じると、次に何をすればよいか分からなくなる
    dismissable: !checking,
    blocked: working.length === 0 ? null : closingWaitNote(to),
    workingChats: working.slice(0, WORKING_CHATS_MAX).map((c) => ({ chatId: c.id, label: `${lockChatLabel({ chat_name: c.name })}を開く` })),
    undo:
      back === null
        ? null
        : {
            back,
            label: `${word}にしない（${TASK_STATE_LABELS[back]}に戻す）`,
            blocked: back_lock === null ? null : lockMoveNotice(back_lock),
            // 作業中のチャットとして並べてあれば、同じボタンを 2 つ出さない
            openChat: back_lock === null || working.slice(0, WORKING_CHATS_MAX).some((c) => c.id === back_lock.chat_id) ? null : lockChatOpenOf(back_lock),
            notes: [
              ...(isAiTurnState(back) ? ["戻しても、AI の作業は自動では再開しません"] : []),
              ...(last !== null && last.removed.some((r) => r.kind === "worktree") ? ["ワークツリーは片付け済みです"] : []),
            ],
          },
    running: closing.running,
    last,
  };
}
