// 「全」の画面に欄を並べるプロジェクト（全ノート・全 GitHub・全 Docker・全変更・全 DB で同じ選び方）
import { isCommonProject, isUserProject } from "@shared/projects/kinds";
import { useVisibleProjects } from "@/features/projects/ui/useVisibleProjects";

/**
 * サイドバーと同じ並び（アーカイブしたものは入らない。グループの絞り込みはチャットの一覧のものなので当てない）。
 * projects は欄を作るプロジェクト（共通は外す）、common は共通の見えないプロジェクト（共通のノート・共通の接続の欄をいちばん上に置く画面が使う。
 * まだ読んでいなければ null）、byId は共通も含めて引く（右の中身の持ち主・開いているものが今もあるか）
 */
export function useAllViewProjects() {
  const { active } = useVisibleProjects();
  return { projects: active.filter(isUserProject), common: active.find(isCommonProject) ?? null, byId: new Map(active.map((p) => [p.id, p])) };
}
