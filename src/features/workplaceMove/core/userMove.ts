// 作業場所を移すときの確かめ（利用者の予約と AI の予約で同じ）: 移せないとき・移す先（本体・いまあるワークツリー）・変更を持っていけるか・画面に出す移す前の様子
import fs from "node:fs";
import type { Chat } from "@shared/chat/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { WorkplaceMoveCheck } from "@shared/workplaceMove/types";
import type { Project } from "@shared/projects/types";
import { isCommonProject } from "@shared/projects/kinds";
import { carryChanges, carryRefusal } from "@/foundation/core/workplace/carry";
import { unfinishedProblem } from "@/foundation/core/workplace/cutOff";
import { findWorktree } from "@/foundation/core/workplace/worktrees";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { workdirOf } from "@/features/chat/core/index";
import { hasGitWorkplace } from "@/features/projects/core/index";
import type { MakeDeps } from "./reserved/run";
import type { RunningTerminal } from "./target";

export interface WorkplaceUserMoveDeps extends MakeDeps {
  /** 片付けを予約したワークツリー（chat の作業の終わりの予約の reservedFolders） */
  reservedFolders: () => Set<string>;
}

/** 共通のチャットを移せない理由（作業フォルダが Git のリポジトリの中にあっても、そのリポジトリのワークツリーは共通のものではない） */
const COMMON_BLOCKED = "共通のチャットは Git で管理しないフォルダで動くので、作業場所（ワークツリー）を移せません。ワークツリーで作業したいときは、プロジェクトへ移してください";

/** 移せない理由（共通のチャット・実行環境を整えるチャット・Git の作業場所を持たないプロジェクト。移せれば null。持つかは hasGitWorkplace で、ワークツリーの一覧と同じ答え） */
export async function workplaceMoveBlocked(chat: Pick<Chat, "untracked_only">, project: Project): Promise<string | null> {
  if (isCommonProject(project)) return COMMON_BLOCKED;
  if (chat.untracked_only) return "実行環境を整えるチャットは、そのワークツリーのためのものなので作業場所を移せません";
  if (!(await hasGitWorkplace(project))) return "Git で管理していないプロジェクトにはワークツリーがないので、作業場所を移せません";
  return null;
}

/** 移せないときに投げる例外（移せれば null。chat が null なら新しいチャット） */
export async function workplaceMoveRefusal(chat: Chat | null, project: Project): Promise<Conflict | Invalid | null> {
  // 共通にはワークツリーを作らせない（チャットを作るときの 409 と同じ扱い）
  if (isCommonProject(project)) return new Conflict(COMMON_BLOCKED);
  const blocked = await workplaceMoveBlocked(chat ?? { untracked_only: false }, project);
  return blocked === null ? null : new Invalid(blocked);
}

export const CARRY_ONLY_NEW = "コミットしていない変更を持っていけるのは、新しいワークツリーへ移すときだけです（いまある作業場所の変更とぶつかりうるため）";

/** 移す先にするいまある作業場所（本体なら null。もうない・片付けを予約している・途中で止まって欠けたファイルがあるなら投げる） */
export async function existingPlace(deps: Pick<WorkplaceUserMoveDeps, "reservedFolders">, project: Pick<Project, "repo_path">, folder: string | null): Promise<GitWorktree | null> {
  const target = folder === null ? null : await findWorktree(project.repo_path, folder);
  if (target === undefined) throw new Invalid("このプロジェクトのワークツリーではありません");
  if (target?.prunable || (target && !fs.existsSync(target.path))) throw new NotFound("移す先のワークツリーのフォルダが見つかりません");
  if (!target || target.main) return null;
  if (deps.reservedFolders().has(target.path)) throw new Invalid("このワークツリーは片付けを予約しているので、移す先にできません（片付けが済むと、そこのチャットは本体に戻ります）");
  const problem = await unfinishedProblem(project.repo_path, target);
  if (problem) throw new Invalid(problem);
  return target;
}

/** いまと違う、移す先にするいまある作業場所（本体なら null。いまと同じなら投げる。chat が null なら新しいチャット） */
export async function otherPlace(deps: Pick<WorkplaceUserMoveDeps, "reservedFolders">, project: Pick<Project, "repo_path">, chat: Pick<Chat, "worktree_path"> | null, folder: string | null): Promise<GitWorktree | null> {
  const place = await existingPlace(deps, project, folder);
  if (chat && (place?.path ?? null) === chat.worktree_path) throw new Invalid("いまと同じ作業場所です");
  return place;
}

/** コミットしていない変更を持っていけなければ投げる（dir = 元の作業フォルダ） */
export async function requireCarriable(dir: string): Promise<void> {
  const refusal = fs.existsSync(dir) ? await carryRefusal(dir) : "元の作業場所のフォルダがないので、変更は持っていけません";
  if (refusal) throw new Invalid(refusal);
}

/** 元の作業場所で動いている内蔵ターミナル（名前とコマンド） */
export function runningTerminals(deps: Pick<WorkplaceUserMoveDeps, "terminals">, dir: string, projectId: number): RunningTerminal[] {
  return deps.terminals()?.in(dir, projectId) ?? [];
}

/** 移す前の確かめの中身: 元の作業場所に残るコミットしていない変更・そこで動いているターミナル・移す先にできないワークツリー */
export async function workplaceMoveCheck(deps: WorkplaceUserMoveDeps, chat: Chat, project: Project): Promise<WorkplaceMoveCheck> {
  const dir = workdirOf(chat, project);
  const missing = !fs.existsSync(dir);
  const blocked = await workplaceMoveBlocked(chat, project);
  const none = { files: [], submodules: [] };
  const { files: changes, submodules } = missing || blocked ? none : await carryChanges(dir).catch(() => none);
  const terminals = runningTerminals(deps, dir, project.id);
  return { changes, submodules, terminals, reserved: [...deps.reservedFolders()], blocked, missing };
}

