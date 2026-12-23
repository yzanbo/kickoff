// 利用者が画面からチャットの作業場所を移す: 移す前の確かめの中身と、
// 移す先の決め方（本体・いまあるワークツリー・新しいワークツリー）・変更を持っていく・移せないとき
import fs from "node:fs";
import type { Chat } from "@shared/chat/types";
import type { WorkplaceMoveBody, WorkplaceMoveCheck } from "@shared/workplaceMove/types";
import type { Project } from "@shared/projects/types";
import { isCommonProject } from "@shared/projects/kinds";
import { carryFiles, carryMissing, applyCarry, dropCarry, stashForCarry, type CarriedChanges } from "@/foundation/core/workplace/carry";
import type { WorkplaceKit } from "@/foundation/core/workplace/kit";
import { findWorktree, newWorktreeProblem, removeWorktree, worktreePathFor } from "@/foundation/core/workplace/worktrees";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { workdirOf } from "@/features/chat/core/index";
import { hasGitWorkplace } from "@/features/projects/core/index";
import type { WorkplaceMoveInput, WorkplaceMoveSteps } from "./move";
import type { RunningTerminal, RunningTerminalsPort } from "./target";

export interface WorkplaceUserMoveDeps {
  /** 片付けを予約したワークツリー（chat の作業の終わりの予約の reservedFolders） */
  reservedFolders: () => Set<string>;
  /** 作業場所で動いている内蔵ターミナル（terminal が登録した関数。なければ見ない） */
  terminals: () => RunningTerminalsPort | null;
  /** ワークツリーを作る人（作業場所の土台。worktrees が登録する） */
  workplace: Pick<WorkplaceKit, "creator">;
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
  const changes = missing || blocked ? [] : await carryFiles(dir).catch((): string[] => []);
  const terminals = runningTerminals(deps, dir, project.id);
  return { changes, terminals, reserved: [...deps.reservedFolders()], blocked, missing };
}

/**
 * 画面から移すときの、移す先と移す前後の手順を決める（確かめは移す関数 move の前に済ませる）。
 * 新しいワークツリーは、このチャットのいまの作業場所のいまのコミットから作る。持っていくのは新しいワークツリーのときだけ
 */
export async function planUserWorkplaceMove(
  deps: WorkplaceUserMoveDeps,
  chat: Chat,
  project: Project,
  body: WorkplaceMoveBody,
  reason: "user" | "ai" = "user",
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
  const worktreePath = await worktreePathFor(project.repo_path, branch);
  let carried: CarriedChanges | null = null;
  let created = false;
  // 持っていった変更を元の場所へ戻し、新しいワークツリーを消す。退避を消すのは戻せたときだけ（戻せなければ、変更があるのは退避だけになる）
  const rollback = async (): Promise<string | null> => {
    const leftover = carried ? await returnCarry(fromDir, carried) : null;
    if (created) await removeWorktree(project.repo_path, worktreePath, { force: true, deleteBranch: true }).catch(() => {});
    return leftover;
  };
  return {
    input: { worktreePath, reason },
    steps: {
      before: async () => {
        // いまの作業場所のいまのコミットから（その作業場所でのコミットも入る）。フォルダがなければ本体の HEAD から
        await deps.workplace.creator().createWorktree({ projectId: project.id, repoPath: project.repo_path }, branch, fromDir);
        created = true;
        if (!body.carry) return {};
        try {
          carried = await stashForCarry(fromDir);
          if (carried) await applyCarry(worktreePath, carried);
        } catch (e) {
          throw new Invalid(`コミットしていない変更を持っていけなかったので、作業場所を移しませんでした（${e instanceof Error ? e.message : String(e)}）`);
        }
        return carried ? { carried: true } : {};
      },
      after: async () => {
        if (carried) await dropCarry(fromDir, carried).catch(() => {});
      },
      undo: rollback,
    },
  };
}

/** 持っていった変更を元の場所へ戻し、退避を消す。戻せなければ（ほかのチャットが同じファイルを書き換えたなど）退避を残し、利用者に伝える文を返す */
async function returnCarry(dir: string, carried: CarriedChanges): Promise<string | null> {
  try {
    await applyCarry(dir, carried);
  } catch {
    const missing = await carryMissing(dir, carried).catch(() => null);
    return leftoverNote(carried.tag, missing ? [...missing.tracked, ...missing.untracked] : []);
  }
  await dropCarry(dir, carried).catch(() => {});
  return null;
}

/** 文に並べるファイルの数の上限（残りは数だけ） */
const LEFTOVER_LIST_MAX = 10;

/** 元の場所へ戻せなかった変更の知らせ */
function leftoverNote(tag: string, files: string[]): string {
  const rest = files.length - LEFTOVER_LIST_MAX;
  const names = files.length ? `戻らなかったファイル: ${files.slice(0, LEFTOVER_LIST_MAX).join("、")}${rest > 0 ? `（ほか ${rest} 件）` : ""}` : "";
  return `持っていこうとしたコミットしていない変更を、元の場所へ戻せませんでした。変更は消さずに、履歴の退避「${tag}」に残してあります。${names}`;
}

