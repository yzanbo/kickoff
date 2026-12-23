// 新しいワークツリーのブランチの元を、作業場所から決める・コミットの番号に直す
import { existsSync } from "node:fs";
import { z } from "zod";
import { localRef, worktreeBaseLabel, type WorktreeBase, type WorktreeBaseChoices, type WorktreeStart } from "@shared/foundation/worktreeBase";
import { Invalid } from "@/foundation/core/errors";
import { git } from "./git";
import { currentBranch, headSha } from "./reads";

/** 頼まれた元（本文の形）。ブランチは完全な名前だけを受ける（短い名前では、同じ名前のタグと取り違える） */
export const worktreeBaseSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("branch"), ref: z.string().max(400).regex(/^refs[/](heads|remotes)[/]./, "元のブランチの指定が正しくありません") }),
  z.object({ kind: z.literal("commit"), sha: z.string().regex(/^[0-9a-f]{40,64}$/, "元のコミットの指定が正しくありません") }),
  z.object({ kind: z.literal("checkout") }),
]) satisfies z.ZodType<WorktreeBase>;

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
  return branch === null ? { kind: "commit", sha } : { kind: "branch", ref: localRef(branch) };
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

/** 元に選べるもの（最後のコミットが新しい順。リモートの HEAD は、指す先のブランチが別に並ぶので外す）。画面が開くたびに読むので、追いかける先との差・退避は読まない */
export async function readBaseChoices(repo: string, fromDir: string): Promise<WorktreeBaseChoices> {
  const [lines, initial] = await Promise.all([
    git(repo).lines(["for-each-ref", "--sort=-committerdate", "--format=%(refname)%00%(symref)", "refs/heads", "refs/remotes"]),
    defaultBaseOf(repo, fromDir),
  ]);
  const refs = lines.flatMap((line) => {
    const [ref = "", symref = ""] = line.split("\0");
    return symref !== "" && ref.endsWith("/HEAD") ? [] : [ref];
  });
  return { refs, initial };
}
