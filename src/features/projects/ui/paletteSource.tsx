import { SquarePen } from "lucide-react";
import { isCommonProject } from "@shared/projects/kinds";
import { commonFirst } from "@shared/projects/order";
import type { PaletteItem } from "@/features/palette/ui";
import { ProjectMark } from "./ProjectMark";
import { projectRecentRef } from "./recentRefs";
import { useProjects } from "./stores/projects";


export function useProjectItems(enabled: boolean, query: string): readonly PaletteItem[] {
  // hook の値は受けてから並べる（hook を関数の引数の中で呼ぶと React Compiler が行を覚えず、描くたびに新しい行を返して ⌘K が描き直しを繰り返す）
  const { projects: all } = useProjects();
  if (!enabled) return NONE;
  // すべてのプロジェクト（しまったものも出す）。共通はサイドバーと同じく先頭に
  const projects = commonFirst(all);
  const typed = query.trim() !== "";
  const items: PaletteItem[] = [];
  if (typed) {
    for (const p of projects) {
      const label = isCommonProject(p) ? "共通で新しいチャット" : `${p.name} で新しいチャット`;
      items.push({ key: `new-${p.id}`, label, text: label, hint: "新規", icon: <SquarePen size={15} />, route: { name: "newChat", projectId: p.id } });
    }
  }
  for (const p of projects) {
    items.push({
      key: `p-${p.id}`,
      label: p.name,
      text: p.name,
      hint: isCommonProject(p) ? "共通のチャット" : "プロジェクト",
      icon: <ProjectMark project={p} />,
      // ボードを開いたもの（最近開いたもの・使い方の点数）
      recent: projectRecentRef(p.id),
      route: { name: "project", id: p.id, tab: "board" },
    });
  }
  return items;
}

const NONE: readonly PaletteItem[] = [];
