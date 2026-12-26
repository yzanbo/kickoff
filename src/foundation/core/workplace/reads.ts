// 作業場所の共通の読み取り（参照・ブランチ・remote・退避・変更の数・追跡と無視）。手元だけの git で読む（remote には触らない）
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseRemoteUrl } from "@shared/foundation/codeHost";
import { OUTSIDE, type BranchTracking, type Tracking } from "@shared/foundation/tracking";
import { caseTwinOf, sameBranch } from "@shared/foundation/worktreeBase";
import { Invalid } from "@/foundation/core/errors";
import { CommandError } from "@/foundation/core/system/exec";
import { git } from "./git";

/** その参照（HEAD・refs/heads/<ブランチ> など）があるか。HEAD がなければ、まだコミットがない */
export function hasRef(repo: string, ref: string): Promise<boolean> {
  return git(repo).ok(["rev-parse", "--verify", "-q", ref]);
}

/** 同じブランチになってしまう名前なら、その理由（大文字・小文字だけ違うブランチがある。なければ null）。advice = どうすればよいか / renaming = 名前を変える元（なくなる名前なので比べない） */
export async function caseTwinProblem(repo: string, branch: string, { advice = "別の名前にしてください", renaming }: { advice?: string; renaming?: string } = {}): Promise<string | null> {
  const branches = await git(repo).lines(["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads"]);
  const twin = caseTwinOf(branch, branches.filter((name) => name !== renaming));
  return twin === null ? null : `「${branch}」は、いまあるブランチ「${twin}」と大文字・小文字だけが違います。Mac では同じブランチになるので、${advice}`;
}

/**
 * もうあるブランチの名前（完全な名前でも）が、同じブランチを指すかを決める関数。ブランチをファイルに置くリポジトリは、大文字・小文字を区別しないディスクだと、
 * 綴りが違っても同じブランチになる。1 つの表（reftable）に置くリポジトリと、区別するディスクでは別のブランチなので、綴りのまま比べる
 */
export async function branchMatcher(repo: string): Promise<(a: string, b: string) => boolean> {
  const [folds, storage] = await Promise.all([foldsCase(repo), git(repo).maybe(["config", "extensions.refstorage"])]);
  return folds && storage.trim().toLowerCase() !== "reftable" ? sameBranch : (a, b) => a === b;
}

