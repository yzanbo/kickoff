// ブランチの記録のために Git を読む（通信しない。どれも本体のリポジトリから読むので、ワークツリーのフォルダがなくても読める）
import fs from "node:fs/promises";
import { isGitHubHost, parseRemoteUrl } from "@shared/foundation/codeHost";
import type { BranchDrift } from "@shared/tasks/closing";
import { remoteTargetOf } from "@shared/worktrees/remoteBranch";
import { isDirectory } from "@/foundation/core/system/paths";
import { git } from "@/foundation/core/workplace/git";
import { branchHeadOf, currentBranch, gitCommonDir, isAncestor, namedTracking, readRemotes } from "@/foundation/core/workplace/reads";
import { listWorktrees } from "@/foundation/core/workplace/worktrees";
import { driftOf, type BranchReading } from "./recordModel";

/** GitHub のリポジトリを比べる名前（「ホスト/持ち主/名前」の小文字。GitHub でなければ null）。URL はトークンが入っていることがあるので、そのまま記録しない */
export function gitHubRepoKey(url: string): string | null {
  const parsed = parseRemoteUrl(url);
  return parsed && isGitHubHost(parsed.host) ? `${parsed.host}/${parsed.owner}/${parsed.name}`.toLowerCase() : null;
}

/** ブランチのいまの様子（ブランチがない・Git を読めないなら、名前だけ） */
export async function readBranch(repo: string, name: string): Promise<BranchReading> {
  const nameOnly: BranchReading = { name, tip: null, tracking: null, repo: null };
  try {
    const [head, remotes] = await Promise.all([branchHeadOf(repo, name), readRemotes(repo)]);
    if (!head) return nameOnly;
    const { target } = remoteTargetOf(name, head.tracking, remotes.map((r) => r.name));
    const url = remotes.find((r) => r.name === target?.remote)?.url;
    const tracking = namedTracking(head.tracking);
    return { name, tip: head.tip, tracking: tracking && { remote: tracking.remote, branch: tracking.branch }, repo: url === undefined ? null : gitHubRepoKey(url) };
  } catch {
    return nameOnly;
  }
}

/**
 * ワークツリーが取り出しているブランチ（外れていれば null）。フォルダがなければ一覧の行、行もなければ、チャットが最後に作業したブランチ（known）。
 * .git を失ったフォルダが別のリポジトリの中にあると、git は外側のリポジトリを答えるので、フォルダから読むのは同じリポジトリのときだけ
 */
export async function branchIn(repo: string, folder: string, known: string | null): Promise<string | null> {
  if ((await isDirectory(folder)) && (await sameRepo(folder, repo))) return currentBranch(folder);
  const row = (await listWorktrees(repo, { fresh: true }).catch(() => [])).find((w) => w.path === folder);
  return row ? row.branch : known;
}

/** 2 つのフォルダが同じリポジトリのものか（どちらかを読めなければ false） */
export async function sameRepo(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map((dir) => gitCommonDir(dir).catch(() => null)));
  if (x === null || y === null) return false;
  if (x === y) return true;
  // 大文字・小文字を区別しないディスクでは、綴りの違う同じフォルダのことがある
  const [p, q] = await Promise.all([x, y].map((dir) => fs.stat(dir).catch(() => null)));
  return p !== null && q !== null && p.dev === q.dev && p.ino === q.ino;
}

/** 既定のブランチとみなす名前（リモートの HEAD が指すものと、main・master。HEAD の記録がないリポジトリもあるので、名前でも見る） */
export async function defaultBranchNames(repo: string): Promise<Set<string>> {
  const names = new Set(["main", "master"]);
  for (const line of await git(repo).lines(["for-each-ref", "--format=%(refname)%00%(symref)", "refs/remotes/*/HEAD"])) {
    const [ref = "", target = ""] = line.split("\0");
    const prefix = ref.slice(0, -"HEAD".length);
    if (target.startsWith(prefix)) names.add(target.slice(prefix.length));
  }
  return names;
}

/** 記録した先と、いまの先の違いを Git で確かめる（Git が失敗したら unknown） */
export async function readDrift(repo: string, recorded: string | null, now: string | null): Promise<BranchDrift> {
  if (recorded === null || now === null || recorded === now) return driftOf(recorded, now, null);
  try {
    if (!(await git(repo).ok(["cat-file", "-e", `${recorded}^{commit}`]))) return driftOf(recorded, now, null);
    const bases = [...(await defaultBranchNames(repo))].flatMap((name) => [`refs/heads/${name}`, `refs/remotes/*/${name}`]);
    const [descends, inMain, inDefault] = await Promise.all([
      isAncestor(repo, recorded, now),
      isAncestor(repo, recorded, "HEAD"),
      git(repo).lines(["for-each-ref", "--count=1", `--contains=${recorded}`, "--format=%(refname)", ...bases]),
    ]);
    return driftOf(recorded, now, { descends, merged: inMain || inDefault.length > 0 });
  } catch {
    return "unknown";
  }
}
