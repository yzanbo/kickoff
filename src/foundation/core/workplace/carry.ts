// コミットしていない変更を、作業場所から新しいワークツリーへ持っていく。
// git stash を使う: まだ Git にないファイルも持っていき（-u）、Git で無視しているものは持っていかず、ステージしたかどうかも保つ（apply --index）。
// stash の一覧はリポジトリのすべての作業場所で共有なので、印（メッセージ）と中身の ID で自分の項目を見分け、位置（stash@{n}）を決め打ちしない
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileNames } from "@shared/foundation/fileNames";
import { GIT_OPERATION_LABELS } from "@shared/foundation/gitOperation";
import { git, nulList, type Git } from "./git";
import { gitOperation } from "./operation";
import { foldsCase, gitPrefix, readStashes, repoTop } from "./reads";

/** 持っていく途中の変更（stash の項目の ID と、見分ける印）。deleted = git add したあとに消した新しいファイル（消したことは退避に入らない。リポジトリの一番上からのパス） */
export interface CarriedChanges {
  sha: string;
  tag: string;
  deleted: string[];
}

/**
 * dir のコミットしていない変更を持っていけない理由（持っていける・変更がなければ null）。
 * マージなどの途中では、git stash が変更だけを外して途中の印（MERGE_HEAD など）を残す。次のコミットが、相手の中身のないマージになるので断る。
 * git stash は範囲を「.」に絞っても、範囲の外でステージした変更まで退避に入れる。持っていく一覧に出ず、元の場所にも残って二重になるので断る
 */
export async function carryRefusal(dir: string): Promise<string | null> {
  const { files, nested } = await changesIn(dir);
  if (files.length === 0) return null;
  const operation = await gitOperation(dir);
  if (operation) return `${GIT_OPERATION_LABELS[operation]}の途中なので、コミットしていない変更を持っていけません。変更の画面で「続ける」か「取りやめる」を押して終えてから、やり直してください`;
  const unresolved = await unresolvedFiles(dir);
  if (unresolved.length > 0) return `ぶつかったまま解決していないファイルがあるので、コミットしていない変更を持っていけません: ${fileNames(unresolved)}。中身を直し、変更の画面で解決済みにしてからやり直してください`;
  const top = git((await repoTop(dir)) ?? dir);
  const intended = await diffNames(top, "--diff-filter=A");
  if (intended.length > 0) return `中身をまだステージしていない新しいファイル（git add -N）があり、Git の退避が受け付けないので、コミットしていない変更を持っていけません: ${fileNames(intended)}。変更の画面でステージしてからやり直してください`;
  const recased = await caseRenames(top);
  if (recased.length > 0) return `大文字・小文字だけを変えた名前の変更があり、Git の退避が受け付けないので、コミットしていない変更を持っていけません: ${fileNames(recased)}。先にコミットするか、名前を戻してからやり直してください`;
  const swapped = await swappedFiles(top, dir);
  if (swapped.length > 0) return `ファイルを同じ名前のフォルダに、またはフォルダをリンクに置き換えた変更があり、Git の退避では元のとおりに戻せないので、コミットしていない変更を持っていけません: ${fileNames(swapped)}。先にコミットするか、置き換えを戻してからやり直してください`;
  const kept = await keptFiles(top);
  if (kept.length > 0) return `Git の管理から外したのに、同じ名前のファイルが残っているもの（git rm --cached など）があり、Git の退避では元のとおりに戻せないので、コミットしていない変更を持っていけません: ${fileNames(kept)}。先にコミットするか、ステージを外してからやり直してください`;
  const replaced = nested.filter((folder) => files.some((file) => file.startsWith(`${folder}/`)));
  if (replaced.length > 0) return `別の Git リポジトリに置き換わったフォルダの中に、コミットしていない変更があり、分けて退避できないので、持っていけません: ${fileNames(replaced)}。先にコミットするか、そのリポジトリをほかの場所へ移してからやり直してください`;
  if (await onlyStaged(dir)) return `変更がステージの中だけにあり、ファイルの中身は最後のコミットと同じなので、Git の退避が受け付けず、コミットしていない変更を持っていけません: ${fileNames(files)}。ステージを外すか、コミットしてからやり直してください`;
  const prefix = await gitPrefix(dir);
  if (!prefix) return null;
  const staged = await git(dir).nul(["diff", "--cached", "--name-only", "--no-renames", "--no-relative", "-z"]);
  const outside = staged.filter((file) => !file.startsWith(`${prefix}/`));
  if (outside.length === 0) return null;
  return `プロジェクトのフォルダ（${prefix}）の外に、ステージした変更があるので、コミットしていない変更を持っていけません: ${fileNames(outside)}。ステージを外すか、コミットしてからやり直してください`;
}

