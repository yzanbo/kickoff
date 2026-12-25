// 新しいワークツリーを作り、変更を持っていき、移せなければ元に戻す手順（移す関数 move に渡す。利用者が移すときも、AI の予約も同じ）。
// 作りかけのものは work に覚え、進むたびに save で控える（行に保存すれば、途中でアプリが終了しても片付けられる）
import fs from "node:fs";
import { errorMessage } from "@shared/foundation/errors";
import type { WorktreeBase } from "@shared/foundation/worktreeBase";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { Invalid } from "@/foundation/core/errors";
import { carryChanges, carryRefusal } from "@/foundation/core/workplace/carry";
import { applyCarryTo } from "@/foundation/core/workplace/carryApply";
import { keepCarryBackup } from "@/foundation/core/workplace/carryBackup";
import { stashForCarry, type StashedChanges } from "@/foundation/core/workplace/carryStash";
import { dropStash } from "@/foundation/core/workplace/stashes";
import { carryLabel, carryRecord } from "@/features/workplaceMove/core/carry";
import type { WorkplaceMoveSteps } from "@/features/workplaceMove/core/move";
import type { WorkplaceMoveInput } from "@/features/workplaceMove/core/moveChats";
import { cleanupWork, leaveWork, type CleanupDeps } from "./cleanup";
import { stateMark, type MoveWork } from "./work";

export interface MakeDeps extends CleanupDeps {
  /** いまの時刻（控えを消す時を数える） */
  now: () => number;
}

/** 作るワークツリー */
export interface MakePlan {
  chat: Pick<Chat, "id" | "title">;
  project: Pick<Project, "id" | "repo_path">;
  branch: string;
  /** 作業するフォルダ（worktreePathFor） */
  folder: string;
  /** 元（作る直前に読む。待つ間に、元のブランチの名前が変わることがある） */
  base: () => WorktreeBase | null;
  /** 新しいブランチだけを作る（もうあるブランチ・ワークツリーは使わずに断る） */
  onlyNew: boolean;
  /** 元の作業フォルダ */
  fromDir: string;
  /** コミットしていない変更も持っていく */
  carry: boolean;
}

export interface MakeHooks {
  /** 途中で止める合図 */
  signal?: AbortSignal;
  /** いまの work を控える（null = 何も作らなかった・片付け終えた） */
  save?(work: MoveWork | null): void;
  /** 片付けずに抜けるか（アプリの終了。作りかけは、次の起動で人が答えたときに片付ける） */
  leave?(): boolean;
}

export function makeSteps(deps: MakeDeps, plan: MakePlan, { signal, save, leave }: MakeHooks = {}): Required<Pick<WorkplaceMoveSteps, "before" | "after" | "undo">> {
  const { project, branch, folder, fromDir } = plan;
  let work: MoveWork | null = null;
  let carried: StashedChanges | null = null;
  /** そのままでは入らなかったので、退避も一覧に残す */
  let keep = false;
  const put = (next: MoveWork | null) => {
    work = next;
    save?.(next);
  };
  const patch = (change: Partial<MoveWork>) => {
    if (work) put({ ...work, ...change });
  };

  const bring = async (): Promise<Partial<WorkplaceMoveInput>> => {
    // ワークツリーを作る間に、元の作業場所ごと消えることもある（持っていくものがないので、移すのは止めない）
    if (!fs.existsSync(fromDir)) return { carrySkipped: "missing" };
    // ワークツリーを作る間に、マージが始まった・範囲の外でステージされたこともある
    const late = await carryRefusal(fromDir);
    if (late) throw new Invalid(late);
    const { files, submodules } = await carryChanges(fromDir);
    carried = await stashForCarry(fromDir, carryLabel(plan.chat, branch), ({ tag, deleted }) => patch({ carry: { dir: fromDir, tag, deleted } }));
    if (!carried) return {};
    // ぶつかっても移す（移した先で直す）。違う元を選べるので、同じ行がもう変わっていることがある
    const outcome = await applyCarryTo(folder, carried).finally(async () => patch({ mark: await stateMark(folder) }));
    const carry = await carryRecord(folder, outcome, carried.sha);
    keep = carry !== null;
    return { carried: true, carriedFiles: files, carry, submodulesLeft: submodules, copiesLeft: carried.left };
  };

  return {
    before: async () => {
      const { how } = await deps.workplace
        .creator()
        .createWorktree({ projectId: project.id, repoPath: project.repo_path }, branch, { base: plan.base(), fromDir, onlyNew: plan.onlyNew }, { signal, onMaking: (made) => put(made && { branch, folder, ...made, ready: false, mark: null, carry: null }) });
      if (how === "reused") put({ branch, folder, how, sha: null, ready: true, mark: null, carry: null });
      else patch({ ready: true, mark: await stateMark(folder) });
      signal?.throwIfAborted();
      if (!plan.carry) return {};
      const input = await bring().catch((e: unknown) => {
        throw new Invalid(`コミットしていない変更を持っていけなかったので、作業場所を移しませんでした（${errorMessage(e)}）`);
      });
      signal?.throwIfAborted();
      return input;
    },
    after: async () => {
      if (!carried) return;
      // そのまま入ったときも控える（入らなかった変更を見落としても、しばらくは取り戻せるように）
      await keepCarryBackup(project.repo_path, carried.sha, deps.now());
      if (!keep) await dropStash(fromDir, carried.sha).catch(() => {});
    },
    undo: async () => {
      if (work === null || leave?.()) return null;
      const { note, done } = await cleanupWork(deps, project, work, plan.chat.id);
      if (done) put(null);
      // 控える先がなければ、もう一度片付ける機会がない
      else if (!save) return [note, await leaveWork(project.repo_path, work)].filter(Boolean).join("。");
      return note;
    },
  };
}
