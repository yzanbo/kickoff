import "./ProjectGroupChip.css";
import type { Project } from "@shared/projects/types";
import { groupOf } from "@shared/projects/groups";
import { cx } from "@/foundation/ui/lib/cx";
import { useProjectGroups } from "./store";

/** プロジェクトが入っているグループの名前の小さなバッジ（見出しのない所で、どのグループかを示す。入っていなければ何も出さない） */
export function ProjectGroupChip({ project, className }: { project: Pick<Project, "group_id">; className?: string }) {
  const group = groupOf(project, useProjectGroups().layout);
  if (!group) return null;
  return (
    <span className={cx("project-group-chip tag", className)} data-look="outline" title={`プロジェクトのグループ: ${group.name}`}>
      {group.name}
    </span>
  );
}