/** 退避の操作に付ける設定。git stash は中で git apply を使うので、利用者の apply.whitespace が fix だと行末の空白が勝手に消え、error だとその行を変えただけで失敗する */
export const STASH_CONFIG = ["-c", "apply.whitespace=nowarn"];

/** ステージした、大文字・小文字だけの名前の変更（「前 → 後」。区別しないディスクでは、git stash が前の名前を書き戻せずに失敗する） */
async function caseRenames(top: Git): Promise<string[]> {
  if (!(await foldsCase(await top.text(["rev-parse", "--show-toplevel"])))) return [];
  const [deleted, added] = await Promise.all([diffNames(top, "--cached", "--diff-filter=D"), diffNames(top, "--cached", "--diff-filter=A")]);
  const before = new Map(deleted.map((name) => [name.toLowerCase(), name]));
  return added.flatMap((name) => (before.has(name.toLowerCase()) ? [`${before.get(name.toLowerCase())} → ${name}`] : []));
}

/**
 * 消えたファイルのうち、同じ名前のフォルダになったもの（git add していないと、消したことが退避に入らず、戻すときにフォルダが消える）と、
 * 上のフォルダがリンクになったもの（リンクの先を見ることになるので、git stash が失敗する。ステージしていても同じ）。dir の外のステージしていない変更は、持っていかないので数えない
 */
async function swappedFiles(top: Git, dir: string): Promise<string[]> {
  const root = await top.text(["rev-parse", "--show-toplevel"]);
  const [unstaged, staged] = await Promise.all([diffNames(git(dir), "--diff-filter=D", "--", "."), diffNames(top, "--cached", "--diff-filter=D")]);
  const folders = await Promise.all(unstaged.map((file) => fs.lstat(path.join(root, file)).then((stat) => stat.isDirectory(), () => false)));
  const gone = [...new Set([...unstaged, ...staged])];
  const links = new Map<string, Promise<boolean>>();
  const underLink = async (file: string): Promise<boolean> => {
    const parent = path.posix.dirname(file);
    if (parent === ".") return false;
    const found = links.get(parent) ?? fs.lstat(path.join(root, parent)).then((stat) => stat.isSymbolicLink(), () => false).then((link) => link || underLink(parent));
    links.set(parent, found);
    return found;
  };
  const linked = await Promise.all(gone.map(underLink));
  const swapped = new Set([...unstaged.filter((_, i) => folders[i]), ...gone.filter((_, i) => linked[i])]);
  return gone.filter((file) => swapped.has(file));
}

/** 索引から消したのに、作業ツリーに残っているファイル（git stash は「もとからあるファイル」と「新しいファイル」の両方に入れ、戻すときに「もうある」と失敗する） */
async function keptFiles(top: Git): Promise<string[]> {
  const root = await top.text(["rev-parse", "--show-toplevel"]);
  const removed = await diffNames(top, "--cached", "--diff-filter=D");
  // 同じ名前のフォルダに置き換わったものは、別のものとして戻せる
  const found = await Promise.all(removed.map((file) => fs.lstat(path.join(root, file)).then((stat) => !stat.isDirectory(), () => false)));
  return removed.filter((_, i) => found[i]);
}

/** dir の中の変更がステージにだけあり、作業ツリーは HEAD と同じか（git stash は作業ツリーの差から外す中身を作るので、差がないと失敗する） */
async function onlyStaged(dir: string): Promise<boolean> {
  const here = git(dir);
  const [changed, created] = await Promise.all([diffNames(here, "HEAD", "--", "."), here.nul(["ls-files", "--others", "--exclude-standard", "-z", "--", "."])]);
  // 「/」で終わるのは中の別のリポジトリ（退避に入れない）
  return changed.length === 0 && created.every((name) => name.endsWith("/"));
}

/**
 * 差のあるファイル（リポジトリの一番上からのパス。top = 一番上で動かす git）。
 * サブモジュールは比べない: 中の変更は退避に入らず元の場所に残り、移した先ではまだ取ってきていないので、入ったかを決められない
 */
export const diffNames = (top: Git, ...args: string[]): Promise<string[]> => top.nul(["diff", "--name-only", "--no-renames", "--no-relative", "--ignore-submodules=all", "-z", ...args]);

/** いまのステージの中身が、指したコミットと違うファイル。索引を作り直すときに使うので、diffNames と違ってサブモジュールの指す先も入れる */
export const stagedNames = (top: Git, ...args: string[]): Promise<string[]> => diffNames(top, "--ignore-submodules=none", "--cached", ...args);

