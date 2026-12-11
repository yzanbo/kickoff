// 1 件の画面のボタン（調べる・実行する・続ける・レビューを頼む）で頼む: 新しいチャットで始める（コアが最初の作業の前につなぎ、待ちなら中へ）・
// いまあるチャットに送る（新しいワークツリーへ移してから。待ちなら中へ移してから。作業中なら送信待ちへ）。始めたらチャットを開く
import { TASK_STATE_LABELS } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import { startMoveOf } from "@shared/tasks/flow";
import type { TaskSummary } from "@shared/tasks/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { showToast } from "@/foundation/ui/kit/toast";
import { worktreesStore } from "@/foundation/ui/workplace/worktreesStore";
import { addChat, chatTargetName, checkBusyWorkplace, openChat, turnsApi } from "@/features/chat/ui";
import { moveChatWorkplace } from "@/features/workplaceMove/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";

/**
 * 新しいチャットで始める（at.branch があれば、本体のいまのコミットからそのブランチのワークツリーを作ってそこで。at.worktreePath があれば、
 * いまあるそのワークツリーで = レビューを実行したワークツリーで）。hasGitWorkplace は本体で始めるときに作業中のチャットを確かめるか
 * （Git の作業場所がなければワークツリーを作れない）。始めたかを返す（やめたら false）
 */
export async function startInNewChat(
  projectId: number,
  task: TaskSummary,
  text: string,
  at: { branch: string | null; worktreePath: string | null },
  place: { hasGitWorkplace: boolean; initialBranch: string },
): Promise<boolean> {
  let target = at.branch;
  // 本体で始めるときは、本体でほかのチャットが作業中なら新しいチャットと同じ設定に従う。
  // 実行したワークツリーで頼むレビューは確かめない（コードは直さずに見るだけなので、実行したチャットが作業中でも並べてよく、
  // 新しいワークツリーへ逃がすと実行した変更が見えなくなる）
  if (target === null && at.worktreePath === null && place.hasGitWorkplace) {
    const choice = await checkBusyWorkplace(projectId, null, { initialBranch: place.initialBranch });
    if (!choice) return false;
    if (choice !== "here") target = choice.branch;
  }
  const { chat, detail } = await tasksApi("POST /api/projects/:projectId/tasks/:number/new-chat", {
    params: { projectId, number: task.number },
    body: target !== null ? { text, new_worktree_branch: target } : at.worktreePath !== null ? { text, worktree_path: at.worktreePath } : { text },
  });
  putTaskDetail(projectId, detail);
  // 新しいワークツリーを作ったら、ブランチの一覧をすぐ取り直す（チップ・タブの作業場所の色）
  if (target !== null) worktreesStore.invalidate(projectId);
  // 知らせより先に開くので、知っているチャットに入れてから
  addChat(chat);
  openChat(chat);
  return true;
}

/**
 * いまあるチャットに頼む。branch があれば先に新しいワークツリーへ移す（作業場所を移すいつもの確かめ。やめた・移せなかったら送らない）。
 * 実行待ち・レビュー待ちのタスクは、送る前に実行中・レビュー中へ移す（startMoveOf。最初の作業の文脈も移した状態で書く。新しいチャットで頼むときと同じ。
 * 移せなくても送り、お知らせで出す）。
 * 作業中なら送信待ちに入れる。始めたかを返す
 */
export async function startInChat(projectId: number, task: TaskSummary, chat: Chat, text: string, branch: string | null): Promise<boolean> {
  if (branch !== null && !(await moveChatWorkplace(chat, { kind: "new", branch }))) return false;
  const moveTo = startMoveOf(task.state);
  if (moveTo !== null) {
    await tasksApi("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: task.number }, body: { state: moveTo } })
      .then((detail) => putTaskDetail(projectId, detail))
      .catch(reportFailure(`タスクを${TASK_STATE_LABELS[moveTo]}にできませんでした`));
  }
  const sent = await turnsApi.sendMessage(chat.id, { text, options: {}, attachments: [], when: "later" });
  openChat(chat);
  if ("result" in sent && sent.result === "queued") showToast(`${chatTargetName(chat)}の送信待ちに入れました`);
  return true;
}
