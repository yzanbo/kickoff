// 新しいワークツリーのブランチの元を、作業場所から決める・コミットの番号に直す
import { existsSync } from "node:fs";
import { z } from "zod";
import { baseRefName, localRef, parseWorktreeBase, worktreeBaseLabel, type WorktreeBase, type WorktreeBaseChoices, type WorktreeStart } from "@shared/foundation/worktreeBase";
import { Invalid } from "@/foundation/core/errors";
import { git } from "./git";
import { branchMatcher, currentBranch, headSha, realBranchName } from "./reads";
import { branchesInUse } from "./worktrees";

/** 本文で受ける元（形の決まりは parseWorktreeBase） */
export const worktreeBaseSchema = z.custom<WorktreeBase>((value) => parseWorktreeBase(value) !== null, "元のブランチの指定が正しくありません");

/** 番号に直した元（ref = 元のブランチの完全な名前。ブランチから外れていれば null） */
export interface ResolvedBase {
  sha: string;
  ref: string | null;
}

/** はじめの元: fromDir のいまのブランチ（綴りは実際の名前にそろえる。外れていればそのコミット。フォルダがなければ本体 repo のもの）。まだコミットがなければ null */
export async function defaultBaseOf(repo: string, fromDir: string): Promise<WorktreeStart | null> {
  const dir = existsSync(fromDir) ? fromDir : repo;
  const [branch, sha] = await Promise.all([currentBranch(dir), headSha(dir)]);
  if (sha === null) return null;
  return branch === null ? { kind: "commit", sha } : { kind: "branch", ref: localRef(await realBranchName(dir, branch)) };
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

/** 手元とリモートのブランチの完全な名前（最後のコミットが新しい順。リモートの HEAD は、指す先のブランチが別に並ぶので外す） */
async function baseRefs(repo: string): Promise<string[]> {
  const lines = await git(repo).lines(["for-each-ref", "--sort=-committerdate", "--format=%(refname)%00%(symref)", "refs/heads", "refs/remotes"]);
  return lines.flatMap((line) => {
    const [ref = "", symref = ""] = line.split("\0");
    return symref !== "" && ref.endsWith("/HEAD") ? [] : [ref];
  });
}

/** 元に選べるもの（planned = 予約がこれから作るブランチの名前）。画面が開くたびに読むので、追いかける先との差・退避は読まない */
export async function readBaseChoices(repo: string, fromDir: string, planned: string[]): Promise<WorktreeBaseChoices> {
  const [refs, initial, inUse, same] = await Promise.all([baseRefs(repo), defaultBaseOf(repo, fromDir), branchesInUse(repo), branchMatcher(repo)]);
  // 画面が綴りのまま比べられるよう、refs にある綴りでそろえる
  const listed = (ref: string) => (refs.includes(ref) ? ref : (refs.find((other) => same(other, ref)) ?? ref));
  return { refs, initial, in_use: inUse.map(({ branch }) => listed(localRef(branch))), planned };
}

/** 名前が見つからないときに並べるブランチの数（多いリポジトリで、AI への返事を埋めない） */
const NAMES_MAX = 20;

/** AI が書いた名前（「main」「origin/main」）の元のブランチ。手元・リモートの順に探し、なければ選べる名前を並べて断る（近い名前で代わりにしない） */
export async function findBaseByName(repo: string, name: string): Promise<WorktreeStart> {
  const refs = await baseRefs(repo);
  const ref = [localRef(name), `refs/remotes/${name}`].find((r) => refs.includes(r));
  if (ref !== undefined) return { kind: "branch", ref };
  const rest = refs.length - NAMES_MAX;
  const names = refs.slice(0, NAMES_MAX).map(baseRefName).join("、") + (rest > 0 ? `、ほか ${rest} 件` : "");
  throw new Invalid(`元のブランチ「${name}」が見つかりません。選べるブランチ（新しい順）: ${names || "（ありません）"}`);
}
