// ワークツリー（同じリポジトリの別のブランチを、隣のフォルダに取り出す）と、作業場所の一覧・解決
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { GitWorktree } from "@shared/foundation/workplace";
import { git } from "./git";
import { branchMatcher, caseTwinProblem, gitPrefix, hasRef, isBranchName } from "./reads";
import { Invalid, NotFound } from "@/foundation/core/errors";
import { realPathOrSelf } from "@/foundation/core/system/paths";
import { timed } from "@/foundation/core/system/stallWatch";
import { ttlCache } from "@/foundation/core/system/ttlCache";

/**
 * `git worktree list --porcelain` を読む（空行で区切られた塊ごとに 1 つ。最初が本体）。
 * prefix はプロジェクトのフォルダのリポジトリの中での位置（gitPrefix）で、path はワークツリーの中の同じ位置のフォルダにする（root は一番上のまま）
 */
export function parseWorktrees(out: string, prefix = ""): GitWorktree[] {
  return out
    .split("\n\n")
    .map((block) => block.split("\n").filter(Boolean))
    .filter((lines) => lines.length > 0)
    .map((lines, i) => {
      const field = (name: string) => lines.find((l) => l === name || l.startsWith(`${name} `));
      const branch = field("branch")?.slice(7) ?? null;
      const root = field("worktree")?.slice(9) ?? "";
      return {
        path: prefix ? path.join(root, prefix) : root,
        root,
        branch: branch?.startsWith("refs/heads/") ? branch.slice(11) : branch,
        head: field("HEAD")?.slice(5) ?? "",
        main: i === 0,
        // Kickoff の消しかけの印は、利用者のロックに数えない（残ったものを画面から片付けられるように）
        locked: ![undefined, `locked ${REMOVING}`].includes(field("locked")),
        prunable: Boolean(field("prunable")),
        // フォルダの有無は読まない（純粋な読み方にしておく）。listWorktrees が folderMissing で付ける
        folder_missing: false,
      };
    });
}

/** ワークツリーの一覧の覚え（repo ごとに 1 秒。?worktree= の頼みのたびに git worktree list を流さない。作った・消した・HEAD が変わったら forgetWorktrees） */
const worktreeLists = ttlCache<string, GitWorktree[]>({ ms: 1000, max: 64 });

/**
 * ワークツリーの一覧（repo はプロジェクトのフォルダ。リポジトリの中のフォルダなら、各ワークツリーの中の同じ位置を path にする）。
 * 1 秒覚える。fresh なら覚えを捨てて取り直す（消す・消す前の確かめなど、いまの形で決めるとき）
 */
export async function listWorktrees(repo: string, { fresh = false } = {}): Promise<GitWorktree[]> {
  if (fresh) forgetWorktrees(repo);
  const list = await worktreeLists.getOrLoad(repo, async () => {
    const [out, prefix] = await Promise.all([git(repo).run(["worktree", "list", "--porcelain"]), gitPrefix(repo)]);
    return readWorktrees(out, prefix ?? "").map((w) => ({ ...w, folder_missing: folderMissing(w) }));
  });
  // 覚えた一覧を使う所が書き換えないよう、写しを返す
  return list.map((w) => ({ ...w }));
}

/** 一番上のフォルダはあるのに、作業するフォルダ（リポジトリの中のプロジェクトのフォルダ）がない（requireWorktree が 404 で断るものと同じ判定） */
const folderMissing = (w: Pick<GitWorktree, "path" | "root">) => w.path !== w.root && existsSync(w.root) && !existsSync(w.path);

/** 一覧の覚えを捨てる（ワークツリーを作った・消した・HEAD が変わったとき。worktrees の機能も呼ぶ） */
export function forgetWorktrees(repo: string): void {
  worktreeLists.invalidate(repo);
}

/** 出力を読む（同期の処理なので詰まりの見張りに名前を付ける。system/stallWatch.ts） */
const readWorktrees = timed("git:worktrees", parseWorktrees);

/** 作業場所（本体かワークツリー。path は realpath でそろえたもの） */
export interface Workplace {
  path: string;
  /** null = 本体 */
  worktree_path: string | null;
  branch: string | null;
}