/** 未解決（ぶつかったまま）のファイル（リポジトリ全体。一番上からのパス） */
export async function unresolvedFiles(dir: string): Promise<string[]> {
  return git((await repoTop(dir)) ?? dir).nul(["diff", "--name-only", "--diff-filter=U", "--no-relative", "-z"]);
}

/** 持っていった変更を、元の場所 dir に戻す（ステージしたかどうかも保つ。退避に入れるのは carryStash.ts、新しいワークツリーへ入れるのは carryApply.ts） */
export async function applyCarry(dir: string, carried: CarriedChanges): Promise<void> {
  const top = git((await repoTop(dir)) ?? dir, { timeout: 120_000 });
  const others = await stagedByOthers(top);
  try {
    await top.run([...STASH_CONFIG, "stash", "apply", "--index", carried.sha]);
  } catch (e) {
    if (others) await restage(top, others).catch(() => {});
    throw e;
  }
  await dropRevived(dir, carried);
}

/** 待つ間にほかのチャットがステージしたもの（なければ null）。git stash apply --index は、失敗するとステージを最後のコミットへ戻してしまうので、先に控える */
async function stagedByOthers(top: Git): Promise<{ tree: string; files: string[] } | null> {
  const files = await stagedNames(top, "HEAD");
  const tree = files.length > 0 ? (await top.maybe(["write-tree"])).trim() : "";
  return tree === "" ? null : { tree, files };
}

/** 一度に git へ渡すファイルの数（引数の長さの上限に当たらない数） */
const RESTAGE_FILES = 500;

/** 控えたステージの中身を戻す。ぶつかったまま残ったファイルには、未解決の印があるので触らない */
async function restage(top: Git, { tree, files }: { tree: string; files: string[] }): Promise<void> {
  const unresolved = new Set(await diffNames(top, "--diff-filter=U"));
  await stageFrom(top, tree, files.filter((file) => !unresolved.has(file)));
}

/** files のステージの中身だけを、tree（コミットでもよい）のものにする（ほかのファイルのステージと、作業ツリーは変えない） */
export async function stageFrom(top: Git, tree: string, files: readonly string[]): Promise<void> {
  for (let i = 0; i < files.length; i += RESTAGE_FILES) await top.run(["--literal-pathspecs", "restore", `--source=${tree}`, "--staged", "--", ...files.slice(i, i + RESTAGE_FILES)]);
}

/** 同じファイルか、片方がもう片方の上のフォルダになるものがあるか（ステージには、同じ名前のファイルとフォルダを一緒に入れられない） */
export function pathsOverlap(a: readonly string[], b: readonly string[]): boolean {
  const covers = (files: readonly string[]) => new Set(files.flatMap((file) => file.split("/").map((_, i, parts) => parts.slice(0, i + 1).join("/"))));
  const [aboveA, aboveB] = [covers(a), covers(b)];
  return a.some((file) => aboveB.has(file)) || b.some((file) => aboveA.has(file));
}

/** 退避に入れたときにステージしてあったファイル（サブモジュールの指す先も） */
export const stagedIn = (top: Git, sha: string): Promise<string[]> => diffNames(top, "--ignore-submodules=none", `${sha}^1`, `${sha}^2`);

/** 退避にあるファイルの全部（ステージだけにあったもの・まだ git add していない新しいものも。リポジトリの一番上からのパス） */
export async function carriedFiles(dir: string, { sha }: Pick<CarriedChanges, "sha">): Promise<string[]> {
  const top = git((await repoTop(dir)) ?? dir);
  const [work, staged, untracked] = await Promise.all([diffNames(top, `${sha}^1`, sha), stagedIn(top, sha), top.maybe(["ls-tree", "-r", "--name-only", "-z", `${sha}^3`])]);
  return [...new Set([...work, ...staged, ...nulList(untracked)])];
}

/** git add したあとに消した新しいファイル（ステージにだけある） */
export async function deletedAfterAdd(dir: string): Promise<string[]> {
  const top = git((await repoTop(dir)) ?? dir);
  const [added, gone] = await Promise.all([diffNames(top, "--cached", "--diff-filter=A", "HEAD"), diffNames(top, "--diff-filter=D")]);
  const absent = new Set(gone);
  return added.filter((file) => absent.has(file));
}

/** deleted のファイルは、退避を入れると作業ツリーに現れる。消してあった元のとおりにする（中身はステージに残る） */
export async function dropRevived(dir: string, { deleted }: Pick<CarriedChanges, "deleted">): Promise<void> {
  if (deleted.length === 0) return;
  const root = (await repoTop(dir)) ?? dir;
  const top = git(root);
  // 移した先にもともとあるファイルと、ほかの誰かが書いた違う中身は消さない
  const [added, rewritten] = await Promise.all([diffNames(top, "--cached", "--diff-filter=A", "HEAD"), diffNames(top)]);
  const [fresh, other] = [new Set(added), new Set(rewritten)];
  for (const file of deleted) if (fresh.has(file) && !other.has(file)) await fs.rm(path.join(root, file), { force: true });
}

