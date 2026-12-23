// プロジェクトのグループでの絞り込みの計算（純粋。保存と操作は useProjectGroupFilter）
import { groupOf, type ProjectGroupLayout } from "@shared/projects/groups";
import type { Project } from "@shared/projects/types";

/** 絞り込みで選ぶもの（グループの ID。null は No Project Group） */
export type GroupFilterId = number | null;

/** 保存した絞り込み（形が合わなければ undefined = 初めの値） */
export const parseGroupFilter = (value: unknown): GroupFilterId[] | undefined =>
  Array.isArray(value) && value.every((id): id is GroupFilterId => id === null || Number.isInteger(id)) ? value : undefined;

/** 覚えた絞り込みのうち、いま選べるもの（もうないグループは無いものとして扱う。グループが 1 つもなければ絞り込まない） */
export const liveGroupFilter = (stored: readonly GroupFilterId[], layout: ProjectGroupLayout): GroupFilterId[] =>
  stored.filter((id) => (id === null ? layout.groups.length > 0 : layout.groups.some((g) => g.id === id)));

/** 絞り込みに合うか（選んだグループのどれかに入っていれば合う。何も選んでいなければ、すべて合う） */
export const matchesGroupFilter = (project: Pick<Project, "group_id">, selected: readonly GroupFilterId[], layout: ProjectGroupLayout): boolean =>
  selected.length === 0 || selected.includes(groupOf(project, layout)?.id ?? null);
