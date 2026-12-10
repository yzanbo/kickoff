// AI に見せるタスクの中身を集める（参考資料の場所の引き当てと、AI に見せないノートの場所を除く）。送るたびの指示（turnParts.ts）と
// AI のツール（aiTaskReads.ts・aiTaskWrites.ts）で同じものを使う。AI に見せないノートは AI と関わらない場所なので、指す参考資料は渡さず、足させない
import path from "node:path";
import { formatTaskNumber } from "@shared/chat/chatTask";
import { chatName } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { taskNameOf } from "@shared/tasks/names";
import type { TaskRef, TaskRefKind } from "@shared/tasks/types";
import { isInside, isInsideAnyLoose, relativeApiPath } from "@/foundation/core/system/paths";
import type { ChatStoreDeps } from "@/features/chat/core/index";
import type { AiTaskView } from "./aiText";
import type { TaskRow } from "./db/tasks";
import type { TaskService } from "./service";

export interface TaskAiViewDeps {
  service: TaskService;
  /** ノートのフォルダ（参考資料のノートの場所） */
  notesDir(project: Project): string;
  /** AI に読ませない場所（AI に見せないノート。notes の hiddenDirs） */
  hiddenDirs(): string[];
  /** 参考資料のチャットの名前を引く */
  chats: Pick<ChatStoreDeps["chats"], "get">;
}

export type TaskAiViews = ReturnType<typeof createTaskAiViews>;

/** AI に見せないノートの場所を指したときの理由（notes の notePathIn と同じ言い方） */
const hiddenRefused = (given: string) => `${given} は利用者の「AI に見せないノート」の場所なので、AI からは扱えません`;

export function createTaskAiViews(d: TaskAiViewDeps) {
  const s = d.service;
  const isHidden = (abs: string, dirs: readonly string[]): boolean => dirs.length > 0 && isInsideAnyLoose(dirs, abs);
  /** ノート・ファイルの参考資料の絶対パス（相対パスの基は、ノートはノートのフォルダ・ファイルはプロジェクトのフォルダ） */
  const refPath = (project: Project, kind: "note" | "file", target: string): string => path.join(kind === "note" ? d.notesDir(project) : project.repo_path, target);

  /** 参考資料の種類と場所の文（AI に見せないノートの場所なら null = 渡さない） */
  const refWhere = (project: Project, ref: TaskRef, dirs: readonly string[]): string | null => {
    switch (ref.kind) {
      case "note":
      case "file": {
        const abs = refPath(project, ref.kind, ref.target);
        if (isHidden(abs, dirs)) return null;
        return ref.kind === "note" ? `ノート \`${abs}\`` : `ファイル \`${ref.target}\`（作業場所からの相対パス）`;
      }
      case "task": {
        const t = s.tasks.get(project.id, Number(ref.target));
        return t ? `タスク「${formatTaskNumber(t.number)} ${taskNameOf(t.folder)}」` : `タスク ${formatTaskNumber(Number(ref.target))}（もうありません）`;
      }
      case "url":
        return `URL ${ref.target}`;
      case "chat": {
        // ほかのプロジェクトのチャットの名前は渡さない（プロジェクトのチャットはほかのプロジェクトを読めない）
        const chat = d.chats.get(Number(ref.target));
        if (!chat) return `チャット ID ${ref.target}（もうありません）`;
        return chat.project_id === project.id ? `チャット ID ${chat.id}「${chatName(chat, "ai")}」` : `チャット ID ${chat.id}（ほかのプロジェクト）`;
      }
    }
  };

  return {
    /** タスクの中身（フォルダが見つからなければ置き場を読んで見つけ直す。AI に見せないノートの場所は除く） */
    async taskView(project: Project, row: TaskRow): Promise<AiTaskView> {
      const { row: current, summary } = await s.summaryOf(project, row.number);
      const dirs = d.hiddenDirs();
      const folder = s.folderPathOf(project, summary.folder);
      return {
        summary,
        folder: summary.folder_missing || isHidden(folder, dirs) ? null : folder,
        steps: s.tasks.steps.list(current.id),
        refs: s.tasks.refs.list(current.id).flatMap((ref) => {
          const where = refWhere(project, ref, dirs);
          return where === null ? [] : [{ id: ref.id, where, memo: ref.memo }];
        }),
        pending: s.records.proposals.ofTask(current.id).filter((p) => p.status === "pending"),
      };
    },

    /** タスクの置き場が AI に見せないノートの場所なら断る（notes が重ならないよう守るが、AI が指したら断る決まりはここでも通す） */
    assertVisible(project: Project): void {
      if (isHidden(s.rootOf(project), d.hiddenDirs())) throw new Error(hiddenRefused(`プロジェクト「${project.name}」のタスクの置き場`));
    },
    /** タスクの置き場を AI に見せてよいか（見せないなら送るたびの文脈を添えない） */
    visible: (project: Project): boolean => !isHidden(s.rootOf(project), d.hiddenDirs()),

    /**
     * AI が足す参考資料の先を、ノート・ファイルなら基からの相対パスにする（基の中の絶対パスは相対に直す。ファイルは作業場所の中でもよい）。
     * AI に見せないノートの場所なら断る。形の確かめ（外を指す・「..」）は edits の refTarget
     */
    refTargetOf(project: Project, kind: TaskRefKind, target: string, workdir: string): string {
      if (kind !== "note" && kind !== "file") return target;
      const given = target.trim();
      const bases = kind === "note" ? [d.notesDir(project)] : [project.repo_path, workdir];
      const base = path.isAbsolute(given) ? bases.find((b) => isInside(b, given) && path.resolve(b) !== path.resolve(given)) : undefined;
      const rel = base ? relativeApiPath(base, given) : given;
      if (isHidden(path.isAbsolute(given) ? given : refPath(project, kind, rel), d.hiddenDirs())) throw new Error(hiddenRefused(given));
      return rel;
    },
  };
}