/**
 * プロジェクトの本体とワークツリー（パスは realpath。片付け待ち（prunable）は除く）。Git が答えなければ本体だけ。
 * Docker の画面・AI の Docker の守り・AI の書き込み先の守りが使う
 */
export async function workplacesOf(repo: string): Promise<Workplace[]> {
  try {
    const wts = await listWorktrees(repo);
    return wts.filter((w) => !w.prunable).map((w) => ({ path: realPathOrSelf(w.path), worktree_path: w.main ? null : w.path, branch: w.branch }));
  } catch {
    return [{ path: realPathOrSelf(repo), worktree_path: null, branch: null }];
  }
}

/** フォルダのパス（作業するフォルダ = path）で、このリポジトリのワークツリーを探す（本体も含む。なければ undefined） */
export async function findWorktree(repo: string, folder: string): Promise<GitWorktree | undefined> {
  return (await listWorktrees(repo)).find((w) => w.path === folder);
}

/**
 * AI が名前で指したワークツリー（空・見つからない・フォルダの名前が 2 つに当てはまるなら undefined）。フォルダ → ブランチの名前 → フォルダの名前の順に探す:
 * 作ったあとで別のブランチに切り替えたワークツリーのフォルダの名前が、ほかのワークツリーのブランチの名前と同じことがある（AI に見せる一覧はブランチの名前）
 */
export function findNamedWorktree(list: readonly GitWorktree[], name: string | undefined): GitWorktree | undefined {
  const key = name?.trim();
  if (!key) return undefined;
  const exact = list.find((w) => w.path === key || w.root === key) ?? list.find((w) => w.branch === key);
  if (exact) return exact;
  const named = list.filter((w) => path.basename(w.root) === key);
  return named.length === 1 ? named[0] : undefined;
}

/** フォルダ dir を、いちばん深く含む作業場所（パスはどちらも realpath でそろえたもの。なければ undefined） */
export function deepestWorkplace<T extends { path: string }>(dir: string, workplaces: readonly T[]): T | undefined {
  let best: T | undefined;
  for (const w of workplaces) {
    const inside = dir === w.path || dir.startsWith(w.path.endsWith("/") ? w.path : `${w.path}/`);
    if (inside && (!best || w.path.length > best.path.length)) best = w;
  }
  return best;
}

/**
 * 作業場所の指定（?worktree= のワークツリーのフォルダ）を、このプロジェクトのワークツリーとして解決する。指定がなければ null（本体）。
 * このプロジェクトのワークツリーでなければ 400、フォルダが消えていれば（アプリの外で消された）404。
 * プロジェクトのフォルダがリポジトリの中のフォルダで、ワークツリーのブランチにそのフォルダがなければ（ブランチを切り替えたなど）、それも 404
 */
export async function requireWorktree(repo: string, worktree: string | undefined): Promise<GitWorktree | null> {
  if (!worktree) return null;
  const found = await findWorktree(repo, worktree);
  if (!found) throw new Invalid("このプロジェクトのワークツリーではありません");
  // 覚えた一覧のあとでフォルダが消されたもの（git なら prunable）も同じに断る
  if (found.prunable || !existsSync(found.root)) throw new NotFound("作業場所のフォルダが見つかりません（ワークツリーが消された可能性があります）");
  // 一覧の覚えのあとで変わることもあるので、印でなくいまのフォルダで決める
  if (folderMissing(found)) {
    throw new NotFound(`ワークツリー（${found.branch ?? found.root}）に、プロジェクトフォルダがありません（そのブランチにフォルダがまだコミットされていない可能性があります）`);
  }
  return found;
}

/** 操作するフォルダ（?worktree= があればそのワークツリー、なければ本体の repo） */
export async function resolveWorkdir(repo: string, worktree: string | undefined): Promise<string> {
  return (await requireWorktree(repo, worktree))?.path ?? repo;
}

/** リポジトリの一番上のフォルダ（実体のパス） */
export const repoTop = async (repo: string) => fs.realpath(await git(repo).text(["rev-parse", "--show-toplevel"]));

/** 新しいワークツリーを置く一番上のフォルダ（リポジトリの一番上の隣の <名前>-worktrees/<ブランチ名>。/ は - にする。作るのは worktrees の機能） */
export async function worktreeRootFor(repo: string, branch: string): Promise<string> {
  return rootIn(await repoTop(repo), branch);
}

