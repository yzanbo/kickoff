// 新しいチャットを作って最初の依頼を送る流れ（チャットのルートと、上の機能のボタン（タスクの「新しいチャットで始める」など）が同じものを通る）
import type { Chat } from "@shared/chat/types";
import type { NewWorktree } from "@shared/foundation/worktreeBase";
import { COMMON_WORKTREE_CHAT_REFUSAL, isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { Conflict } from "@/foundation/core/errors";
import type { Caller } from "@/foundation/core/http/caller";
import { unfinishedProblem } from "@/foundation/core/workplace/cutOff";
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
  /** 新しく作るワークツリー（あれば、チャットを先に作り、用意ができてから送る。元を省いたら、ブランチがあれば取り出し、なければ本体のいまのブランチから） */
  newWorktree?: NewWorktree;
  /** 新しいチャットの画面から送った（用意の間に取りやめたら、文と選んだ内容を画面へ戻す） */
  fromDraft?: boolean;
  /** いまあるワークツリーのフォルダ（このプロジェクトのワークツリーか確かめる。本体を指せば本体で動かす） */
  worktreePath?: string;
  /** 作ったら最初の作業の前に直につなぐタスクの番号（つなぐのは登録した ChatTaskLinker。なければ断る） */
  taskNumber?: number;
}

/** 新しいチャットを作って最初の依頼を送り、作ったチャットを返す（caller を省いたときはローカル Mac 扱い） */
export type StartNewChat = (project: Project, input: NewChatInput, caller?: Caller) => Promise<Chat>;

/**
 * 確かめは、チャットを作る前にすべて済ませる（作ってから断らない）。共通は Git で管理しないフォルダ（作業フォルダ .common-work）なので、
 * ワークツリーのチャットは作れない（ノートの親フォルダが Git の中でも作らせない）。新しいワークツリーは待たずに予約し、
 * 作れなければチャットに理由を出す（もうあるブランチのワークツリーがあれば、それを使ってすぐ始める）。つなぐタスク（taskNumber）も作る前に確かめ、つなぐのは上の機能の beforeRun より先（上の機能がつながりを見て状態を移せるように）
 */
export function newChatStarter(d: {
  store: Pick<ChatStoreDeps, "groups">;
  runner: Pick<ChatRunner, "start" | "startReserved" | "planMove" | "enterWorkplace" | "reservedFolders">;
  /** タスクにつなぐ関数（tasks が登録する。なければ null） */
  taskLinker: () => ChatTaskLinker | null;
}): StartNewChat {
  return async (project, { newWorktree, fromDraft = false, worktreePath, taskNumber, ...input }, caller) => {
    // 制限指定の検証は最先頭で済ませる（外部端末の 403 等で、チャットもワークツリーも作らない）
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
    const planned = await d.runner.planMove(null, project, { to: { kind: "new", ...newWorktree }, carry: false });
    if (planned.to.kind !== "new") return startIn(planned.to.path ?? undefined);
    return d.runner.startReserved({ ...input, projectId: project.id, beforeRun: linkFirst }, planned, fromDraft ? { titled: input.title !== undefined } : null);
  };
}

/** チャットの作業場所（DB に入れる worktree_path）: フォルダの指定があればこのプロジェクトのワークツリーか（requireWorktree）と、途中で止まって欠けたファイルがないかを確かめる。本体は空 */
async function existingWorktree(repo: string, worktreePath?: string): Promise<string> {
  const found = await requireWorktree(repo, worktreePath);
  if (!found || found.main) return "";
  const problem = await unfinishedProblem(repo, found);
  if (problem) throw new Conflict(problem);
  return found.path;
}
