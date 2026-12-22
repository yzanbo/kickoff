// タスク関連ウィンドウに開くもの（ウィンドウの間を知らせで渡すので、JSON にできる形だけを持つ）
import { areaOrNotes, type NoteArea } from "@shared/notes/areas";
import { isCommonProjectId } from "@/features/projects/ui";
import type { OpenTarget } from "@/foundation/ui/navigation/open";

/** どのタスクか */
export interface TaskPlace {
  projectId: number;
  number: number;
}

/** 開くもの 1 つ（プロジェクトは、ノートの common（共通のノートのプロジェクト）のほかは、いつもタスクのプロジェクト。worktree はワークツリーのフォルダで、本体なら null。showChat はノートのチャットの欄も出す） */
export type TaskItem =
  | { kind: "note"; area: NoteArea; path: string; common?: number; showChat?: true }
  | { kind: "file"; worktree: string | null; path: string; line?: number }
  | { kind: "githubItem"; itemKind: "pr" | "issue"; number: number }
  | { kind: "ciRun"; runId: number; jobId?: number }
  | { kind: "browser"; url: string };

/** 行き先を、このタスクの関連として開くものにする（共通のノートのほかの、別のプロジェクトのもの・ここでは開かない種類・置き場所を名指ししたノートなら null） */
export function taskItemOf(target: OpenTarget, projectId: number, isCommon: (projectId: number) => boolean = isCommonProjectId): TaskItem | null {
  if (!("projectId" in target)) return null;
  const common = target.projectId === projectId ? null : target.projectId;
  if (common !== null && !(target.kind === "note" && isCommon(common))) return null;
  switch (target.kind) {
    case "note":
      return target.place === undefined ? { kind: "note", area: areaOrNotes(target.area), path: target.path, ...(common !== null ? { common } : {}) } : null;
    case "file":
      return { kind: "file", worktree: target.worktree ?? null, path: target.path, ...(target.line !== undefined ? { line: target.line } : {}) };
    case "githubItem":
      return { kind: "githubItem", itemKind: target.itemKind, number: target.number };
    case "ciRun":
      return { kind: "ciRun", runId: target.runId, ...(target.jobId != null ? { jobId: target.jobId } : {}) };
    case "browser":
      return { kind: "browser", url: target.url };
    default:
      return null;
  }
}