const rootIn = (top: string, branch: string) => path.join(path.dirname(top), `${path.basename(top)}-worktrees`, branch.replace(/[\\/]+/g, "-"));

/** 決まった置き場所（worktreeRootFor）でない作業場所が使っているブランチと、その作業場所（Git は 1 つのブランチを 2 か所で取り出せない）。作業場所の答える綴りは、ブランチの名前と大文字・小文字が違うことがある（比べるのは branchMatcher） */
export async function branchesInUse(repo: string, { fresh = false } = {}): Promise<{ branch: string; worktree: GitWorktree }[]> {
  const [top, list] = await Promise.all([repoTop(repo), listWorktrees(repo, { fresh })]);
  return list.flatMap((w) => (w.branch !== null && !w.prunable && w.root !== rootIn(top, w.branch) ? [{ branch: w.branch, worktree: w }] : []));
}

/**
 * ブランチを取り出している作業場所（フォルダのない記録も。なければ null）。git branch -d / -D も取り出していれば断るが、大文字・小文字を区別して比べるので、
 * git switch Main と打った作業場所があると main を消せてしまい、そこはコミットのない状態になる。消す前にこれで見る
 */
export async function branchHolder(repo: string, branch: string): Promise<GitWorktree | null> {
  const [list, same] = await Promise.all([listWorktrees(repo, { fresh: true }), branchMatcher(repo)]);
  return list.find((w) => w.branch !== null && same(w.branch, branch)) ?? null;
}

/**
 * ブランチを、違う綴り（大文字・小文字）で取り出している作業場所（なければ null）。git は綴りのまま比べるので、同じ綴りなら断る操作
 * （2 か所で取り出す・取り出しているブランチの先を外から進める・名前を変えて合わせる）でも、違う綴りだと断らず、そこの作業ツリーを壊す
 */
export async function otherSpellingHolder(repo: string, branch: string): Promise<GitWorktree | null> {
  const [list, same] = await Promise.all([listWorktrees(repo, { fresh: true }), branchMatcher(repo)]);
  return list.find((w) => w.branch !== null && w.branch !== branch && !w.prunable && same(w.branch, branch)) ?? null;
}

/** 新しいワークツリーで作業するフォルダ（一番上は worktreeRootFor。プロジェクトのフォルダがリポジトリの中のフォルダなら、その中の同じ位置） */
export async function worktreePathFor(repo: string, branch: string): Promise<string> {
  const [root, prefix] = await Promise.all([worktreeRootFor(repo, branch), gitPrefix(repo)]);
  return prefix ? path.join(root, prefix) : root;
}

/**
 * 新しいブランチでワークツリーを作れるかの確かめ（AI の create_chat が、承認を聞く前に断るため）。作れなければ理由の文、作れれば null。
 * 断るのは、名前に使えない文字・同じ名前（大文字・小文字だけ違うものも）のブランチがある・置き場所のフォルダがある（使い回さない。AI には新しいブランチだけを作らせる）
 */
export async function newWorktreeProblem(repo: string, branch: string): Promise<string | null> {
  if (!(await isBranchName(branch))) return `ブランチの名前「${branch}」に使えない文字があります`;
  // 先に見る（区別しないディスクでは、下の確かめが「ある」と答え、どのブランチのことか伝わらない）
  const twin = await caseTwinProblem(repo, branch);
  if (twin) return twin;
  if (await hasRef(repo, `refs/heads/${branch}`)) return `同じ名前のブランチ「${branch}」がもうあります。別の名前にしてください`;
  const target = await worktreeRootFor(repo, branch);
  if (await fs.stat(target).catch(() => null)) return `ワークツリーを置くフォルダがもうあります: ${target}`;
  return null;
}

/**
 * プロジェクトのフォルダを oldRepo から newRepo に変えるときの、ワークツリーの作業場所の付け替え先（古い path → 新しい path）。
 * 同じリポジトリの中で変えたなら、同じワークツリーの中の新しいフォルダ（そのブランチになければ null）。別のリポジトリ・Git でないフォルダなら null（本体で続ける）。
 * ここにない作業場所（古いフォルダが見つからない・もう消えたワークツリー）も null にする
 */
