import { ClipboardList, FileText, Link, MessageSquare, StickyNote, type LucideIcon } from "lucide-react";
import { chatLabelText } from "@shared/chat/chatLabel";
import type { TaskRefKind, TaskRefView } from "@shared/tasks/types";
import { useKnownChat } from "@/features/chat/ui";
import { useProjects } from "@/features/projects/ui";
import { refChatId, refLabelOf, refOpenOf, refTaskOf } from "./refModel";
import { useTaskBoard } from "./stores";

/** 種類のアイコン（タスクはタスクの画面と同じ、チャット・ファイル・ノートはそれぞれの画面と同じ） */
export const REF_ICONS: Record<TaskRefKind, LucideIcon> = { note: StickyNote, task: ClipboardList, file: FileText, url: Link, chat: MessageSquare };

/** 参考資料のタスクの名前（見つからなければ null・一覧がまだ届かなければ undefined）と、ほかのプロジェクトのタスクならそのプロジェクトの名前 */
export interface RefTaskName {
  named: string | null | undefined;
  project: string | null;
}

/**
 * 参考資料のタスクの名前。同じプロジェクトのタスクはこのプロジェクトの一覧から引き、ほかのプロジェクトのタスクはコアが 1 件の応答に添えた名前を出す
 * （名前を出すためだけにほかのプロジェクトの一覧を読まない）。プロジェクトの名前は一覧から引き、ないプロジェクトは見つからないと出す
 */
export function useRefTaskNames(projectId: number): (item: TaskRefView) => RefTaskName {
  const { projectsById, loaded } = useProjects();
  const board = useTaskBoard(projectId);
  return (item) => {
    const pointed = refTaskOf(item);
    if (!pointed) return { named: null, project: null };
    if (pointed.projectId === null) return { named: nameIn(board.data?.tasks, pointed.number), project: null };
    const project = projectsById.get(pointed.projectId);
    if (!project) return { named: loaded ? null : undefined, project: null };
    return { named: item.missing ? null : item.task_name, project: project.name };
  };
}

/** 一覧の中の番号のタスクの名前（一覧がまだなければ undefined） */
const nameIn = (tasks: readonly { number: number; name: string }[] | undefined, number: number): string | null | undefined => (tasks ? (tasks.find((t) => t.number === number)?.name ?? null) : undefined);

/** 参考資料 1 件の、名前・乗せたときの全文・見つからないか・押したときに開く先・チャットの参考資料ならそのチャット（1 件の画面の行と、タスク関連ウィンドウの一覧の行） */
export function useRefView(item: TaskRefView, task: RefTaskName) {
  const chatId = refChatId(item);
  // チャットは一覧にまだなければ 1 件だけ取る（名前とプロジェクトを出すため）
  const known = useKnownChat(chatId ?? 0, { fetch: chatId !== null });
  const chat = item.kind === "chat" ? known : undefined;
  // チャットの名前はタスクの番号と状態も（説明は文で、見せるのは ChatLabel）
  const named = item.kind === "task" ? task.named : chat ? chatLabelText(chat, "ui") : null;
  // ノート・ファイルの先がないかはコアが読むたびに添える（タスクは useRefTaskNames、チャットは一覧から引く）
  return { ...refLabelOf(item, named, { project: task.project, missing: item.missing }), target: refOpenOf(item), chat };
}