/** リポジトリのあるディスクが、名前の大文字・小文字を区別しないか。設定の core.ignorecase は見ない（手で false にしている利用者がいて、取り出しているブランチを別のものとみなすと、消してしまう） */
export async function foldsCase(repo: string): Promise<boolean> {
  const common = await git(repo).text(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const stat = (name: string) => fs.stat(path.join(common, name)).catch(() => null);
  const [head, other] = await Promise.all([stat("HEAD"), stat("head")]);
  return head !== null && other !== null && head.ino === other.ino && head.dev === other.dev;
}

/** ブランチの、実際の名前の綴り。作業場所は、git switch Main と打った綴りのまま答える（当てはまるブランチがなければ、渡された名前のまま） */
export async function realBranchName(repo: string, branch: string): Promise<string> {
  const names = await git(repo).lines(["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads"]);
  if (names.includes(branch)) return branch;
  const same = await branchMatcher(repo);
  return names.find((name) => same(name, branch)) ?? branch;
}

/** フォルダが Git で管理されているか（作業ツリーの中か。フォルダがない・Git でなければ false） */
export function isGitWorkTree(dir: string): Promise<boolean> {
  return git(dir).run(["rev-parse", "--is-inside-work-tree"]).then(
    (out) => out.trim() === "true",
    () => false,
  );
}

/** isGitWorkTree と同じことを、Git が動かない・答えないなら null で返す（「Git でない」とみなすと、残っているものを見落とす所で使う） */
export async function askGitWorkTree(dir: string): Promise<boolean | null> {
  try {
    return (await git(dir).run(["rev-parse", "--is-inside-work-tree"], { env: { LC_ALL: "C" } })).trim() === "true";
  } catch (e) {
    if (e instanceof CommandError && e.stderr.includes("not a git repository")) return false;
    return (await fs.stat(dir).catch(() => null)) === null ? false : null;
  }
}

/**
 * フォルダがリポジトリの一番上から見てどこにあるか（「app/web」の形。一番上なら空。Git でなければ null）。
 * プロジェクトのフォルダはリポジトリの中のフォルダでもよく、そのときは Git の操作をこの中だけに絞る
 */
export async function gitPrefix(dir: string): Promise<string | null> {
  try {
    return (await git(dir).text(["rev-parse", "--show-prefix"])).replace(/\/$/, "");
  } catch {
    return null;
  }
}

/** リモートの名前の一覧（origin など。なければ空） */
export function listRemotes(repo: string): Promise<string[]> {
  return git(repo).lines(["remote"]);
}

/**
 * いまのブランチ名（ブランチから外れている・Git でないフォルダなら null。まだコミットのないブランチも名前を返す）。
 * 短くした名前（rev-parse --abbrev-ref）は使わない: コミットがないと失敗し、同じ名前のタグがあると「heads/<名前>」になる
 */
export async function currentBranch(dir: string): Promise<string | null> {
  const ref = (await git(dir).maybe(["symbolic-ref", "-q", "HEAD"])).trim();
  return ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : null;
}

/** HEAD のコミット（まだコミットがない・Git でなければ null） */
export async function headSha(dir: string): Promise<string | null> {
  return (await git(dir).maybe(["rev-parse", "--verify", "-q", "HEAD"])).trim() || null;
}

/** 参照（「refs/heads/main」など）の指すコミット（なければ null） */
export async function shaOf(dir: string, ref: string): Promise<string | null> {
  return (await git(dir).maybe(["rev-parse", "--verify", "-q", ref])).trim() || null;
}

/** コミット（省かない番号）のうち、このリポジトリにあるもの */
export const knownCommits = async (repo: string, shas: readonly string[]): Promise<Set<string>> =>
  new Set(shas.length === 0 ? [] : await git(repo).lines(["rev-list", "--no-walk", "--ignore-missing", ...shas, "--"]));

/** ancestor が of に含まれるか（どちらかがなければ false） */
export function isAncestor(repo: string, ancestor: string, of: string): Promise<boolean> {
  return git(repo).ok(["merge-base", "--is-ancestor", ancestor, of]);
}

/** ancestor が of に含まれるか。どちらかがない・Git が失敗したら null（「含まない」と「調べられない」で、することが違うとき） */
export async function ancestry(repo: string, ancestor: string, of: string): Promise<boolean | null> {
  try {
    await git(repo).run(["merge-base", "--is-ancestor", ancestor, of]);
    return true;
  } catch (e) {
    return e instanceof CommandError && e.code === 1 ? false : null;
  }
}

/** 2 つの URL が同じリポジトリを指すか（書き方の違い（https と SSH）は問わない。読めない形なら、文字が同じときだけ） */
function sameRepo(a: string, b: string): boolean {
  const [x, y] = [parseRemoteUrl(a), parseRemoteUrl(b)];
  if (!x || !y) return a === b;
  return [x.host, x.owner, x.name].join("/").toLowerCase() === [y.host, y.owner, y.name].join("/").toLowerCase();
}

/**
 * 設定にある追いかけ先（git が手元の記録に結び付けられず、for-each-ref が何も答えないとき）。リモートの取ってくる範囲の外か、
 * リモートと同じリポジトリの URL を直に追いかけている（git push -u <URL>）なら gone: true、
 * リモートの一覧にない場所（ほかの URL。当たるリモートが 2 つ以上でも決められない）か、ブランチでないもの（refs/pull/…）なら OUTSIDE
 */
async function configuredTracking(repo: string, branch: string): Promise<BranchTracking> {
  const out = await git(repo).run(["config", "-z", "--get-regexp", "^(branch\\..*\\.(remote|merge)|remote\\..*\\.url)$"], { okCodes: [1] });
  const config = new Map(out.split("\0").map((entry): [string, string] => [entry.split("\n")[0], entry.slice(entry.indexOf("\n") + 1)]));
  const remote = config.get(`branch.${branch}.remote`);
  const ref = config.get(`branch.${branch}.merge`);
  if (remote === undefined || remote === "." || ref === undefined) return null;
  const names = [...config].flatMap(([key, url]) => (key.startsWith("remote.") && sameRepo(url, remote) ? [key.slice("remote.".length, -".url".length)] : []));
  const name = config.has(`remote.${remote}.url`) ? remote : names.length === 1 ? names[0] : null;
  return name !== null && ref.startsWith("refs/heads/") ? { remote: name, branch: ref.slice("refs/heads/".length), gone: true } : OUTSIDE;
}

/**
 * 手元のブランチの先のコミットと追いかけ先（ブランチがなければ null。Git が失敗したら投げる）。追いかけ先は @{upstream} と違い、
 * リモートから消えて手元の記録がなくなったあとの設定も gone: true で返す。手元のブランチを追いかけている（リモートが「.」）ときは、リモートに相手がいないので null
 */
export async function branchHeadOf(repo: string, branch: string): Promise<{ tip: string; tracking: BranchTracking } | null> {
  const wanted = `refs/heads/${branch}`;
  const lines = await git(repo).lines(["for-each-ref", "--format=%(refname)%00%(objectname)%00%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream:track)", wanted]);
  // 「feat」で聞くと、feat がなければ「feat/x」も返る
  const found = lines.map((line) => line.split("\0")).find(([name]) => name === wanted);
  if (!found) return null;
  const [, tip = "", remote = "", ref = "", track = ""] = found;
  if (remote === "") return { tip, tracking: await configuredTracking(repo, branch) };
  if (remote === ".") return { tip, tracking: null };
  return { tip, tracking: ref.startsWith("refs/heads/") ? { remote, branch: ref.slice("refs/heads/".length), gone: track === "[gone]" } : OUTSIDE };
}

/** ブランチが追いかけているもの（PR・GitHub 側のブランチの持ち主を決めるとき。決まりは branchHeadOf） */
export const branchTrackingOf = async (repo: string, branch: string): Promise<BranchTracking> => (await branchHeadOf(repo, branch))?.tracking ?? null;

/** プッシュ・プルの相手にできる追いかけ先（リモートの一覧にない場所は相手にしないので、ないのと同じ） */
export const trackingOf = async (repo: string, branch: string): Promise<Tracking | null> => namedTracking(await branchTrackingOf(repo, branch));

/** 名前のあるリモートの追いかけ先だけ（OUTSIDE は null） */
export const namedTracking = (tracking: BranchTracking): Tracking | null => (tracking === OUTSIDE ? null : tracking);

/** 退避（stash）の一覧（新しい順。ref は "stash@{0}" の形） */
export async function readStashes(repo: string): Promise<{ ref: string; sha: string; message: string }[]> {
  const lines = await git(repo).lines(["stash", "list", "--format=%gd%x00%H%x00%gs"]);
  return lines.map((line) => {
    const [ref = "", sha = "", message = ""] = line.split("\0");
    return { ref, sha, message };
  });
}

/** コミットしていない変更の数（git status の行。scope を渡すとその中だけ、without のパス（dir からの相対）は除く）。まだ Git にないファイルも、利用者の設定（status.showUntrackedFiles）に関わらず数える（失うものを 0 件と取り違えないため） */
export async function changedCount(dir: string, { scope, without = [] }: { scope?: string; without?: readonly string[] } = {}): Promise<number> {
  const paths = [...(scope ? [scope] : []), ...without.map((p) => `:(exclude,literal)${p}`)];
  return (await git(dir).lines(["status", "--porcelain", "--untracked-files=normal", ...(paths.length > 0 ? ["--", ...paths] : [])])).length;
}

/** Git が追いかけているファイルか */
export function isTracked(dir: string, file: string): Promise<boolean> {
  return git(dir).ok(["ls-files", "--error-unmatch", "--", file]);
}

/** .gitignore などで無視するファイル・フォルダか */
export function isIgnored(dir: string, file: string): Promise<boolean> {
  return git(dir).ok(["check-ignore", "-q", "--", file]);
}

/** 本体とワークツリーで共通の .git のフォルダ（絶対パス。Git でなければ CommandError） */
export function gitCommonDir(dir: string): Promise<string> {
  return git(dir).text(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
}

/**
 * remote の名前と URL（取ってくる先の URL。なければ空）と、URL のホスト（読めなければ null）。
 * 部分クローン（--filter）の remote は行の終わりに「 [blob:none]」のような絞り方が付くので、それも読む
 */
export async function readRemotes(repo: string): Promise<{ name: string; url: string; host: string | null }[]> {
  const remotes = new Map<string, string>();
  for (const line of await git(repo).lines(["remote", "-v"])) {
    const m = /^(\S+)\s+(\S+)\s+\(fetch\)(?: \[[^\]]*\])?$/.exec(line);
    if (m && !remotes.has(m[1])) remotes.set(m[1], m[2]);
  }
  return [...remotes].map(([name, url]) => ({ name, url, host: parseRemoteUrl(url)?.host ?? null }));
}

/** リポジトリの一番上のフォルダ（Git でなければ null） */
export async function repoTop(dir: string): Promise<string | null> {
  return (await git(dir).maybe(["rev-parse", "--show-toplevel"])).trim() || null;
}

/** 新しいブランチの名前に使えるか（git の決まりと、オプションと取り違える「-」で始まる名前。リポジトリの外で確かめる） */
export async function isBranchName(name: string): Promise<boolean> {
  return !name.startsWith("-") && (await git(os.tmpdir()).ok(["check-ref-format", "--branch", name]));
}

/** 新しいブランチの名前に使えなければ Invalid（isBranchName） */
export async function assertBranchName(name: string): Promise<void> {
  if (!(await isBranchName(name))) throw new Invalid(`ブランチ名に使えない文字が入っています: ${name}`);
}
