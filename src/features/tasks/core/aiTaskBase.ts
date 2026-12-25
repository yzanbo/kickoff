// タスクの AI のツールの共通の部分: 使う力・呼んだチャットと指したプロジェクト・ほかのプロジェクトへの書き込みの承認・このチャットとタスクのつながりの文。
// 読むのは聞かずに、共通のチャットからほかのプロジェクトへ書くのは設定に従って聞く（write_project_note と同じ approveAiWrite）。人か AI かは "ai" で残す
import { aiToolId, type AiToolView } from "@shared/foundation/aiToolView";
import { taskNumberLabel } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { taskNameOf } from "@shared/tasks/names";
import type { ImplWorkplaceResolution } from "@shared/tasks/workplace";
import type { AiTurn } from "@/foundation/core/aiTools/tool";
import { approveAiWrite, isOtherProjectWrite, projectForTool, toolChat, type ChatStoreDeps } from "@/features/chat/core/index";
import type { TaskAiViews } from "./aiView";
import type { TaskChats } from "./chats";
import type { TaskRow } from "./db/tasks";
import type { TaskEdits } from "./edits";
import type { TaskGitHubStatesApi } from "./githubStates";
import type { TaskProposals } from "./proposals";
import type { TaskService } from "./service";
import type { TaskStructure } from "./structure";
import type { TurnNotes } from "./turnNotes";

/** タスクの AI のツールが使う力（ツールを出すだけなら呼ばない。呼ぶのは run の中だけ） */
export interface TaskToolDeps {
  store: Pick<ChatStoreDeps, "chats" | "settings" | "projects">;
  service: TaskService;
  structure: TaskStructure;
  edits: TaskEdits;
  proposals: TaskProposals;
  chats: TaskChats;
  views: TaskAiViews;
  /** GitHub の紐づけの状態を聞く・連携先の番号を引く（edit_task の add_github） */
  github: Pick<TaskGitHubStatesApi, "read" | "resolveNumber">;
  /** 人の番・完了・取消へ移したことと、ステップ作成でステップを書いたことを覚える（作業の終わりの通知に添える） */
  turnNotes: Pick<TurnNotes, "moved" | "wroteSteps">;
  /** タスクの置き場をいま使えない理由（使えるなら null。projectHolds.ts） */
  heldReason(projectId: number): string | null;
  /** 実装した作業場所（いまのワークツリーの一覧で確かめ直す。workplace.resolve の fresh。AI が実装・修正の状態へ入るときに記録を確かめる） */
  implWorkplace(project: Project, task: TaskRow): Promise<ImplWorkplaceResolution>;
}

/** 呼んだチャットと、指したプロジェクト（省けば自分のプロジェクト。ほかを指せるのは共通のチャットだけ。タスクの置き場が AI に見せないノートなら断る） */
export function toolTarget(d: TaskToolDeps, turn: Pick<AiTurn, "chatId">, given: string | number | undefined): { self: Chat; project: Project } {
  const self = toolChat(d.store.chats, turn.chatId).self();
  const project = projectForTool(d.store.projects, self, given);
  d.views.assertVisible(project);
  return { self, project };
}

/** 書くツールの、呼んだチャットと指したプロジェクト（置き場をいま使えないプロジェクトなら断る） */
export function writeTarget(...args: Parameters<typeof toolTarget>): ReturnType<typeof toolTarget> {
  const target = toolTarget(...args);
  const held = args[0].heldReason(target.project.id);
  if (held !== null) throw new Error(held);
  return target;
}

/**
 * 書く前の承認（共通のチャットからほかのプロジェクトへの書き込みなら、設定「共通のチャットがほかのプロジェクトに書くとき」に従って聞く。
 * 自分のプロジェクトなら何もしない）。先に全部確かめてから呼ぶ（聞いたあとで断らないように）。変える関数は聞いている間の変化を確かめ直す
 */
