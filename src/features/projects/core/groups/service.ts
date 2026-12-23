// プロジェクトのグループの手順（作る・名前を変える・並べ替える・消す）。HTTP を知らない（ルートは routes.ts）
import type { DatabaseSync } from "node:sqlite";
import { applySlotOrder, type ProjectGroup, type ProjectGroupLayout } from "@shared/projects/groups";
import type { Project } from "@shared/projects/types";
import type { Bus } from "@/foundation/core/bus";
import { writeAndNotify } from "@/foundation/core/db/writeAndNotify";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import type { ProjectStore } from "@/features/projects/core/db/projects";
import type { ProjectGroupStore } from "./store";

/** 消すグループに入っているプロジェクト（並び順。live はアーカイブしたものも含み、trashed はゴミ箱のもの） */
export interface GroupMembers {
  live: number[];
  trashed: number[];
}

/** グループを消す前にする上の機能の処理（snippets が登録: 定型文の範囲の付け替え） */
export interface GroupRemovalStep<T> {
  /** 画面から届く選択のキー */
  key: string;
  /** 届いた値を読む（形が違えば投げる = 400） */
  parse(value: unknown): T;
  /** グループを消すのと同じトランザクションの中で呼ぶ（同期だけ。投げればグループも消えない）。value は、届かなければ null */
  run(group: ProjectGroup, members: GroupMembers, value: T | null): void;
}

/** 手順が使うもの */
export interface ProjectGroupsCtx {
  db: DatabaseSync;
  bus: Bus;
  groups: ProjectGroupStore;
  projects: Pick<ProjectStore, "list" | "trashed">;
  /** 消す前にする処理（登録した順に流す） */
  removals: readonly GroupRemovalStep<unknown>[];
  /** プロジェクトの所属だけを変える（プロジェクトの手順 moveProjectToGroup） */
  moveProject(projectId: number, groupId: number | null): void;
}

export const PROJECT_GROUP_NOT_FOUND = "プロジェクトのグループが見つかりません";

/** 所属にしてよいか確かめる（省く・null は No Project Group。もうないグループなら 404） */
export function requireProjectGroup(groups: ProjectGroupStore, id: number | null | undefined): void {
  if (id != null && !groups.get(id)) throw new NotFound(PROJECT_GROUP_NOT_FOUND);
}

/** グループの一覧と位置を知らせる */
const publishLayout = (ctx: ProjectGroupsCtx) => ctx.bus.publish({ type: "project_groups", layout: ctx.groups.layout() });

/** まとめて書き、最後にグループの一覧と位置を 1 回だけ知らせる */
function writeGroups<T>(ctx: ProjectGroupsCtx, fn: () => T): T {
  return writeAndNotify(ctx, () => {
    const result = fn();
    publishLayout(ctx);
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
  return writeAndNotify(ctx, () => {
    const group = ctx.groups.create(name);
    // 入れるプロジェクトより先に知らせる（画面がまだ知らないグループの所属は、No Project Group として見せるため）
    publishLayout(ctx);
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

/**
 * 消す。登録された処理 → 中のプロジェクトを外す → グループを消す、を 1 つのトランザクションで行い、確定してから知らせる。
 * ゴミ箱のプロジェクトは外部キーの決まり（SET NULL）で外れる（消したものとして見せているので、ここで変えて知らせると一覧に現れてしまう）
 */
export function deleteProjectGroup(ctx: ProjectGroupsCtx, group: ProjectGroup, choices: Record<string, unknown>): void {
  const unknownKey = Object.keys(choices).find((key) => !ctx.removals.some((step) => step.key === key));
  if (unknownKey !== undefined) throw new Invalid(`グループを消すときの選択「${unknownKey}」は使えません`);
  const steps = ctx.removals.map((step) => ({ step, value: Object.hasOwn(choices, step.key) ? step.parse(choices[step.key]) : null }));
  writeGroups(ctx, () => {
    const idsIn = (projects: Project[]) => projects.filter((p) => p.group_id === group.id).map((p) => p.id);
    const members: GroupMembers = { live: idsIn(ctx.projects.list()), trashed: idsIn(ctx.projects.trashed()) };
    for (const { step, value } of steps) step.run(group, members, value);
    for (const id of members.live) ctx.moveProject(id, null);
    ctx.groups.delete(group.id);
  });
}
