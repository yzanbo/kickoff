// 新しいチャットを作って最初の依頼を送る流れ（チャットのルートと、上の機能のボタン（タスクの「新しいチャットで始める」など）が同じものを通る）
import type { Chat } from "@shared/chat/types";
import type { NewWorktree } from "@shared/foundation/worktreeBase";
import { COMMON_WORKTREE_CHAT_REFUSAL, isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { Conflict } from "@/foundation/core/errors";
import type { Caller } from "@/foundation/core/http/caller";
import type { WorkplaceKit } from "@/foundation/core/workplace/kit";
import { requireWorktree } from "@/foundation/core/workplace/worktrees";
import { requireGroupOf } from "@/features/groups/core/index";
import type { StartChatInput } from "./input";
import type { ChatTaskLinker } from "./ports";
import { assertAutoCompactTokens } from "./autoCompact";
import { assertCreateRestrictions } from "./restrictions";
import type { ChatRunner } from "./run/runner";
import type { ChatStoreDeps } from "./stores";

/** 新しいチャットの入力（作業場所は、新しく作るワークツリーか、いまあるワークツリーのフォルダで受ける） */
export interface NewChatInput extends Omit<StartChatInput, "projectId" | "worktreePath"> {
  /** 新しく作るワークツリー（あれば、作ってそこで動かす。元を省いたら本体のいまのブランチから） */
  newWorktree?: NewWorktree;
  /** いまあるワークツリーのフォルダ（このプロジェクトのワークツリーか確かめる。本体を指せば本体で動かす） */
  worktreePath?: string;
  /** 作ったら最初の作業の前に直につなぐタスクの番号（つなぐのは登録した ChatTaskLinker。なければ断る） */
  taskNumber?: number;
}

/** 新しいチャットを作って最初の依頼を送り、作ったチャットを返す（caller を省いたときはローカル Mac 扱い） */
export type StartNewChat = (project: Project, input: NewChatInput, caller?: Caller) => Promise<Chat>;

/**
 * 確かめは、ワークツリーを作る前にすべて済ませる（作ってから断らない）。共通は Git で管理しないフォルダ（作業フォルダ .common-work）なので、
 * ワークツリーのチャットは作れない（ノートの親フォルダが Git の中でも作らせない）。新しいブランチのワークツリーは作る人が実行環境も整える（作れなければ 400）。
 * つなぐタスク（taskNumber）も作る前に確かめ、つなぐのは上の機能の beforeRun より先（上の機能がつながりを見て状態を移せるように）
 */
export function newChatStarter(d: {
  store: Pick<ChatStoreDeps, "groups">;
  runner: Pick<ChatRunner, "start" | "enterWorkplace" | "reservedFolders">;
  workplace: Pick<WorkplaceKit, "creator">;
  /** タスクにつなぐ関数（tasks が登録する。なければ null） */
  taskLinker: () => ChatTaskLinker | null;
}): StartNewChat {
  return async (project, { newWorktree, worktreePath, taskNumber, ...input }, caller) => {
    // 制限指定の検証はワークツリーを作る前に最先頭で済ませる（外部端末の 403 等で不要なワークツリーを作らない）
    assertCreateRestrictions(caller, project, input.provider ?? project.provider, input);
    assertAutoCompactTokens(input.provider ?? project.provider, input.options?.auto_compact_tokens);
    if (isCommonProject(project) && (newWorktree || worktreePath)) throw new Conflict(COMMON_WORKTREE_CHAT_REFUSAL);
    if (input.groupId !== undefined) requireGroupOf(d.store.groups, input.groupId, project.id);
    const linker = taskNumber === undefined ? null : d.taskLinker();
    if (taskNumber !== undefined && linker === null) throw new Conflict("このチャットはタスクにつなげません");
    if (linker !== null && taskNumber !== undefined) linker.check(project, taskNumber);
    const { beforeRun } = input;
    const linkFirst =
      linker !== null && taskNumber !== undefined
        ? (made: Chat, meta: { queued: boolean }) => {
            linker.link(project, taskNumber, made.id);
            beforeRun?.(made, meta);
          }
        : beforeRun;
    // ワークツリーは、あるかを確かめるより先に「使い始めている」と登録する（確かめたあとで消されたフォルダで始めないように）
    const startIn = (asked: string | undefined) =>
      d.runner.enterWorkplace(asked, async () => {
        const folder = await existingWorktree(project.repo_path, asked);
        // 片付けは、そこで作業中のチャットが終わるのを待ってから行うので、ここで始めると、その作業の変更ごと消える（移す先にできないのと同じ）
        if (d.runner.reservedFolders().has(folder)) throw new Conflict("このワークツリーは片付けを予約しているので、新しいチャットを始められません（ほかの作業場所を選んでください）");
        return d.runner.start({ ...input, projectId: project.id, worktreePath: folder, beforeRun: linkFirst });
      });
    if (!newWorktree) return startIn(worktreePath);
    // もうあるブランチの名前なら、いまあるワークツリーが返ることもあるので、作ったあとも同じ確かめを通す
    const made = await d.workplace.creator().createWorktree({ projectId: project.id, repoPath: project.repo_path }, newWorktree.branch, { base: newWorktree.base, fromDir: project.repo_path, onlyNew: false });
    return startIn(made.folder);
  };
}

/** チャットの作業場所（DB に入れる worktree_path）: フォルダの指定があればこのプロジェクトのワークツリーか確かめる（requireWorktree）。本体は空 */
async function existingWorktree(repo: string, worktreePath?: string): Promise<string> {
  const found = await requireWorktree(repo, worktreePath);
  return found && !found.main ? found.path : "";
}
