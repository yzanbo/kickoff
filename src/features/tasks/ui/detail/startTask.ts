// 1 件の画面のボタン（調べる・実行する・続ける）で頼む: 新しいチャットで始める（コアが最初の作業の前につなぎ、実行待ちなら実行中へ）・
// いまあるチャットに送る（新しいワークツリーへ移してから。実行待ちなら実行中へ移してから。作業中なら送信待ちへ）。始めたらチャットを開く
import type { Chat } from "@shared/chat/types";
import type { TaskSummary } from "@shared/tasks/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { showToast } from "@/foundation/ui/kit/toast";
import { countBusyAt } from "@/foundation/ui/workplace/workplace";
import { askNewWorktreeBranch } from "@/foundation/ui/workplace/WorkplacePicker";
import { worktreesStore } from "@/foundation/ui/workplace/worktreesStore";
import { addChat, chatTargetName, chooseBusyWorkplaceAction, currentChats, openChat, turnsApi } from "@/features/chat/ui";
import { moveChatWorkplace } from "@/features/workplaceMove/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";

/**
 * 本体で始める新しいチャットの作業場所（本体でほかのチャットが作業中なら、新しいチャットと同じ設定に従う。新しいワークツリーで始めるならブランチを聞く）。
 * ブランチ（null = 本体のまま）を返し、やめたら undefined
 */
async function placeForNewChat(projectId: number, initialBranch: string): Promise<string | null | undefined> {
  if (countBusyAt(currentChats({ projectId }), null) === 0) return null;
  const action = await chooseBusyWorkplaceAction();
  if (!action) return undefined;
  if (action === "here") return null;
  return (await askNewWorktreeBranch(projectId, initialBranch)) ?? undefined;
}

/**
 * 新しいチャットで始める（branch があれば、本体のいまのコミットからそのブランチのワークツリーを作ってそこで）。
 * hasGitWorkplace は本体で始めるときに作業中のチャットを確かめるか（Git の作業場所がなければワークツリーを作れない）。始めたかを返す（やめたら false）
 */
export async function startInNewChat(projectId: number, task: TaskSummary, text: string, branch: string | null, place: { hasGitWorkplace: boolean; initialBranch: string }): Promise<boolean> {
  const target = branch ?? (place.hasGitWorkplace ? await placeForNewChat(projectId, place.initialBranch) : null);
  if (target === undefined) return false;
  const { chat, detail } = await tasksApi("POST /api/projects/:projectId/tasks/:number/new-chat", {
    params: { projectId, number: task.number },
    body: target === null ? { text } : { text, new_worktree_branch: target },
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
 * 実行待ちのタスクは、送る前に実行中へ移す（最初の作業の文脈も実行中で書く。新しいチャットで頼むときと同じ。移せなくても送り、お知らせで出す）。
 * 作業中なら送信待ちに入れる。始めたかを返す
 */
export async function startInChat(projectId: number, task: TaskSummary, chat: Chat, text: string, branch: string | null): Promise<boolean> {
  if (branch !== null && !(await moveChatWorkplace(chat, { kind: "new", branch }))) return false;
  if (task.state === "ready") {
    await tasksApi("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: task.number }, body: { state: "running" } })
      .then((detail) => putTaskDetail(projectId, detail))
      .catch(reportFailure("タスクを実行中にできませんでした"));
  }
  const sent = await turnsApi.sendMessage(chat.id, { text, options: {}, attachments: [], when: "later" });
  openChat(chat);
  if ("result" in sent && sent.result === "queued") showToast(`${chatTargetName(chat)}の送信待ちに入れました`);
  return true;
}
