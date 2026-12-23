// 新しいワークツリーのブランチの元を、作業場所から決める・コミットの番号に直す
import { existsSync } from "node:fs";
import { worktreeBaseLabel, type WorktreeStart } from "@shared/foundation/worktreeBase";
import { Invalid } from "@/foundation/core/errors";
import { git } from "./git";
import { currentBranch, headSha } from "./reads";

/** 番号に直した元（ref = 元のブランチの完全な名前。ブランチから外れていれば null） */
export interface ResolvedBase {
  sha: string;
  ref: string | null;
}

/** はじめの元: fromDir のいまのブランチ（外れていればそのコミット。フォルダがなければ本体 repo のもの）。まだコミットがなければ null */
export async function defaultBaseOf(repo: string, fromDir: string): Promise<WorktreeStart | null> {
  const dir = existsSync(fromDir) ? fromDir : repo;
  const [branch, sha] = await Promise.all([currentBranch(dir), headSha(dir)]);
  if (sha === null) return null;
  return branch === null ? { kind: "commit", sha } : { kind: "branch", ref: `refs/heads/${branch}` };
}

/**
 * 元をコミットの番号に直す（見つからなければ Invalid。ほかの元で代わりに作らない）。Git には番号だけを渡すため:
 * 名前のまま渡すと、利用者の設定（branch.autoSetupMerge）によっては新しいブランチが元を追いかけ、プッシュが元へ向く
 */
export async function resolveBase(repo: string, base: WorktreeStart): Promise<ResolvedBase> {
  const name = base.kind === "branch" ? base.ref : base.sha;
  const sha = (await git(repo).maybe(["rev-parse", "--verify", "-q", "--end-of-options", `${name}^{commit}`])).trim();
  if (!sha) throw new Invalid(`${base.kind === "branch" ? "元のブランチ" : "元"}「${worktreeBaseLabel(base)}」が見つかりません。元を選び直してください`);
  return { sha, ref: base.kind === "branch" ? base.ref : null };
}
