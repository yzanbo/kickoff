// 実装後レビューの依頼の照らし合わせ（頼むときと送る直前の両方で、つながり・ファイルのチャットでないこと・タスクの状態・実装した作業場所を確かめる）。
// 状態は頼んだとき（送信待ちに入れたときも）に頼むボタンで実装後レビュー中へ移しておき、送る直前の依頼の照らし合わせ（requestGate.ts）がここも通してから回を始める
import { TASK_STATE_LABELS } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { ReviewWorkplace } from "@shared/tasks/reviews";
import type { TaskChatMove } from "@shared/tasks/startDraft";
import { startButtonOf } from "@shared/tasks/startButtons";
import { implWorkplaceUnavailableMessage, matchesImplWorkplace, workplaceOfChat } from "@shared/tasks/workplace";
import type { TaskChats } from "./chats";
import type { TaskRow } from "./db/tasks";
import type { TaskService } from "./service";
import type { createTaskWorkplaceResolver } from "./workplace";

export type ReviewVerifyResult =
  | { ok: true; project: Project; task: TaskRow; workplace: ReviewWorkplace }
  | { ok: false; reason: string };

export interface ReviewCheckDeps {
  service: Pick<TaskService, "tasks">;
  chats: Pick<TaskChats, "originOf">;
  workplace: ReturnType<typeof createTaskWorkplaceResolver>;
  /** チャットに入っている、作業場所を移す予約 */
  moveOf(chatId: number): TaskChatMove | null;
}

/**
 * いつ照らし合わせるか（ask = 頼むとき: 実装後レビューを頼むボタンのある状態（実装後レビュー待ち・実装後レビュー修正済みと、［続ける］の実装後レビュー中）。
 * send = 送る直前: 実装後レビュー中だけ（頼んだときに移しておくので、人が戻したあとで古い依頼が回を始めないように））
 */
export type ReviewVerifyWhen = "ask" | "send";

export type TaskReviewCheck = ReturnType<typeof createTaskReviewCheck>;

/** 実装後レビューの依頼の照らし合わせ（頼むときは start.ts、送る直前は requestGate.ts が呼ぶ） */
export function createTaskReviewCheck(d: ReviewCheckDeps) {
  /** タスクとチャットの整合（未アーカイブ・同プロジェクト・直結由来かつ非 file・いつ照らし合わせるかに合う状態・実装場所一致）を検証する */
  async function verify(project: Project, taskNumber: number, chat: Chat, when: ReviewVerifyWhen): Promise<ReviewVerifyResult> {
    const task = d.service.tasks.get(project.id, taskNumber);
    if (!task) return { ok: false, reason: "対象のタスクが見つかりません" };
    if (chat.archived_at !== null) return { ok: false, reason: "アーカイブ済みのチャットではレビューを頼めません" };
    if (chat.project_id !== project.id) return { ok: false, reason: "別のプロジェクトのチャットではレビューを頼めません" };
    const linked = d.chats.originOf(chat);
    if (!linked || linked.task.id !== task.id) {
      return { ok: false, reason: "このタスクに紐づいていないチャットではレビューを頼めません" };
    }
    if (linked.origin === "file") {
      return { ok: false, reason: "タスクフォルダ内のノートのチャットにはレビューを頼めません" };
    }
    if (when === "ask" ? startButtonOf(task.state, "review") === null : task.state !== "impl_reviewing") {
      return { ok: false, reason: `タスクが${TASK_STATE_LABELS[task.state]}のため${when === "ask" ? "レビューを頼めません" : "レビューの依頼を送れません"}` };
    }
    const impl = await d.workplace.resolve(project, task, { fresh: true });
    if (impl.kind === "unavailable") {
      return { ok: false, reason: implWorkplaceUnavailableMessage(impl.reason) };
    }
    // 頼んだ文は予約の後ろに並び、移った先で動く（送る直前は、もう移っているので、いまの場所で見る）
    const move = when === "ask" ? d.moveOf(chat.id) : null;
    if (!matchesImplWorkplace(move ?? chat, impl)) {
      return { ok: false, reason: "実装した作業場所と異なるため送信できません" };
    }
    return { ok: true, project, task, workplace: workplaceOfChat(chat) };
  }

  return { verify };
}