export async function approveTaskWrite(d: TaskToolDeps, turn: Pick<AiTurn, "ask">, self: Chat, project: Project, tool: AiToolView, input: Record<string, unknown>, what: string): Promise<void> {
  if (!isOtherProjectWrite(d.store.projects, self, project)) return;
  await approveAiWrite(d.store.settings, "other_project_write", (card) => turn.ask(card), {
    toolName: aiToolId(tool),
    input: { ...input, project: project.name },
    title: `プロジェクト「${project.name}」のタスクを変えようとしています: ${what}`,
    description: `共通のチャットの AI が、プロジェクト「${project.name}」のタスクの置き場で次のことをします: ${what}。`,
  });
}

/** kind に要る引数（なければ・空なら理由の文で throw） */
export function need<T>(value: T | null | undefined, name: string, kind: string): T {
  if (value === undefined || value === null || (typeof value === "string" && !value.trim())) throw new Error(`kind: ${kind} には ${name} が要ります`);
  return value;
}

/**
 * 番号の前に付けるプロジェクトの名前（共通のチャットがほかのプロジェクトのタスクを指したときだけ。自分のプロジェクトなら null）。
 * 共通のチャットでは番号だけなら共通のタスクなので、ほかのプロジェクトのタスクは「kickoff 0063」と書いて分ける
 */
export const otherProjectName = (self: Chat, project: Project): string | null => (self.project_id === project.id ? null : project.name);

/** 「タスク 0063「名前」」（project を渡すと「タスク kickoff 0063「名前」」） */
export const taskRef = (t: TaskRow, project: string | null = null): string => `タスク ${taskNumberLabel(t.number, project)}「${taskNameOf(t.folder)}」`;

/** 共通のチャットからほかのプロジェクトのタスクで作業を頼まれたときの案内（つなげるのは同じプロジェクトのチャットだけ） */
export const OTHER_PROJECT_LINK =
  "このチャットはほかのプロジェクトのチャットなので、このタスクにはつなげません（つなげるのは同じプロジェクトのチャットだけ）。このタスクの作業を頼まれたら、このチャットをそのプロジェクトへ移す（move_workplace の project）か、そのプロジェクトに新しいチャットを作る（create_chat の project）かを利用者に聞いてください。";

/**
 * 呼んだチャットとタスクのつながりと、次にすること（read_task の結果の 1 行）。子チャットは親と同じタスクで、子チャットだけをつなぐ・つなぎ替える
 * ことはできないので、link_chat・relink_chat の代わりに、利用者に親から外してもらうよう案内する
 */
export function chatLinkText(d: TaskToolDeps, self: Chat, project: Project, task: TaskRow): string {
  if (self.project_id !== project.id) return `- このチャット: ${OTHER_PROJECT_LINK}`;
  const now = d.chats.linkOf(self);
  if (self.parent_chat_id !== null && now?.task.id !== task.id) {
    const where = now ? `いまは${taskRef(now.task)}` : "いまはどのタスクにもつながっていません";
    return `- このチャット: 子チャットなので、親と同じタスクになります（${where}）。子チャットだけを別のタスクにはつなげない（link_chat も propose_task の relink_chat も断られる）ので、このタスクの作業をするなら、利用者に親から外してもらってください。`;
  }
  if (!now) return "- このチャット: どのタスクにもつながっていません。このタスクの作業（仕様レビュー・実行する・続けるなど）をするなら、link_chat でつないでください（読むだけではつながりません）。";
  if (now.task.id === task.id) return `- このチャット: このタスクにつながっています（${now.link === "direct" ? "直につないだ" : now.link === "inherited" ? "親のチャットから引き継いだ" : "タスクのフォルダの中のファイルのチャット"}）。`;
  return `- このチャット: ${taskRef(now.task)}につながっています。このタスクの作業をするなら、つなぎ替えるか利用者に聞き、つなぎ替えるなら propose_task の relink_chat で確かめを出してください。`;
}
