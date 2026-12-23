// 持っていく変更を退避に入れる。git stash push は、退避を作ってから変更を外すので、途中で失敗すると（ロックしたファイルがあるなど）
// 退避は残り、外し終えた分だけが作業ツリーから消えている。そのときは入れる前へ戻す
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import { carryMissing, changesIn, diffNames, findStash, type CarriedChanges } from "./carry";
import { git, nulList, type Git } from "./git";
import { headSha, repoTop, shaOf } from "./reads";
import { dropStash } from "./stashes";

/** 退避に入れた変更。left = 作業ツリーから外せず、元の場所にも残っている新しいファイル（書き込めないフォルダの中など。git stash は成功と答える。リポジトリの一番上からのパス） */
export interface StashedChanges extends CarriedChanges {
  left: string[];
}

/** 退避に入れるのに失敗し、作業ツリーも元に戻しきれなかった（変更は退避 carried にある。files = 戻らなかったファイル。調べられなければ空） */
export class HalfStashed extends Error {
  constructor(
    message: string,
    readonly carried: CarriedChanges,
    readonly files: string[],
  ) {
    super(message);
  }
}

/**
 * dir（プロジェクトのフォルダ。リポジトリの中のフォルダならその中だけ）のコミットしていない変更を stash に入れ、作業ツリーから外す。
 * 持っていける変更がなければ（サブモジュール・別のリポジトリの中だけなら）null。label = 退避の一覧に出す名前（ぶつかったときは控えとして残るため）。
 * 途中で失敗したら作業ツリーを元に戻し、退避を消して投げる。戻しきれなければ、退避を残して HalfStashed を投げる
 */
export async function stashForCarry(dir: string, label = "Kickoff の控え"): Promise<StashedChanges | null> {
  const { files, nested } = await changesIn(dir);
  if (files.length === 0) return null;
  const tag = `kickoff-carry-${randomUUID()}`;
  try {
    await git(dir, { timeout: 120_000 }).run(["stash", "push", "--include-untracked", "-m", `${label} ${tag}`, "--", ".", ...nested.map((name) => `:(top,exclude,literal)${name}`)]);
  } catch (e) {
    const made = await findStash(dir, tag);
    if (made) await undoHalfStash(dir, { sha: made, tag }, errorMessage(e));
    throw e;
  }
  const sha = await findStash(dir, tag);
  // 入れたのに見つからないときは、手で探せるように印を書く（変更は作業ツリーからもう外れている）
  if (!sha) throw new Error(`持っていく変更を入れた退避「${tag}」が見つかりません`);
  return { sha, tag, left: await notRemoved(dir, sha) };
}

async function notRemoved(dir: string, sha: string): Promise<string[]> {
  const root = (await repoTop(dir)) ?? dir;
  const untracked = nulList(await git(root).maybe(["ls-tree", "-r", "--name-only", "-z", `${sha}^3`]));
  const gone = new Set(await absent(root, untracked));
  return untracked.filter((file) => !gone.has(file));
}

async function undoHalfStash(dir: string, carried: CarriedChanges, reason: string): Promise<void> {
  const left = await restoreHalfStashed(dir, carried).catch(() => null);
  if (left === null || left.length > 0) throw new HalfStashed(reason, carried, left ?? []);
  await dropStash(dir, carried.sha).catch(() => {});
}

/**
 * 外れてしまった変更を、退避から作業ツリーへ戻す（ステージの状態も）。戻せなかったファイル（リポジトリの一番上からのパス）を返す。
 * git stash apply は使えない（外れずに残った変更があると、上書きになるので断られる）。待つ間にほかのチャットが書き換えたファイルには触らない
 */
async function restoreHalfStashed(dir: string, carried: Pick<CarriedChanges, "sha">): Promise<string[]> {
  const root = (await repoTop(dir)) ?? dir;
  const top = git(root, { timeout: 120_000 });
  const { sha } = carried;
  // 待つ間にほかのチャットがコミットしていれば、入れたときのステージの中身はもう古い。戻すとそのコミットを打ち消す変更になるので、何も触らない
  if ((await headSha(root)) !== (await shaOf(root, `${sha}^1`))) return leftOf(dir, carried);
  // 退避の 2 つ目の親は、入れたときのステージの中身そのもの。ただの read-tree だと、索引の印（一部だけ取り出す設定の範囲外・skip-worktree・assume-unchanged）が
  // 外れ、-m だと、外しかけの変更が残っているので断られる。--reset も、-u を付けなければ作業ツリーは変えない
  await top.run(["read-tree", "--reset", `${sha}^2`]);
  const { tracked, untracked } = await carryMissing(dir, carried);
  const [rewritten, deleted] = await Promise.all([diffNames(top, `${sha}^1`), diffNames(top, "--diff-filter=D", `${sha}^1`, sha)]);
  // 外す途中で消したまま、コミットの中身を書く前に止まったファイルもある
  const gone = await absent(root, tracked);
  const untouched = tracked.filter((file) => gone.includes(file) || !rewritten.includes(file));
  await restoreFiles(top, sha, untouched.filter((file) => !deleted.includes(file)));
  for (const file of untouched.filter((f) => deleted.includes(f))) await fs.rm(path.join(root, file), { force: true });
  await restoreFiles(top, `${sha}^3`, await absent(root, untracked));
  return leftOf(dir, carried);
}

async function leftOf(dir: string, carried: Pick<CarriedChanges, "sha">): Promise<string[]> {
  const { tracked, untracked } = await carryMissing(dir, carried);
  return [...tracked, ...untracked];
}

/** source のコミットの中身を、作業ツリーにだけ書く。名前は多くなりうるので、引数でなくファイルで渡す */
async function restoreFiles(top: Git, source: string, files: readonly string[]): Promise<void> {
  if (files.length === 0) return;
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "kickoff-carry-"));
  try {
    const list = path.join(work, "files");
    await fs.writeFile(list, files.join("\0"));
    const restore = ["--literal-pathspecs", "restore", `--source=${source}`, "--worktree"];
    if (await top.ok([...restore, `--pathspec-from-file=${list}`, "--pathspec-file-nul"])) return;
    // 書けないファイルが 1 つあると、残りも書かずに止まる。どれが戻らなかったかは、呼ぶ側が中身で調べる
    for (const file of files) await top.ok([...restore, "--", file]);
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
}

async function absent(root: string, files: readonly string[]): Promise<string[]> {
  const found = await Promise.all(files.map((file) => fs.lstat(path.join(root, file)).then(() => true, () => false)));
  return files.filter((_, i) => !found[i]);
}
