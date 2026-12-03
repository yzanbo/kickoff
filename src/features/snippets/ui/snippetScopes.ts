// 定型文の使う範囲の選択肢・バッジ・使うプロジェクト（純粋）。「すべてのプロジェクト」のバッジは「すべて」（どのプロジェクトと共通のチャットでも使う）、
// 共通のプロジェクトは「共通」（共通のチャット）。「共通」は共通のチャット・共通のノートの意味だけに使い、すべてのプロジェクトを「共通」と呼ばない
import type { SnippetScope } from "@shared/snippets/types";
import { COMMON_PROJECT_LABEL, isActiveUserProject, isCommonProject, isUserProject, type ProjectKind } from "@shared/projects/kinds";
import { collectTags } from "@shared/projects/tags";
import { scopeIncludes } from "@shared/snippets/snippets";

/** 範囲の計算に使うプロジェクト（並びはサイドバー = API と同じ） */
export interface ScopeProject {
  id: number;
  name: string;
  kind: ProjectKind | null;
  archived_at: string | null;
  tags: readonly string[];
}

/** 開いている所（null = アプリの設定、ほか = そのプロジェクト・共通の画面） */
interface ScopeContext {
  projects: readonly ScopeProject[];
  here: number | null;
}

/** 範囲のバッジで、選んだものが 1 つも残っていない定型文 */
export const NO_SCOPE_LABEL = "使うプロジェクトなし";

/** チェックの一覧の 1 行 */
export interface ScopeChoice {
  kind: "tag" | "project";
  /** タグの文字か、プロジェクトの ID */
  value: string | number;
  label: string;
  checked: boolean;
}

/**
 * チェックの一覧（タグ → 共通 → アーカイブしていない利用者のプロジェクト）。タグはプロジェクトで使っているもの（アーカイブしたものの分も）と、
 * 範囲に入っているのにどのプロジェクトにも付いていないもの（付け直せばまた入る）。アーカイブ・ゴミ箱のプロジェクトは出さない（範囲には残す）
 */
export function scopeChoices(scope: SnippetScope, { projects, here }: ScopeContext): ScopeChoice[] {
  const tags = collectTags([...projects.filter(isUserProject), { tags: scope.tags }]);
  const common = projects.filter(isCommonProject);
  const listed = [...common, ...projects.filter(isActiveUserProject)];
  return [
    ...tags.map((t): ScopeChoice => ({ kind: "tag", value: t, label: `#${t}`, checked: scope.tags.includes(t) })),
    ...listed.map(
      (p): ScopeChoice => ({
        kind: "project",
        value: p.id,
        label: isCommonProject(p) ? `${COMMON_PROJECT_LABEL}（共通のチャット）` : p.id === here ? `${p.name}（このプロジェクト）` : p.name,
        checked: scope.project_ids.includes(p.id),
      }),
    ),
  ];
}

/** 絞り込みの文字で一覧を絞る（大文字・小文字を区別しない。空ならそのまま） */
export function filterScopeChoices(choices: readonly ScopeChoice[], query: string): ScopeChoice[] {
  const q = query.trim().toLowerCase();
  return q ? choices.filter((c) => c.label.toLowerCase().includes(q)) : [...choices];
}

/** チェックを 1 つ切り替えた範囲（見えていないもの = アーカイブ・ゴミ箱のプロジェクトは触らない） */
export function toggleScopeChoice(scope: SnippetScope, choice: Pick<ScopeChoice, "kind" | "value">, on: boolean): SnippetScope {
  if (choice.kind === "tag") {
    const tag = String(choice.value);
    return { ...scope, tags: on ? [...scope.tags.filter((t) => t !== tag), tag] : scope.tags.filter((t) => t !== tag) };
  }
  const id = Number(choice.value);
  return { ...scope, project_ids: on ? [...scope.project_ids.filter((p) => p !== id), id] : scope.project_ids.filter((p) => p !== id) };
}

/**
 * 一覧のバッジに並べる名前（すべてなら「すべて」。ほかはタグ（#）→ 共通 → プロジェクトの順。プロジェクトの画面では開いているものを「このプロジェクト」）。
 * 一覧にないプロジェクト（ゴミ箱・消した）は出さない。何も残らなければ空
 */
export function scopeParts(scope: SnippetScope, { projects, here }: ScopeContext): string[] {
  if (scope.all_projects) return ["すべて"];
  const picked = projects.filter((p) => scope.project_ids.includes(p.id));
  return [
    ...scope.tags.map((t) => `#${t}`),
    ...picked.filter(isCommonProject).map(() => COMMON_PROJECT_LABEL),
    ...picked.filter((p) => !isCommonProject(p)).map((p) => (p.id === here ? "このプロジェクト" : p.name)),
  ];
}

/** 一覧のバッジ（名前を「・」でつなぐ。何も残らなければ「使うプロジェクトなし」） */
export function scopeLabel(scope: SnippetScope, context: ScopeContext): string {
  const parts = scopeParts(scope, context);
  return parts.length > 0 ? parts.join("・") : NO_SCOPE_LABEL;
}

/**
 * いま使うプロジェクトの名前（共通は「共通」。アーカイブしたプロジェクトは数えない）。すべてのプロジェクトなら null。
 * タグの付け忘れに気づけるよう、選んだものから決まる結果を編集欄に出す
 */
export function usedProjectNames(scope: SnippetScope, projects: readonly ScopeProject[]): string[] | null {
  if (scope.all_projects) return null;
  return projects.filter((p) => p.archived_at === null && scopeIncludes(scope, p)).map((p) => (isCommonProject(p) ? COMMON_PROJECT_LABEL : p.name));
}
