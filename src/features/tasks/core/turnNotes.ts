// AI が 1 回の作業の中でタスクを人の番（実装後レビュー待ち・実装後レビュー確認・実装後レビュー修正済み）へ移したことを覚え、その作業が終わった通知に添える行にする
// （notifications の addTurnNote に登録する。Dock・メニューバーの数には足さない）
import { formatTaskNumber, TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";

/** 通知に添える状態（人の番になったもの） */
const NOTE_STATES: ReadonlySet<TaskState> = new Set(["impl_review_waiting", "impl_review_checking", "impl_review_fixed"]);

interface Moved {
  projectId: number;
  number: number;
  to: TaskState;
}

/** stateOf = いまの状態（消したタスクは null。作業の終わりまでに人が動かしていたら添えない） */
export function createTurnNotes(stateOf: (projectId: number, number: number) => TaskState | null) {
  // チャットの ID → そのチャットの今回の作業で移したタスク（プロジェクトと番号ごとに最後の移し先）
  const byChat = new Map<number, Map<string, Moved>>();
  return {
    /** AI がタスクを移した（edit_task の state。人の番でない状態へ移したら、前に覚えた分を消す） */
    moved(chatId: number, projectId: number, number: number, to: TaskState): void {
      const key = `${projectId}:${number}`;
      const moves = byChat.get(chatId) ?? new Map<string, Moved>();
      if (NOTE_STATES.has(to)) moves.set(key, { projectId, number, to });
      else moves.delete(key);
      if (moves.size > 0) byChat.set(chatId, moves);
      else byChat.delete(chatId);
    },
    /** 作業が終わった: 添える行（「タスク 0095 は実装後レビュー待ちです」。複数なら改行で。なければ null）。読んだら忘れる */
    noteOf(chatId: number): string | null {
      const moves = byChat.get(chatId);
      byChat.delete(chatId);
      if (!moves) return null;
      const lines = [...moves.values()].filter((m) => stateOf(m.projectId, m.number) === m.to).map((m) => `タスク ${formatTaskNumber(m.number)} は${TASK_STATE_LABELS[m.to]}です`);
      return lines.length > 0 ? lines.join("\n") : null;
    },
    /** チャットを消した */
    forget(chatId: number): void {
      byChat.delete(chatId);
    },
  };
}

export type TurnNotes = ReturnType<typeof createTurnNotes>;