/** ステージしたときの中身が、作業ツリーの中身とも元のコミットとも違うファイル（ステージなしで入れると、その中身はどこにも入らない） */
export async function stageOnlyFiles(dir: string, { sha }: Pick<CarriedChanges, "sha">): Promise<string[]> {
  const top = git((await repoTop(dir)) ?? dir);
  const [staged, differs] = await Promise.all([diffNames(top, `${sha}^1`, `${sha}^2`), diffNames(top, `${sha}^2`, sha)]);
  const later = new Set(differs);
  return staged.filter((file) => later.has(file));
}

/**
 * 持っていく変更のうち、dir にいまその中身で入っていないファイル（リポジトリの一番上からのパス。消したはずなのに残っているものも）。
 * tracked = もとからあるファイルと git add 済みの新しいファイル / untracked = まだ git add していない新しいファイル
 */
export async function carryMissing(dir: string, { sha, deleted }: Pick<CarriedChanges, "sha" | "deleted">): Promise<{ tracked: string[]; untracked: string[] }> {
  // git diff の名前はリポジトリの一番上から数えるので、そこで動かす
  const top = git((await repoTop(dir)) ?? dir);
  const [carried, differs] = await Promise.all([diffNames(top, `${sha}^1`, sha), diffNames(top, sha)]);
  // deleted は、退避にはあっても、入れたあとは作業ツリーにないのが元のとおり
  const now = new Set(differs.filter((file) => !deleted.includes(file)));
  return { tracked: carried.filter((file) => now.has(file)), untracked: await untrackedMissing(top, sha) };
}

/** 退避にある、まだ git add していなかった新しいファイル（3 つ目の親）のうち、作業ツリーの中身と違うもの。別の索引に読み込んで比べる（改行の変換やリンクを git に任せる） */
export async function untrackedMissing(top: Git, sha: string): Promise<string[]> {
  if (!(await top.ok(["rev-parse", "--verify", "-q", `${sha}^3`]))) return [];
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "kickoff-carry-"));
  try {
    const env = { GIT_INDEX_FILE: path.join(work, "index") };
    await top.run(["read-tree", `${sha}^3`], { env });
    return nulList(await top.run(["diff", "--name-only", "--no-renames", "--no-relative", "-z"], { env }));
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
}

/** git status の行（--porcelain=v2）の、パスより前にある欄の数（1 = ふつうの変更 / 2 = 名前の変更 / u = 未解決 / ? = まだ Git にない） */
const STATUS_FIELDS: Record<string, number> = { "1": 8, "2": 9, u: 10, "?": 1 };

/**
 * dir の中のコミットしていない変更（移す前の確かめに出す。リポジトリの一番上からのパス）。files = 持っていくファイル /
 * submodules = 変更のあるサブモジュール（git stash は中の変更も進んだコミットも退避に入れないので、元の場所に残る）と、中の別のリポジトリ
 */
export async function carryChanges(dir: string): Promise<{ files: string[]; submodules: string[] }> {
  const { files, submodules, nested } = await changesIn(dir);
  return { files, submodules: [...submodules, ...nested] };
}

/** carryChanges の中身。nested = 中にある別の Git リポジトリ（git add していない。退避に入れると、中身のない「指す先」だけになり、コミットがなければ退避が失敗する） */
export async function changesIn(dir: string): Promise<{ files: string[]; submodules: string[]; nested: string[] }> {
  const parts = await git(dir).nul(["status", "--porcelain=v2", "-z", "--untracked-files=all", "--", "."]);
  const files: string[] = [];
  const submodules: string[] = [];
  const nested: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const fields = parts[i].split(" ");
    const [kind, , sub = ""] = fields;
    if (!(kind in STATUS_FIELDS)) continue;
    const name = fields.slice(STATUS_FIELDS[kind]).join(" ");
    // --untracked-files=all でもフォルダのまま出るのは、中が別のリポジトリのときだけ
    if (kind === "?" && name.endsWith("/")) nested.push(name.slice(0, -1));
    else (kind !== "?" && sub.startsWith("S") ? submodules : files).push(name);
    // 名前の変更は元の名前が続くので読み飛ばす
    if (kind === "2") i++;
  }
  return { files, submodules, nested };
}

/** 印の付いた退避の ID（なければ null） */
export async function findStash(dir: string, tag: string): Promise<string | null> {
  return (await readStashes(dir)).find((s) => s.message.endsWith(tag))?.sha ?? null;
}
