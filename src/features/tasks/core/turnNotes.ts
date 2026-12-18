// AI が 1 回の作業の中でタスクを人の番（黄の 6 つ）・完了・取消へ移したことと、ステップ作成の状態でステップを書いたことを覚え、その作業が終わった通知に添える行にする
// （notifications の addTurnNote に登録する。Dock・メニューバーの数には足さない）
import { formatTaskNumber, TASK_STATE_LABELS, taskTurnOf, type TaskState } from "@shared/chat/chatTask";
import { isStepWritingState } from "@shared/tasks/steps";

/** 移したら通知に添える状態（人が次を決める番。紫・青は AI が作業を続けるか、人と一緒に考えている番なので添えない） */
const noteOnMove = (to: TaskState): boolean => {
  const turn = taskTurnOf(to);
  return turn === "human" || turn === "done" || turn === "cancelled";
};

/** 覚えたこと（moved = AI が state へ移した / steps = state（ステップ作成）でステップを書いた。どちらも、作業の終わりにまだ state のときだけ添える） */
interface Noted {
  kind: "moved" | "steps";
  projectId: number;
  number: number;
  state: TaskState;
}

/** 添える 1 行（「タスク 0123 を実装後レビュー待ちにしました」「タスク 0123 のステップを書きました」） */
const lineOf = (n: Noted): string =>
  n.kind === "moved" ? `タスク ${formatTaskNumber(n.number)} を${TASK_STATE_LABELS[n.state]}にしました` : `タスク ${formatTaskNumber(n.number)} のステップを書きました`;

/** stateOf = いまの状態（消したタスクは null。作業の終わりまでに人が動かしていたら添えない） */
export function createTurnNotes(stateOf: (projectId: number, number: number) => TaskState | null) {
  // チャットの ID → そのチャットの今回の作業で覚えたこと（プロジェクトと番号ごとに最後の 1 つ）
  const byChat = new Map<number, Map<string, Noted>>();
  /** そのタスクについて覚えたことを置き換える（null は消す） */
  const put = (chatId: number, projectId: number, number: number, noted: Noted | null): void => {
    const key = `${projectId}:${number}`;
    const notes = byChat.get(chatId) ?? new Map<string, Noted>();
    if (noted) notes.set(key, noted);
    else notes.delete(key);
    if (notes.size > 0) byChat.set(chatId, notes);
    else byChat.delete(chatId);
  };
  return {
    /** AI がタスクを移した（edit_task の state。紫・青へ移したら、前に覚えた分を消す） */
    moved(chatId: number, projectId: number, number: number, to: TaskState): void {
      put(chatId, projectId, number, noteOnMove(to) ? { kind: "moved", projectId, number, state: to } : null);
    },
    /**
     * AI が state のタスクに作業の書き込みをした（edit_task。ステップ作成の状態の作業の書き込みは、ステップを足す・直す・消す・完了条件の印）。
     * ステップ作成の状態のときだけ覚える（人が「ステップを書いたら止まる」と頼んだときは、青のままでも人が確かめる番のため）
     */
    wroteSteps(chatId: number, projectId: number, number: number, state: TaskState): void {
      if (isStepWritingState(state)) put(chatId, projectId, number, { kind: "steps", projectId, number, state });
    },
    /** 作業が終わった: 添える行（複数なら改行で。なければ null）。読んだら忘れる */
    noteOf(chatId: number): string | null {
      const notes = byChat.get(chatId);
      byChat.delete(chatId);
      if (!notes) return null;
      const lines = [...notes.values()].filter((n) => stateOf(n.projectId, n.number) === n.state).map(lineOf);
      return lines.length > 0 ? lines.join("\n") : null;
    },
    /** チャットを消した */
    forget(chatId: number): void {
      byChat.delete(chatId);
    },
  };
}

export type TurnNotes = ReturnType<typeof createTurnNotes>;
