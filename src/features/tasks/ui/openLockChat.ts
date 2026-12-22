// ロックしている（いま作業中の）チャットを開く。1 件の画面のボタンと、状態のメニュー（一覧の右クリックも）で同じ
import type { TaskSummary } from "@shared/tasks/types";
import { chatsApi, knownChat, openChatById } from "@/features/chat/ui";
import { openTaskItem } from "./related/relatedWindow";

/**
 * ノートのチャットは画面がノートの中にしかないので、タスク関連ウィンドウでそのノートを開き、チャットの欄も出す（本体のツールパネルをノートに替えない）。
 * ほかのチャットと、行を読めなかったとき・ほかのプロジェクトのノートのチャットは、いつもの開き方
 */
export async function openLockChat(projectId: number, task: Pick<TaskSummary, "number" | "name">, chatId: number): Promise<void> {
  const chat =
    knownChat(chatId) ??
    (await chatsApi.chatDetail(chatId, { limit: 1 }).then(
      (d) => d.chat,
      () => null,
    ));
  const usual = () => void openChatById(projectId, chatId);
  if (chat?.note_path == null || chat.project_id !== projectId) return usual();
  openTaskItem({ projectId, number: task.number }, task.name, { kind: "note", area: "notes", path: chat.note_path, showChat: true }, usual);
}
