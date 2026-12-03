// 全 GitHub の画面の計算（欄の並び・欄の開閉の覚え方・開いているものの読み書き・聞けなかったプロジェクトの文。純粋）
import type { GitHubKind } from "@shared/chat/types";
import type { GitHubMineFailure } from "@shared/github/types";
import type { AllGitHubKind } from "@/features/github/ui/allGitHubKinds";
import { projectSection, type AllViewSectionBase } from "@/features/projects/ui";

/** 欄の開閉を覚える場所（プロジェクトの GitHub・CI の画面とは別に覚える。欄の数も初めの開き方も違うため。issue・PR・CI で同じ覚え） */
export const ALL_GITHUB_FOLD_PLACE = "allGitHub";

/**
 * 全 GitHub の画面の欄 1 つ（いちばん上の欄 = issue・PR の「自分に関わるもの」（開閉の覚えのキー mine）・CI の「失敗している実行」（failing）は初めから開き、
 * プロジェクトの欄は閉じる = 開くまで GitHub に聞かない）
 */
export interface AllGitHubSection extends AllViewSectionBase {
  /** プロジェクトの欄はその id（いちばん上の欄は null） */
  projectId: number | null;
}

const MINE_SECTION_TITLE = "自分に関わるもの";
const FAILING_SECTION_TITLE = "失敗している実行";

/**
 * 欄の並び: いちばん上に issue・PR は「自分に関わるもの」、CI は「失敗している実行」（中身が違うので開閉は別に覚える）、その下にプロジェクトを渡した順で
 * （サイドバーと同じ並び。共通・アーカイブしたものは置く側が外して渡す）
 */
export function allGitHubSections(kind: AllGitHubKind, projects: readonly { id: number; name: string }[]): AllGitHubSection[] {
  const top: AllGitHubSection =
    kind === "ci" ? { foldKey: "failing", projectId: null, title: FAILING_SECTION_TITLE, defaultOpen: true } : { foldKey: "mine", projectId: null, title: MINE_SECTION_TITLE, defaultOpen: true };
  return [top, ...projects.map(projectSection)];
}

/** 開いているもの（issue・PR はプロジェクトと番号、CI はプロジェクトと実行（とジョブ）） */
export type AllGitHubSelection = { kind: GitHubKind; projectId: number; number: number } | { kind: "ci"; projectId: number; runId: number; jobId: number | null };

/** 保存した開いているもの（種類ごと。issue・PR は「プロジェクト:番号」、CI は「プロジェクト:実行」か「プロジェクト:実行:ジョブ」）を読む（読めなければ null） */
export function parseAllGitHubSelected(kind: AllGitHubKind, text: string): AllGitHubSelection | null {
  const m = /^(\d+):(\d+)(?::(\d+))?$/.exec(text);
  if (!m) return null;
  const projectId = Number(m[1]);
  if (kind === "ci") return { kind, projectId, runId: Number(m[2]), jobId: m[3] ? Number(m[3]) : null };
  return m[3] ? null : { kind, projectId, number: Number(m[2]) };
}

/** 開いているものを保存の形にする */
export function allGitHubSelectedText(s: AllGitHubSelection): string {
  if (s.kind === "ci") return [s.projectId, s.runId, ...(s.jobId === null ? [] : [s.jobId])].join(":");
  return `${s.projectId}:${s.number}`;
}

/** その issue・PR を開いているか（「自分に関わるもの」とプロジェクトの欄の同じ行がどちらも選んだ見た目になる） */
export function isSelectedItem(s: AllGitHubSelection | null, projectId: number, kind: GitHubKind, number: number): boolean {
  return !!s && s.kind !== "ci" && s.kind === kind && s.projectId === projectId && s.number === number;
}

/** その実行を開いているか */
export function isSelectedRun(s: AllGitHubSelection | null, projectId: number, runId: number): boolean {
  return !!s && s.kind === "ci" && s.projectId === projectId && s.runId === runId;
}

/** 聞けなかったプロジェクトの文（「アプリ・メモ帳: 理由」。名前の分からないプロジェクトは出さない） */
export function mineFailureText(failure: GitHubMineFailure, names: ReadonlyMap<number, string>): string {
  const who = failure.project_ids.flatMap((id) => names.get(id) ?? []).join("・");
  return who ? `${who}: ${failure.message}` : failure.message;
}
