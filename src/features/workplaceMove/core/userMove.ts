// 利用者が画面からチャットの作業場所を移す: 移す前の確かめの中身と、
// 移す先の決め方（本体・いまあるワークツリー・新しいワークツリー）・変更を持っていく・移せないとき
import fs from "node:fs";
import type { Chat } from "@shared/chat/types";
import type { WorktreeBase } from "@shared/foundation/worktreeBase";
import type { WorkplaceMoveBody, WorkplaceMoveCheck } from "@shared/workplaceMove/types";
import type { Project } from "@shared/projects/types";
import { isCommonProject } from "@shared/projects/kinds";
import { carryChanges, carryRefusal } from "@/foundation/core/workplace/carry";
import { findWorktree, newWorktreeProblem, worktreePathFor } from "@/foundation/core/workplace/worktrees";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { workdirOf } from "@/features/chat/core/index";
import { hasGitWorkplace } from "@/features/projects/core/index";
import type { WorkplaceMoveSteps } from "./move";
import type { WorkplaceMoveInput } from "./moveChats";
import { makeSteps, type MakeDeps } from "./reserved/run";
import type { RunningTerminal } from "./target";

export interface WorkplaceUserMoveDeps extends MakeDeps {
  /** 片付けを予約したワークツリー（chat の作業の終わりの予約の reservedFolders） */
  reservedFolders: () => Set<string>;
}

/** 共通のチャットを移せない理由（作業フォルダが Git のリポジトリの中にあっても、そのリポジトリのワークツリーは共通のものではない） */
const COMMON_BLOCKED = "共通のチャットは Git で管理しないフォルダで動くので、作業場所（ワークツリー）を移せません。ワークツリーで作業したいときは、プロジェクトへ移してください";

/** 移せない理由（共通のチャット・実行環境を整えるチャット・Git の作業場所を持たないプロジェクト。移せれば null。持つかは hasGitWorkplace で、ワークツリーの一覧と同じ答え） */
export async function workplaceMoveBlocked(chat: Chat, project: Project): Promise<string | null> {
  if (isCommonProject(project)) return COMMON_BLOCKED;
  if (chat.untracked_only) return "実行環境を整えるチャットは、そのワークツリーのためのものなので作業場所を移せません";
  if (!(await hasGitWorkplace(project))) return "Git で管理していないプロジェクトにはワークツリーがないので、作業場所を移せません";
  return null;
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

/**
 * 画面から移すときの、移す先と移す前後の手順を決める（確かめは移す関数 move の前に済ませる）。
 * 新しいワークツリーは選んだ元（base。作る直前に読む）から作り、元を省いたらこのチャットのいまの作業場所のブランチから作る。持っていくのは新しいワークツリーのときだけ。作る・持っていく・元に戻す手順は reserved/run.ts
 */
export async function planUserWorkplaceMove(
  deps: WorkplaceUserMoveDeps,
  chat: Chat,
  project: Project,
  body: WorkplaceMoveBody,
  { reason = "user", base = () => body.new_worktree_base ?? null }: { reason?: "user" | "ai"; base?: () => WorktreeBase | null } = {},
): Promise<{ input: WorkplaceMoveInput; steps?: WorkplaceMoveSteps }> {
  // 共通にはワークツリーを作らせない（チャットを作るときの 409 と同じ扱い）
  if (isCommonProject(project)) throw new Conflict(COMMON_BLOCKED);
  const blocked = await workplaceMoveBlocked(chat, project);
  if (blocked) throw new Invalid(blocked);
  const fromDir = workdirOf(chat, project);
  const fromExists = fs.existsSync(fromDir);
  const branch = body.new_worktree_branch?.trim();
  if (body.carry && !branch) throw new Invalid("コミットしていない変更を持っていけるのは、新しいワークツリーへ移すときだけです（いまある作業場所の変更とぶつかりうるため）");
  if (body.carry && !fromExists) throw new Invalid("元の作業場所のフォルダがないので、変更は持っていけません");

  if (!branch) {
    const target = body.worktree_path === null ? null : await findWorktree(project.repo_path, body.worktree_path);
    if (target === undefined) throw new Invalid("このプロジェクトのワークツリーではありません");
    if (target?.prunable || (target && !fs.existsSync(target.path))) throw new NotFound("移す先のワークツリーのフォルダが見つかりません");
    const worktreePath = target && !target.main ? target.path : null;
    if (worktreePath === chat.worktree_path) throw new Invalid("いまと同じ作業場所です");
    if (worktreePath && deps.reservedFolders().has(worktreePath)) throw new Invalid("このワークツリーは片付けを予約しているので、移す先にできません（片付けが済むと、そこのチャットは本体に戻ります）");
    return { input: { worktreePath, reason } };
  }

  const problem = await newWorktreeProblem(project.repo_path, branch);
  if (problem) throw new Invalid(problem);
  const refusal = body.carry ? await carryRefusal(fromDir) : null;
  if (refusal) throw new Invalid(refusal);
  const worktreePath = await worktreePathFor(project.repo_path, branch);
  return {
    input: { worktreePath, reason },
    steps: makeSteps(deps, { chat, project, branch, folder: worktreePath, base, onlyNew: true, fromDir, carry: body.carry === true }),
  };
}
