// AI が作るチャット（create_chat）の新しいワークツリー: 何から作るか（元）を決めて確かめ、承認のあとに作り、AI に伝える文を作る
import type { Chat } from "@shared/chat/types";
import { worktreeBaseLabel, type WorktreeStart } from "@shared/foundation/worktreeBase";
import type { Project } from "@shared/projects/types";
import { defaultBaseOf, findBaseByName } from "@/foundation/core/workplace/bases";
import type { WorkplaceKit } from "@/foundation/core/workplace/kit";
import { changedCount, isGitWorkTree } from "@/foundation/core/workplace/reads";
import { newWorktreeProblem } from "@/foundation/core/workplace/worktrees";
import { workdirOf } from "@/features/chat/core";

/** 作る前に決めたワークツリー（承認に見せた元のまま作るので、番号でなく元の形で持つ。まだコミットがなければ null） */
export interface ChatWorktreePlan {
  branch: string;
  base: WorktreeStart | null;
}

/** 作ったワークツリー（sha = 作ったときの元のコミット・uncommitted = 作る側のまだコミットしていない変更の数） */
export interface MadeChatWorktree extends ChatWorktreePlan {
  path: string;
  sha: string | null;
  uncommitted: number;
}

/**
 * 新しいワークツリーを作れるか確かめ、元を決める（承認を聞く前。Git でない・名前に使えない・同じ名前がある・元の名前が見つからなければ理由の文で throw）。
 * baseName（AI が書いた名前）を省けば、作る側のチャットの作業場所のブランチ
 */
export async function planChatWorktree(project: Project, self: Chat, branch: string, baseName: string | null): Promise<ChatWorktreePlan> {
  if (!(await isGitWorkTree(project.repo_path).catch(() => false))) throw new Error("このプロジェクトは Git で管理していないので、ワークツリーを作れません");
  const problem = await newWorktreeProblem(project.repo_path, branch);
  if (problem) throw new Error(problem);
  const base = baseName === null ? await defaultBaseOf(project.repo_path, workdirOf(self, project)) : await findBaseByName(project.repo_path, baseName);
  return { branch, base };
}

/** 承認に出す作業場所の説明 */
export const chatWorktreeText = ({ branch, base }: ChatWorktreePlan): string => `新しいワークツリー（ブランチ ${branch}${base ? `。元: ${worktreeBaseLabel(base)}` : ""}）`;

/** 決めたとおりに作る（画面の「ワークツリーを作る」と同じ手順。ポートの範囲・組の名前・.env の写しも） */
export async function makeChatWorktree(workplace: Pick<WorkplaceKit, "creator">, project: Project, from: Chat, plan: ChatWorktreePlan): Promise<MadeChatWorktree> {
  const cwd = workdirOf(from, project);
  const uncommitted = await changedCount(cwd).catch(() => 0);
  const { folder, base } = await workplace.creator().createWorktree({ projectId: project.id, repoPath: project.repo_path }, plan.branch, { base: plan.base, fromDir: cwd, onlyNew: true });
  return { ...plan, path: folder, sha: base?.sha ?? null, uncommitted };
}

/** 作ったワークツリーを AI に伝える文 */
export function madeWorktreeLines({ branch, base, path, sha, uncommitted }: MadeChatWorktree): string[] {
  const from = base && sha ? `。${base.kind === "branch" ? `${worktreeBaseLabel(base)} のコミット ${sha.slice(0, 7)}` : worktreeBaseLabel(base)} から作りました` : "";
  return [
    `作業場所は新しいワークツリーです（ブランチ ${branch}・フォルダ ${path}${from}）。`,
    uncommitted > 0
      ? `このチャットのまだコミットしていない変更（${uncommitted} ファイル）は、新しいワークツリーに入っていません（要るなら、先にコミットしてから、このチャットのブランチを元に作ってください）。`
      : "このチャットのまだコミットしていない変更は、新しいワークツリーに入りません（いまはありません）。",
    "本体への取り込み（マージ）は別に行います。ワークツリーは自分の判断で消さないでください（消すのは利用者に頼まれたときだけ。finish_worktree で）。",
  ];
}
