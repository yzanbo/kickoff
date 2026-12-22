// 1 件の画面の片付けの知らせの文と、ボタンを押せるかの決まり。部品は ClosingNotice.tsx、出すか・戻す先・作業中はコアが要約の closing に載せる
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { CLOSING_WAIT_NOTE, type ClosingBody, type ClosingResult } from "@shared/tasks/closing";
import { lockChatLabel, lockMoveNotice } from "@shared/tasks/lock";
import type { TaskSummary } from "@shared/tasks/types";
import { lockChatOpenOf, type LockChatOpen } from "@/features/tasks/ui/taskStateModel";

/** 知らせの見た目 */
export interface ClosingNoticeView {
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
  /** ［〇〇にしない（〇〇に戻す）］（戻す先が分からなければ null）。blocked = 押せない理由・openChat = そのときに横に出す、作業中のチャットを開くボタン */
  undo: { back: TaskState; label: string; blocked: string | null; openChat: LockChatOpen | null } | null;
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
  const { back, back_lock, working } = closing;
  const word = task.state === "cancelled" ? "取消" : "完了";
  return {
    title: `AI が${word}にしました。片付けますか？`,
    to: null,
    submitLabel: "片付ける",
    dismissable: true,
    blocked: working.length === 0 ? null : CLOSING_WAIT_NOTE,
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
          },
    running: closing.running,
    last: closing.last,
  };
}
