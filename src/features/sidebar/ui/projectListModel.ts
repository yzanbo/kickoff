// プロジェクトの一覧（ProjectList）の並びの計算（純粋）
import { hasUserProjects, isCommonProject, type ProjectKind } from "@shared/projects/kinds";

/**
 * 開閉を読むプロジェクト（useProjectNav の useFolds のキー）: 出している並び ordered。利用者のプロジェクトがない（共通だけ）ときは、
 * 並びに共通がなくても（要対応だけ × プロジェクト別・全体の検索で外れても）共通のページを描くので、共通も読む
 * （読まないキーは覚えた値によらず開いて見え、開閉のボタンを押しても閉じない）
 */
export function foldTargets<P extends { kind: ProjectKind | null }>(projects: readonly P[], visible: readonly P[], ordered: readonly P[]): readonly P[] {
  if (hasUserProjects(projects)) return ordered;
  const common = visible.find(isCommonProject);
  return common === undefined || ordered.includes(common) ? ordered : [...ordered, common];
}
