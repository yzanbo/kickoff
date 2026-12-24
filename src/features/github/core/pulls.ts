// ブランチの PR（gh pr list・create・view。gh を動かすのは gh.ts）
import { CommandError } from "@/foundation/core/system/exec";
import type { PullRequestInfo } from "@shared/git/types";
import { isDefaultGitHubHost } from "@shared/foundation/codeHost";
import { Invalid } from "@/foundation/core/errors";
import { knownGhFailure, runGh } from "./gh";
import type { Project } from "@shared/projects/types";
import { isPrFrom, resolveBranchTarget, type BranchTarget, type GitHubTarget, type PrHead } from "./target";

/** 連携先を gh に渡す引数（github.com でなければ「ホスト/持ち主/名前」。決まっていなければ、gh がフォルダの remote から決める。純粋な関数） */
export const repoArgs = (target: GitHubTarget | null) => (target ? ["--repo", isDefaultGitHubHost(target.host) ? target.repo : `${target.host}/${target.repo}`] : []);

/** PR の元のブランチを gh に渡す形（連携先そのものになければ「持ち主:ブランチ」） */
function headRef(branch: string, head: PrHead): string {
  const owner = "owner" in head ? head.owner : head.fork;
  return owner === null ? branch : `${owner}:${branch}`;
}

/** 作業場所で gh を実行する（host = 連携先のホスト。失敗は、よくある理由なら分かる文の Invalid。ほかは gh の説明のまま） */
async function gh(cwd: string, args: string[], host?: string): Promise<string> {
  try {
    return await runGh(args, { cwd, timeout: 60_000, host });
  } catch (e) {
    const known = e instanceof CommandError ? knownGhFailure(e, null) : null;
    if (known) throw new Invalid(known);
    throw e;
  }
}

const PR_FIELDS = "number,url,title,state,isDraft";

type RawPullRequest = { number: number; url: string; title: string; state: PullRequestInfo["state"]; isDraft?: boolean };

/** PR の元のブランチの項目（gh の JSON） */
const HEAD_FIELDS = "headRefName,headRepositoryOwner,isCrossRepository";

type RawHead = { headRefName: string; headRepositoryOwner?: { login?: string } | null; isCrossRepository: boolean };

const headOf = (raw: RawHead) => ({ branch: raw.headRefName, head_owner: raw.headRepositoryOwner?.login ?? "", is_cross: raw.isCrossRepository });

/** gh の PR の JSON（camelCase）を、API の形（snake_case）にする */
export function toPullRequestInfo(raw: RawPullRequest): PullRequestInfo {
  return { number: raw.number, url: raw.url, title: raw.title, state: raw.state, is_draft: raw.isDraft === true };
}

/** 同じ名前のブランチから出た PR を 1 度に見る数（ほかの人の fork からの分も入る） */
const SAME_NAME_LIMIT = 100;

/**
 * 手元のブランチの PR を新しい順に（プッシュ先からのものだけ = ほかの fork からの同じ名前は除く。PR の見張りと同じ見方。プッシュ先を決められなければ空）。
 * gh pr view <ブランチ> は使わない: 「42」という名前のブランチだと 42 番の PR を返し、持ち主の大文字と小文字が違うと見つけない
 */
async function ownPullRequests<T extends { number: number }>(cwd: string, { target, head }: BranchTarget, branch: string, state: "all" | "merged", fields: string): Promise<T[]> {
  if (head === null) return [];
  const args = ["pr", "list", ...repoArgs(target), "--state", state, "--head", branch, "--limit", String(SAME_NAME_LIMIT), "--json", `${fields},${HEAD_FIELDS}`];
  const rows = JSON.parse(await gh(cwd, args, target?.host)) as (T & RawHead)[];
  return rows.filter((r) => r.headRefName === branch && isPrFrom(head, headOf(r))).sort((a, b) => b.number - a.number);
}

/** ブランチの PR（開いているものを先に、いちばん新しいもの。なければ null。どの持ち主のブランチか決められないときも null） */
export async function pullRequestFor(cwd: string, branch: string, to: BranchTarget): Promise<PullRequestInfo | null> {
  const rows = await ownPullRequests<RawPullRequest>(cwd, to, branch, "all", PR_FIELDS);
  const found = rows.find((r) => r.state === "OPEN") ?? rows[0];
  return found ? toPullRequestInfo(found) : null;
}

/** ブランチと PR の組（ワークツリーの PR の見張りが、プロジェクトごとに 1 回まとめて取る） */
export interface BranchPullRequest {
  number: number;
  title: string;
  url: string;
  state: PullRequestInfo["state"];
  /** PR の元のブランチ（head） */
  branch: string;
  /** PR の元のブランチがあるリポジトリの持ち主（消えた fork なら空） */
  head_owner: string;
  /** fork からの PR か（手元のブランチの PR かは isPrFrom で見分ける） */
  is_cross: boolean;
  /** マージの中身（マージ済みでなければ null） */
  merge: PullMerge | null;
}

