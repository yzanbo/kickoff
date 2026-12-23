// AI に見せるタスクの中身を集める（参考資料の場所の引き当てと、AI に見せないノートの場所を除く）。指示に添える文脈（turnParts.ts）と
// AI のツール（aiTaskReads.ts・aiTaskWrites.ts）で同じものを使う。AI に見せないノートは AI と関わらない場所なので、指す参考資料は渡さず、足させない。
// 参考資料のタスク・チャットは読み手のチャットから見て書く（読めないプロジェクトの名前は出さない・共通のチャットでは番号だけなら共通のタスク）
import path from "node:path";
import { taskNumberLabel } from "@shared/chat/chatTask";
import { chatName, type Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { taskNameOf } from "@shared/tasks/names";
import { parseTaskRefTarget } from "@shared/tasks/refs";
import type { TaskRef, TaskRefKind } from "@shared/tasks/types";
import type { ImplWorkplaceResolution } from "@shared/tasks/workplace";
import { isInside, isInsideAnyLoose, relativeApiPath } from "@/foundation/core/system/paths";
import { readableProjects, type ChatStoreDeps } from "@/features/chat/core/index";
import type { AiTaskView } from "./aiText";
import type { StoredProposal } from "./db/records";
import type { TaskRow } from "./db/tasks";
import type { TaskGitHubStatesApi } from "./githubStates";
import { refMissing, refPathOf } from "./refPresence";
import type { TaskService } from "./service";

export interface TaskAiViewDeps {
  service: TaskService;
  /** ノートのフォルダ（参考資料のノートの場所） */
  notesDir(project: Project): string;
  /** AI に読ませない場所（AI に見せないノート。notes の hiddenDirs） */
  hiddenDirs(): string[];
  /** 参考資料のチャットの名前を引く */
  chats: Pick<ChatStoreDeps["chats"], "get">;
  /** 参考資料のタスクのプロジェクトと、読み手のチャットが読めるプロジェクトを引く */
  projects: Pick<ChatStoreDeps["projects"], "get" | "list">;
  /** GitHub の紐づけの状態を聞く（失敗は投げない） */
  github: Pick<TaskGitHubStatesApi, "read">;
  /** 記録した実装の作業場所を確かめる（送るたびに呼ぶので、ワークツリーの一覧は覚えてあるものでよい） */
  implWorkplace(project: Project, task: TaskRow): Promise<ImplWorkplaceResolution>;
}

export type TaskAiViews = ReturnType<typeof createTaskAiViews>;

/** 1 回の送信の中でもう読んだもの（AI に見せないノートの場所は読むたびにフォルダを読むので、続けて使うときは使い回す） */
export interface TaskViewReads {
  /** AI に見せないノートの場所（hiddenDirs） */
  dirs?: readonly string[];
  /** そのタスクの確かめ（records.proposals.ofTask） */
  proposals?: readonly StoredProposal[];
  /** GitHub の紐づけの状態を待つ間（送るたびは 2 秒・read_task は 10 秒。省けば聞かない） */
  githubWaitMs?: number;
}

/** AI に見せないノートの場所を指したときの理由（notes の notePathIn と同じ言い方） */
const hiddenRefused = (given: string) => `${given} は利用者の「AI に見せないノート」の場所なので、AI からは扱えません`;

export function createTaskAiViews(d: TaskAiViewDeps) {
  const s = d.service;
  const isHidden = (abs: string, dirs: readonly string[]): boolean => dirs.length > 0 && isInsideAnyLoose(dirs, abs);
  const basesOf = (project: Project) => ({ notesDir: d.notesDir(project), project });

  /** 読み手のチャットから見た、参考資料のタスクの文（読めないプロジェクトのタスクは、名前も番号も出さない） */
  const taskWhere = (project: Project, target: string, reader: Chat, canRead: (projectId: number) => boolean): string => {
    const pointed = parseTaskRefTarget(target);
    const projectId = pointed?.projectId ?? project.id;
    const owner = d.projects.get(projectId);
    if (!pointed || !owner) return "ほかのプロジェクトのタスク（もうありません）";
    if (!canRead(projectId)) return "ほかのプロジェクトのタスク（このチャットからは読めません）";
    const label = taskNumberLabel(pointed.number, projectId === reader.project_id ? null : owner.name);
    const t = s.tasks.get(projectId, pointed.number);
    return t ? `タスク「${label} ${taskNameOf(t.folder)}」` : `タスク ${label}（もうありません）`;
  };

  /** 参考資料の種類と場所の文（AI に見せないノートの場所なら null = 渡さない） */
  const refWhere = (project: Project, ref: TaskRef, dirs: readonly string[], reader: Chat, canRead: (projectId: number) => boolean): string | null => {
    switch (ref.kind) {
      case "note":
      case "file": {
        const abs = refPathOf(basesOf(project), ref.kind, ref.target);
        if (isHidden(abs, dirs)) return null;
        return ref.kind === "note" ? `ノート \`${abs}\`` : `ファイル \`${ref.target}\`（作業場所からの相対パス）`;
      }
      case "task":
        return taskWhere(project, ref.target, reader, canRead);
      case "url":
        return `URL ${ref.target}`;
      case "chat": {
        // 読めないプロジェクトのチャットの名前は渡さない（プロジェクトのチャットはほかのプロジェクトを読めない）
        const chat = d.chats.get(Number(ref.target));
        if (!chat) return `チャット ID ${ref.target}（もうありません）`;
        return canRead(chat.project_id) ? `チャット ID ${chat.id}「${chatName(chat, "ai")}」` : `チャット ID ${chat.id}（ほかのプロジェクト）`;
      }
    }
  };

  return {
    /**
     * タスクの中身（フォルダが見つからなければ置き場を読んで見つけ直す。AI に見せないノートの場所は除く）。reader = 読むチャット
     * （共通のチャットがほかのプロジェクトのタスクを読むと、参考資料の同じプロジェクトのタスクにもプロジェクトの名前を付ける）
     */
    async taskView(project: Project, row: TaskRow, reader: Chat, known: TaskViewReads = {}): Promise<AiTaskView> {
      const { row: current, summary } = await s.summaryOf(project, row.number);
      const dirs = known.dirs ?? d.hiddenDirs();
      const folder = s.folderPathOf(project, summary.folder);
      const readable = new Set(readableProjects(d.projects, reader).map((p) => p.id));
      const canRead = (projectId: number) => readable.has(projectId);
      const githubLinks = s.githubLinks.list(current.id);
      // 参考資料の先を確かめる間に GitHub にも聞く（待つのは githubWaitMs まで）
      const [refs, githubStates, implWorkplace] = await Promise.all([
        Promise.all(
          s.tasks.refs.list(current.id).map(async (ref) => {
            const where = refWhere(project, ref, dirs, reader, canRead);
            return where === null ? [] : [{ id: ref.id, where, memo: ref.memo, missing: await refMissing(basesOf(project), ref) }];
          }),
        ),
        known.githubWaitMs === undefined ? undefined : d.github.read(project, githubLinks, known.githubWaitMs),
        current.impl_workplace_kind === null ? undefined : d.implWorkplace(project, current),
      ]);
      return {
        summary,
        folder: summary.folder_missing || isHidden(folder, dirs) ? null : folder,
        ...(implWorkplace ? { implWorkplace } : {}),
        stepLists: s.steps.lists.list(current.id),
        steps: s.steps.list(current.id),
        reviews: s.reviews.listReviews(current.id),
        viewpoints: s.reviews.viewpoints.listViewpoints(current.id),
        findings: s.reviews.listFindings(current.id),
        githubLinks,
        ...(githubStates ? { githubStates } : {}),
        refs: refs.flat(),
        pending: (known.proposals ?? s.records.proposals.ofTask(current.id)).filter((p) => p.status === "pending"),
      };
    },
    /** ノート・ファイルの参考資料の先が見つからないか（足したあとの結果の文に添える） */
    refMissing: (project: Project, ref: Pick<TaskRef, "kind" | "target">): Promise<boolean> => refMissing(basesOf(project), ref),

    /** タスクの置き場が AI に見せないノートの場所なら断る（notes が重ならないよう守るが、AI が指したら断る決まりはここでも通す） */
    assertVisible(project: Project): void {
      if (isHidden(s.rootOf(project), d.hiddenDirs())) throw new Error(hiddenRefused(`プロジェクト「${project.name}」のタスクの置き場`));
    },
    /** タスクの置き場を AI に見せてよいか（見せないなら文脈を添えず、前に添えた文脈も使わせない。dirs = もう読んだ AI に見せないノートの場所） */
    visible: (project: Project, dirs: readonly string[] = d.hiddenDirs()): boolean => !isHidden(s.rootOf(project), dirs),
    /** AI に見せないノートの場所（読むたびにフォルダを読むので、1 回の送信の中では 1 回だけ読んで visible・taskView に渡す） */
    hiddenDirs: (): readonly string[] => d.hiddenDirs(),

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
      if (isHidden(path.isAbsolute(given) ? given : refPathOf(basesOf(project), kind, rel), d.hiddenDirs())) throw new Error(hiddenRefused(given));
      return rel;
    },
  };
}
