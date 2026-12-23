// プロジェクトのグループの手順（作る・名前を変える・並べ替える）。HTTP を知らない（ルートは routes.ts）
import type { DatabaseSync } from "node:sqlite";
import { applySlotOrder, type ProjectGroup, type ProjectGroupLayout } from "@shared/projects/groups";
import type { Bus } from "@/foundation/core/bus";
import { writeAndNotify } from "@/foundation/core/db/writeAndNotify";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import type { ProjectGroupStore } from "./store";

/** 手順が使うもの */
export interface ProjectGroupsCtx {
  db: DatabaseSync;
  bus: Bus;
  groups: ProjectGroupStore;
  /** プロジェクトの所属だけを変える（プロジェクトの手順 moveProjectToGroup） */
  moveProject(projectId: number, groupId: number | null): void;
}

export const PROJECT_GROUP_NOT_FOUND = "プロジェクトのグループが見つかりません";

/** 所属にしてよいか確かめる（省く・null は No Project Group。もうないグループなら 404） */
export function requireProjectGroup(groups: ProjectGroupStore, id: number | null | undefined): void {
  if (id != null && !groups.get(id)) throw new NotFound(PROJECT_GROUP_NOT_FOUND);
}

/** まとめて書き、最後にグループの一覧と位置を 1 回だけ知らせる */
function writeGroups<T>(ctx: ProjectGroupsCtx, fn: () => T): T {
  return writeAndNotify(ctx, () => {
    const result = fn();
    ctx.bus.publish({ type: "project_groups", layout: ctx.groups.layout() });
    return result;
  });
}

function requireFreeName(ctx: ProjectGroupsCtx, name: string, except?: number): void {
  const same = ctx.groups.byName(name);
  if (same && same.id !== except) throw new Conflict(`プロジェクトのグループ「${name}」はもうあります`);
}

/** 作る。projectId があれば、そのプロジェクトをすぐ入れる（入れられなければ、グループも作らない） */
export function createProjectGroup(ctx: ProjectGroupsCtx, name: string, projectId?: number): ProjectGroup {
  requireFreeName(ctx, name);
  return writeGroups(ctx, () => {
    const group = ctx.groups.create(name);
    if (projectId !== undefined) ctx.moveProject(projectId, group.id);
    return group;
  });
}

export function renameProjectGroup(ctx: ProjectGroupsCtx, group: ProjectGroup, name: string): ProjectGroup {
  requireFreeName(ctx, name, group.id);
  return writeGroups(ctx, () => ctx.groups.rename(group.id, name));
}

/** 見出しを order の順に並べ直す（決まりは applySlotOrder） */
export function reorderProjectGroups(ctx: ProjectGroupsCtx, order: readonly (number | null)[]): ProjectGroupLayout {
  const next = applySlotOrder(ctx.groups.layout(), order);
  if (!next) throw new Invalid("並び順には No Project Group をちょうど 1 つ入れてください");
  return writeGroups(ctx, () => {
    ctx.groups.writeLayout(next);
    return ctx.groups.layout();
  });
}
