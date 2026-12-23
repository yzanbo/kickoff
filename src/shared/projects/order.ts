// 利用者に見せるプロジェクトの並びと、新しいチャットの作成先の選択肢（純粋。パソコンの画面とスマホで同じ並びにする）
import { projectSections, type ProjectGroupLayout } from "./groups";
import { isActiveProject, isCommonProject, type ProjectKind } from "./kinds";
import type { Project } from "./types";

/** 共通を先頭に寄せる（ほかの並びは変えない。サイドバーの並びと ⌘K のプロジェクトで同じ決まり） */
export const commonFirst = <T extends { kind: ProjectKind | null }>(projects: readonly T[]): T[] => [...projects.filter(isCommonProject), ...projects.filter((p) => !isCommonProject(p))];

/**
 * サイドバーに出すプロジェクトの並び: 先頭に共通（いつも。グループ・固定・並べ替えの外）、そのあとグループの見出しの順に、中を固定 → ドラッグで
 * 並べ替えた順（lastActive を渡すと最近動いた順）。決まりは projectSections。layout は省けない（渡し忘れると、その画面だけ並びが違う）。
 * しまった（アーカイブした）プロジェクトは出さない（切り替え・全プロジェクトの画面・スマホの一覧でも同じ）
 */
export const sidebarOrder = (projects: readonly Project[], layout: ProjectGroupLayout, lastActive?: (p: Project) => string): Project[] => [
  ...projects.filter((p) => isActiveProject(p) && isCommonProject(p)),
  ...projectSections(projects, layout, lastActive).flatMap((s) => s.projects),
];

/**
 * 新しいチャットの作成先を選び直すチップの選択肢: 共通を先頭に、アーカイブしていない利用者のプロジェクト（サイドバーの並び）。
 * いまの作成先がその中になければ（アーカイブしたプロジェクトで始めた下書き）いちばん下に足す（チェックを付けて見せるため）。値は ID の文字
 */
export function chatTargetChoices(projects: readonly Project[], layout: ProjectGroupLayout, current: number): { values: string[]; labels: Record<string, string> } {
  const listed = sidebarOrder(projects, layout);
  const shown = listed.some((p) => p.id === current) ? listed : [...listed, ...projects.filter((p) => p.id === current)];
  return { values: shown.map((p) => String(p.id)), labels: Object.fromEntries(shown.map((p) => [String(p.id), p.name])) };
}
