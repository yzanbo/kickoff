// 利用者が画面からチャットの作業場所を移す: 移す前の確かめの中身と、
// 移す先の決め方（本体・いまあるワークツリー・新しいワークツリー）・変更を持っていく・移せないとき
import fs from "node:fs";
import type { Chat } from "@shared/chat/types";
import type { WorktreeBase } from "@shared/foundation/worktreeBase";
import type { WorkplaceMoveBody, WorkplaceMoveCheck } from "@shared/workplaceMove/types";
import type { Project } from "@shared/projects/types";
import { isCommonProject } from "@shared/projects/kinds";
import { fileNames } from "@shared/foundation/fileNames";
import { pathsOverlap, applyCarry, carriedFiles, carryChanges, carryMissing, carryRefusal, stagedNames, unresolvedFiles, type CarriedChanges } from "@/foundation/core/workplace/carry";
import { dropStash } from "@/foundation/core/workplace/stashes";
import { applyCarryTo } from "@/foundation/core/workplace/carryApply";
import { keepCarryBackup } from "@/foundation/core/workplace/carryBackup";
import { git } from "@/foundation/core/workplace/git";
import { HalfStashed, restoreStashed, stashForCarry, type StashedChanges } from "@/foundation/core/workplace/carryStash";
import type { WorkplaceKit } from "@/foundation/core/workplace/kit";
import { findWorktree, newWorktreeProblem, worktreePathFor } from "@/foundation/core/workplace/worktrees";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { workdirOf } from "@/features/chat/core/index";
import { hasGitWorkplace } from "@/features/projects/core/index";
import { carryLabel, carryRecord } from "./carry";
import { madeWorktree, type MadeWorktree, type MadeWorktreeDeps } from "./madeWorktree";
import type { WorkplaceMoveSteps } from "./move";
import type { WorkplaceMoveInput } from "./moveChats";
import type { RunningTerminal } from "./target";

export interface WorkplaceUserMoveDeps extends MadeWorktreeDeps {
  /** 片付けを予約したワークツリー（chat の作業の終わりの予約の reservedFolders） */
  reservedFolders: () => Set<string>;
  /** ワークツリーを作る人（作業場所の土台。worktrees が登録する） */
  workplace: Pick<WorkplaceKit, "creator">;
  /** いまの時刻（控えを消す時を数える） */
  now: () => number;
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
 * 新しいワークツリーは選んだ元（base。作る直前に読む）から作り、元を省いたらこのチャットのいまの作業場所のブランチから作る。持っていくのは新しいワークツリーのときだけ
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
  let carried: StashedChanges | null = null;
  /** 退避に入れる途中で失敗し、元の場所へ戻しきれなかった変更の知らせ */
  let stranded: string | null = null;
  let made: MadeWorktree | null = null;
  /** そのままでは入らなかったので、退避も一覧に残す */
  let keep = false;
  // 持っていった変更を元の場所へ戻し、新しいワークツリーを消す。退避を消すのは戻せたときだけ（戻せなければ、変更があるのは退避だけになる）
  const rollback = async (): Promise<string | null> => {
    const leftover = carried ? await returnCarry(fromDir, carried) : stranded;
    const kept = made ? await made.discard() : null;
    return [leftover, kept].filter((note) => note !== null).join("。") || null;
  };
  return {
    input: { worktreePath, reason },
    steps: {
      before: async () => {
        await deps.workplace.creator().createWorktree({ projectId: project.id, repoPath: project.repo_path }, branch, { base: base(), fromDir, onlyNew: true });
        // 新しく作ったときだけ来る（ほかが同じ名前で作ったものを、巻き戻しで消さない）
        made = madeWorktree(deps, project, worktreePath, branch);
        await made.mark();
        if (!body.carry) return {};
        try {
          // ワークツリーを作る間に、マージが始まった・範囲の外でステージされたこともある
          const late = await carryRefusal(fromDir);
          if (late) throw new Invalid(late);
          const { submodules } = await carryChanges(fromDir);
          carried = await stashForCarry(fromDir, carryLabel(chat, branch));
          if (!carried) return {};
          // ぶつかっても移す（移した先で直す）。違う元を選べるので、同じ行がもう変わっていることがある
          const outcome = await applyCarryTo(worktreePath, carried).finally(() => made?.mark());
          const carry = await carryRecord(worktreePath, outcome, carried.sha);
          keep = carry !== null;
          return { carried: true, carry, submodulesLeft: submodules, copiesLeft: carried.left };
        } catch (e) {
          if (e instanceof HalfStashed) stranded = leftoverNote(e.carried.tag, e.files);
          throw new Invalid(`コミットしていない変更を持っていけなかったので、作業場所を移しませんでした（${e instanceof Error ? e.message : String(e)}）`);
        }
      },
      after: async () => {
        if (!carried) return;
        // そのまま入ったときも控える（入らなかった変更を見落としても、しばらくは取り戻せるように）
        await keepCarryBackup(project.repo_path, carried.sha, deps.now());
        if (!keep) await dropStash(fromDir, carried.sha).catch(() => {});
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
    await restoreRest(dir, carried).catch(() => {});
    // 待つ間に元の場所でコミットが進んでいると、ぶつかった印つきで入る（消えたのではないので、分けて伝える）
    const unresolved = await unresolvedFiles(dir).catch((): string[] => []);
    const missing = await carryMissing(dir, carried).catch(() => null);
    const files = missing ? [...missing.tracked, ...missing.untracked].filter((file) => !unresolved.includes(file)) : [];
    // 元の場所から外せていなかった新しいファイルがあると、もうあるので失敗と返る。どれもその中身であるなら、戻せている
    if (!missing || files.length + unresolved.length > 0) return leftoverNote(carried.tag, files, unresolved);
  }
  await dropStash(dir, carried.sha).catch(() => {});
  return null;
}

/**
 * 全部を断られたとき（待つ間にほかのチャットが 1 つのファイルを書き換えた・関係のないファイルをステージしたなど）、戻せるものだけを戻す。
 * ほかの誰かが、持っていったのと同じファイルをステージしていれば、その中身を捨てることになるので触らない
 */
async function restoreRest(dir: string, carried: CarriedChanges): Promise<void> {
  const staged = await stagedNames(git(dir), "HEAD");
  const ours = staged.length > 0 ? await carriedFiles(dir, carried) : [];
  if (!pathsOverlap(staged, ours)) await restoreStashed(dir, carried, { keepStaged: staged.length > 0 });
}

/** 元の場所へ戻せなかった変更の知らせ */
function leftoverNote(tag: string, files: string[], unresolved: string[] = []): string {
  const names = [
    ...(files.length ? [`戻らなかったファイル: ${fileNames(files)}`] : []),
    ...(unresolved.length ? [`元の場所でぶつかったまま残っているファイル: ${fileNames(unresolved)}（中身を直し、変更の画面で解決済みにしてください）`] : []),
  ];
  return `持っていこうとしたコミットしていない変更を、元の場所へ戻せませんでした。変更は消さずに、履歴の退避「${tag}」に残してあります。${names.join("。")}`;
}