/** PR のマージ */
export interface PullMerge {
  /** 送り先のブランチの名前 */
  into: string;
  /** PR の最後のコミット */
  head_sha: string;
  /** 送り先にできたコミット（分からなければ null） */
  merge_commit: string | null;
  merged_at: string;
}

/** PR のマージの項目（gh の JSON） */
const MERGE_FIELDS = "baseRefName,headRefOid,mergeCommit,mergedAt";

type RawMerge = { baseRefName: string; headRefOid: string; mergeCommit: { oid: string } | null; mergedAt: string | null };

const mergeOf = (raw: RawMerge): PullMerge | null =>
  raw.mergedAt === null ? null : { into: raw.baseRefName, head_sha: raw.headRefOid, merge_commit: raw.mergeCommit?.oid ?? null, merged_at: raw.mergedAt };

/** 見張りで見る PR の数（新しい順。手元のワークツリーのブランチの PR は、ふつうこの中に入る） */
const PR_LIST_LIMIT = 100;

/** リポジトリの PR を、状態によらず新しい順に取る（gh pr list を 1 回。失敗は gh の説明で投げる） */
export async function listPullRequests(cwd: string, target: GitHubTarget): Promise<BranchPullRequest[]> {
  const out = await gh(cwd, ["pr", "list", ...repoArgs(target), "--state", "all", "--limit", String(PR_LIST_LIMIT), "--json", `number,title,url,state,${HEAD_FIELDS},${MERGE_FIELDS}`], target?.host);
  const rows = JSON.parse(out) as (RawPullRequest & RawHead & RawMerge)[];
  return rows.map((r) => ({ number: r.number, title: r.title, url: r.url, state: r.state, ...headOf(r), merge: mergeOf(r) }));
}

/** マージ済みの PR（番号・URL・PR に入った最後のコミット） */
export interface MergedPullRequest {
  number: number;
  url: string;
  head_sha: string;
}

/** 手元のブランチのマージ済みの PR のいちばん新しいものを gh に聞く（GitHub の remote がない・聞けなければ null。ワークツリーの後始末が、GitHub で取り込んだかを見分ける） */
export async function askMergedPullRequest(project: Pick<Project, "repo_path" | "github_remote">, branch: string): Promise<MergedPullRequest | null> {
  try {
    const to = await resolveBranchTarget(project.repo_path, project.github_remote, branch);
    if (to.target === null) return null;
    const [own] = await ownPullRequests<{ number: number; url: string; headRefOid: string }>(project.repo_path, to, branch, "merged", "number,url,headRefOid");
    return own ? { number: own.number, url: own.url, head_sha: own.headRefOid } : null;
  } catch {
    return null;
  }
}

/**
 * PR の本文の終わりに「Closes #n」を足す（マージしたら issue が閉じる。もう書いてある番号は足さない。純粋な関数）。
 * 足すものがなければ null
 */
export function withClosingRefs(body: string, issues: number[]): string | null {
  const written = new Set([...body.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)\b/gi)].map((m) => Number(m[1])));
  const add = [...new Set(issues)].filter((n) => !written.has(n)).sort((a, b) => a - b);
  if (add.length === 0) return null;
  const lines = add.map((n) => `Closes #${n}`).join("\n");
  return body.trim() ? `${body.trimEnd()}\n\n${lines}` : lines;
}

/**
 * いまのブランチの PR を作る（タイトルと本文はコミットから。プッシュは先に済ませておく）。
 * closes は閉じる issue（この作業場所の issue に結び付いたチャットのもの）で、作ったあと本文の終わりに「Closes #n」を足す
 */
export async function createPullRequest(cwd: string, branch: string, to: BranchTarget, closes: number[] = []): Promise<PullRequestInfo> {
  const { target, head } = to;
  if (head === null) throw new Invalid(`「${branch}」のプッシュ先が、どの GitHub のリポジトリか決められないので、PR を作れません（リモートのプッシュ用の URL を確かめてください）`);
  await gh(cwd, ["pr", "create", ...repoArgs(target), "--fill", "--head", headRef(branch, head)], target?.host);
  const pr = await pullRequestFor(cwd, branch, to);
  if (!pr) throw new Invalid("PR を作れませんでした");
  if (closes.length > 0) {
    const { body } = JSON.parse(await gh(cwd, ["pr", "view", String(pr.number), ...repoArgs(target), "--json", "body"], target?.host)) as { body?: string };
    const next = withClosingRefs(body ?? "", closes);
    if (next !== null) await gh(cwd, ["pr", "edit", String(pr.number), ...repoArgs(target), "--body", next], target?.host);
  }
  return pr;
}
