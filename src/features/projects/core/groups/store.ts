import type { DatabaseSync } from "node:sqlite";
import type { ProjectGroup, ProjectGroupLayout } from "@shared/projects/groups";
import { projectGroupLayoutTable, projectGroupsTable } from "./schema";

export type ProjectGroupStore = ReturnType<typeof createProjectGroupStore>;

/** project_group_layout のただ 1 つの行 */
const LAYOUT_ID = 1;

/**
 * プロジェクトのグループ（project_groups と project_group_layout の表）。書くたびには知らせない（並べ替えで途中の並びが見えるため。
 * 手順 service.ts が、書き終えてから一覧と位置をまとめて 1 回だけ知らせる）
 */
export function createProjectGroupStore(db: DatabaseSync) {
  const rows = projectGroupsTable.on(db);
  const layoutRow = projectGroupLayoutTable.on(db);
  const ungroupedPosition = () => layoutRow.get(LAYOUT_ID)?.ungrouped_position ?? null;
  return {
    get: (id: number): ProjectGroup | undefined => rows.get(id),
    byName: (name: string): ProjectGroup | undefined => rows.one("name = ?", [name]),
    layout: (): ProjectGroupLayout => ({ groups: rows.list(), ungrouped_position: ungroupedPosition() }),
    /** 画面が覚えていたタグの並び順を、まだ受け取っていないか */
    tagOrderPending: (): boolean => layoutRow.get(LAYOUT_ID)?.tag_order_pending ?? false,
    /** 作る（No Project Group を途中に置いていても、その後ろのいちばん最後） */
    create: (name: string): ProjectGroup => rows.insert({ name, position: Math.max(0, ungroupedPosition() ?? 0, ...rows.list().map((g) => g.position)) + 1 }),
    rename: (id: number, name: string): ProjectGroup => rows.update(id, { name }),
    /** 消す。最後の 1 つなら、No Project Group の位置も「いつも最後」に戻す（残すと、次に作ったグループがその後ろに入る） */
    delete(id: number): void {
      rows.remove(id);
      if (rows.list().length === 0) layoutRow.update(LAYOUT_ID, { ungrouped_position: null });
    },
    /** 並びを書く（利用者が並べたので、画面が覚えていたタグの並び順はもう受け取らない） */
    writeLayout(layout: ProjectGroupLayout): void {
      for (const group of layout.groups) rows.update(group.id, { position: group.position });
      layoutRow.update(LAYOUT_ID, { ungrouped_position: layout.ungrouped_position, tag_order_pending: false });
    },
  };
}