export async function worktreeMoves(oldRepo: string, newRepo: string): Promise<Map<string, string | null>> {
  const read = (repo: string) => listWorktrees(repo).catch((): GitWorktree[] => []);
  const [before, after] = await Promise.all([read(oldRepo), read(newRepo)]);
  const sameRepo = before.length > 0 && after.length > 0 && before[0].root === after[0].root;
  const moves = new Map<string, string | null>();
  for (const w of before) {
    if (w.main) continue;
    const next = sameRepo ? after.find((n) => n.root === w.root) : undefined;
    moves.set(w.path, next && !next.prunable && (await fs.stat(next.path).catch(() => null))?.isDirectory() ? next.path : null);
  }
  forgetWorktrees(oldRepo);
  forgetWorktrees(newRepo);
  return moves;
}

/** ワークツリーを作る・消す Git の時間切れ（ミリ秒）。ファイルの多いリポジトリや node_modules では、ふつうの 30 秒を超える。途中で切ると、中身の欠けたワークツリーが残る */
export const WORKTREE_TIMEOUT_MS = 10 * 60_000;

/** 消し始めたことを覚えるロックの理由（Git の中に残るので、途中でアプリが終了しても、欠けたのが Kickoff の消しかけだと分かる） */
const REMOVING = "kickoff-removing";

/**
 * 途中で切れたワークツリーか: adding = 作っている途中（git worktree add は、取り出し終えるまで「initializing」のロックを付ける）・removing = removeWorktree が消している途中。
 * どちらでもなければ null（利用者のロックは理由が違う）。root はワークツリーの一番上のフォルダ
 */
export async function cutOffWorktree(repo: string, root: string): Promise<"adding" | "removing" | null> {
  const blocks = (await git(repo).run(["worktree", "list", "--porcelain"], { env: { LC_ALL: "C" } })).split("\n\n").map((block) => block.split("\n"));
  const lines = blocks.find((block) => block.includes(`worktree ${root}`)) ?? [];
  if (lines.includes("locked initializing")) return "adding";
  return lines.includes(`locked ${REMOVING}`) ? "removing" : null;
}

/** 消しかけの印を外す（もう消さないと決めたとき。残すと、利用者が片付けるときに「ロックされている」と断られる） */
export async function releaseRemoving(repo: string, target: string): Promise<void> {
  const worktree = (await listWorktrees(repo, { fresh: true })).find((w) => w.path === target);
  if (worktree && (await cutOffWorktree(repo, worktree.root)) === "removing") await git(repo).run(["worktree", "unlock", worktree.root]);
  forgetWorktrees(repo);
}

/**
 * ワークツリーを消す（本体は消せない。force: コミットしていない変更があっても消す。halfMade: 作っている途中のロックが残っていても消す）。作りかけを取り消すときに使う（利用者の片付けは、ゴミ箱へ移す worktrees の WorktreeRemover）。
 * force なら、途中で切れてももう一度呼べば続きから消せるよう、消し始めの印を付ける（切れた・消せなかったら残る。もう消さないなら releaseRemoving）。
 * deleteBranch なら、取り出していたブランチも -D で消す（プッシュしていないコミットがあっても消すので、確かめてから呼ぶ）
 */
export async function removeWorktree(repo: string, target: string, { force = false, halfMade = false, deleteBranch = false } = {}): Promise<GitWorktree[]> {
  const worktree = (await listWorktrees(repo, { fresh: true })).find((w) => w.path === target);
  if (!worktree) throw new NotFound("ワークツリーが見つかりません");
  if (worktree.main) throw new Invalid("本体のフォルダは消せません");
  const { root, branch } = worktree;
  const unlocked = halfMade || (force && ((await cutOffWorktree(repo, root)) === "removing" || (await git(repo).ok(["worktree", "lock", "--reason", REMOVING, root]))));
  // 「.git」から消えていると、git worktree remove は「ワークツリーではない」と断る（フォルダごとなければ通る）
  if (unlocked && !existsSync(path.join(root, ".git"))) await fs.rm(root, { recursive: true, force: true });
  await git(repo, { timeout: WORKTREE_TIMEOUT_MS }).run(["worktree", "remove", ...(force || unlocked ? ["--force"] : []), ...(unlocked ? ["--force"] : []), root]);
  forgetWorktrees(repo);
  if (deleteBranch && branch) await git(repo).run(["branch", "-D", branch]);
  return listWorktrees(repo);
}
