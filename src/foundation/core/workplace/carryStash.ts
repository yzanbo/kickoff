// 持っていく変更を退避に入れる。git stash push は、退避を作ってから変更を外すので、途中で失敗すると（ロックしたファイルがあるなど）
// 退避は残り、外し終えた分だけが作業ツリーから消えている。そのときは入れる前へ戻す
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import { fileNames } from "@shared/foundation/fileNames";
import { limiter } from "@/foundation/core/system/limiter";
import { carryMissing, changesIn, deletedAfterAdd, diffNames, findStash, STASH_CONFIG, stageFrom, stagedIn, stageOnlyFiles, untrackedMissing, type CarriedChanges } from "./carry";
import { keepCarryBackup } from "./carryBackup";
import { git, nulList, type Git } from "./git";
import { gitPrefix, headSha, repoTop, shaOf } from "./reads";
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
 * onStart は、退避に入れる直前に、退避の名前などを伝える（途中でアプリが終了しても、あとで探して戻せるように）。
 * 途中で失敗したら作業ツリーを元に戻し、退避を消して投げる。戻しきれなければ、退避を残して HalfStashed を投げる
 */
export async function stashForCarry(dir: string, label = "Kickoff の控え", onStart?: (carry: Pick<CarriedChanges, "tag" | "deleted">) => void): Promise<StashedChanges | null> {
  const { files, nested } = await changesIn(dir);
  if (files.length === 0) return null;
  const tag = `kickoff-carry-${randomUUID()}`;
  const deleted = await deletedAfterAdd(dir);
  // 一番上で動かす: dir の中が新しいファイルだけだと、git は空になった dir ごと消すので、dir では次の git を起こせない
  const root = (await repoTop(dir)) ?? dir;
  const prefix = await gitPrefix(dir);
  const scope = prefix ? `:(top,literal)${prefix}` : ".";
  onStart?.({ tag, deleted });
  const found = () => findStash(root, tag).catch(() => null);
  try {
    await git(root, { timeout: 120_000 }).run([...STASH_CONFIG, "stash", "push", "--include-untracked", "-m", `${label} ${tag}`, "--", scope, ...nested.map((name) => `:(top,exclude,literal)${name}`)]);
  } catch (e) {
    await fs.mkdir(dir, { recursive: true });
    const made = await found();
    if (made) await undoHalfStash(dir, { sha: made, tag, deleted }, errorMessage(e));
    throw e;
  }
  await fs.mkdir(dir, { recursive: true });
  const sha = await found();
  // 入れたのに見つからないときは、手で探せるように印を書く（変更は作業ツリーからもう外れている）
  if (!sha) throw new Error(`持っていく変更を入れた退避「${tag}」が見つかりません。履歴の退避にあれば、「戻す」で元に戻せます`);
  const carried = { sha, tag, deleted };
  try {
    return { ...carried, left: await settled(dir, carried, files) };
  } catch (e) {
    // 変更はもう作業ツリーから外れているので、どの失敗でも元に戻すか、退避の名前を伝える
    await undoHalfStash(dir, carried, errorMessage(e));
    throw e;
  }
}

/** 退避に入れたあとの確かめ。元のとおりに戻せない退避なら投げ、戻せるなら、元の場所に残った新しいファイルを返す */
async function settled(dir: string, { sha }: CarriedChanges, files: readonly string[]): Promise<string[]> {
  // コミットの中身のままでも「変更あり」と出るファイルが残っていると、退避は、入れるのも戻すのも「上書きになる」と断られる
  const stuck = await stillChanged(dir, files);
  if (stuck.length > 0) {
    throw new Error(`最後のコミットの中身のままでも「変更あり」と出るファイルがあり、Git の退避では元のとおりに戻せないので、コミットしていない変更を持っていけません: ${fileNames(stuck)}。改行などの決まり（.gitattributes）に合わせて、先にコミットしてからやり直してください`);
  }
  return notRemoved(dir, sha);
}

/** 退避に入れたのに、まだ変更ありと出るファイル（before = 入れる前に変更のあったファイル。待つ間にほかのチャットが書いたものは数えない） */
async function stillChanged(dir: string, before: readonly string[]): Promise<string[]> {
  const now = new Set(await diffNames(git(dir), "HEAD", "--", "."));
  return before.filter((file) => now.has(file));
}

/** 退避に入れたのに、同じ中身のまま作業ツリーに残っている新しいファイル */
async function notRemoved(dir: string, sha: string): Promise<string[]> {
  const root = (await repoTop(dir)) ?? dir;
  const top = git(root);
  const untracked = nulList(await top.maybe(["ls-tree", "-r", "--name-only", "-z", `${sha}^3`]));
  if ((await absent(root, untracked)).length === untracked.length) return [];
  const missing = new Set(await untrackedMissing(top, sha));
  return untracked.filter((file) => !missing.has(file));
}

async function undoHalfStash(dir: string, carried: CarriedChanges, reason: string): Promise<void> {
  const left = await restoreStashed(dir, carried).catch(() => null);
  if (left === null || left.length > 0) throw new HalfStashed(reason, carried, left ?? []);
  // 時間切れで止めた git stash の子が、戻したあとで変更を外すことがある。退避の一覧からは消しても、しばらくは戻せるようにする
  const madeAt = Number(await git(dir).maybe(["show", "-s", "--format=%ct", carried.sha])) * 1000;
  if (madeAt > 0) await keepCarryBackup(dir, carried.sha, madeAt).catch(() => {});
  await dropStash(dir, carried.sha).catch(() => {});
}

/**
 * 外れてしまった変更を、退避から作業ツリーへ戻す（ステージの状態も。いまのステージの中身は、keepStaged なら退避にないファイルの分を残し、省けば捨てる）。戻せなかったファイル（リポジトリの一番上からのパス）を返す。
 * git stash apply は、外れずに残った変更があると、上書きになるので 1 つも入れずに断る。待つ間にほかのチャットが書き換えたファイルには触らない
 */
export async function restoreStashed(dir: string, carried: Pick<CarriedChanges, "sha" | "deleted">, { keepStaged = false } = {}): Promise<string[]> {
  const root = (await repoTop(dir)) ?? dir;
  const top = git(root, { timeout: 120_000 });
  const { sha } = carried;
  // 待つ間にほかのチャットがコミットしていれば、入れたときのステージの中身はもう古い。戻すとそのコミットを打ち消す変更になるので、何も触らない。
  // 作業ツリーがそろっていても、ステージだけにあった中身が索引から消えていれば、戻せていない
  if ((await headSha(root)) !== (await shaOf(root, `${sha}^1`))) {
    const [left, stageOnly, unlike] = await Promise.all([leftOf(dir, carried), stageOnlyFiles(dir, carried), diffNames(top, "--cached", `${sha}^2`)]);
    return [...new Set([...left, ...[...stageOnly, ...carried.deleted].filter((file) => unlike.includes(file))])];
  }
  // 退避の 2 つ目の親は、入れたときのステージの中身そのもの。ただの read-tree だと、索引の印（一部だけ取り出す設定の範囲外・skip-worktree・assume-unchanged）が
  // 外れ、-m だと、外しかけの変更が残っているので断られる。--reset も、-u を付けなければ作業ツリーは変えない
  if (keepStaged) await stageFrom(top, `${sha}^2`, await stagedIn(top, sha));
  else await top.run(["read-tree", "--reset", `${sha}^2`]);
  const { tracked, untracked } = await carryMissing(dir, carried);
  const [rewritten, deleted] = await Promise.all([diffNames(top, `${sha}^1`), diffNames(top, "--diff-filter=D", `${sha}^1`, sha)]);
  // 外す途中で消したまま、コミットの中身を書く前に止まったファイルもある
  const gone = await absent(root, tracked);
  // 「変更あり」と出ても、中身がコミットのままなら、誰も書き換えていない（改行の決まりをあとから変えたファイルなど）
  const asCommitted = await sameAs(top, `${sha}^1`, tracked.filter((file) => rewritten.includes(file) && !gone.includes(file)), ["--no-filters"]);
  const untouched = tracked.filter((file) => gone.includes(file) || asCommitted.has(file) || !rewritten.includes(file));
  // git add した削除は、いま索引にないので、作業ツリーに残っていても違いに出てこない
  const outOfIndex = deleted.filter((file) => !tracked.includes(file));
  const already = await absent(root, outOfIndex);
  const revived = await sameAs(top, `${sha}^1`, outOfIndex.filter((file) => !already.includes(file)));
  for (const file of [...untouched.filter((f) => deleted.includes(f)), ...revived]) await fs.rm(path.join(root, file), { force: true });
  // 消すほうを先に済ませる（同じ名前のファイルとフォルダを入れ替えた変更では、消したあとでないと書けない）
  await restoreFiles(top, sha, await writable(root, untouched.filter((file) => !deleted.includes(file))));
  await restoreFiles(top, `${sha}^3`, await writable(root, await absent(root, untracked)));
  return leftOf(dir, carried);
}

/** ファイルごとに git を動かして比べるとき、同時に動かす数 */
const COMPARE_RUNS = 8;

/** 作業ツリーの中身がコミットの中身と同じファイル（options に --no-filters を付ければ、改行などを変換せずに比べる） */
async function sameAs(top: Git, commit: string, files: readonly string[], options: readonly string[] = []): Promise<Set<string>> {
  const limited = limiter(COMPARE_RUNS);
  const same = await Promise.all(
    files.map((file) =>
      limited(async () => {
        const here = await top.maybe(["hash-object", ...options, "--", file]);
        return here !== "" && here === (await top.maybe(["rev-parse", "--verify", "-q", `${commit}:${file}`]));
      }),
    ),
  );
  return new Set(files.filter((_, i) => same[i]));
}

async function leftOf(dir: string, carried: Pick<CarriedChanges, "sha" | "deleted">): Promise<string[]> {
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

/** 書いても、ほかのチャットのものを消さないファイル。git restore は、上のフォルダと同じ名前のファイルや、同じ名前のフォルダがあると、中身ごと消して書く */
async function writable(root: string, files: readonly string[]): Promise<string[]> {
  const free = await Promise.all(
    files.map(async (file) => {
      const parts = file.split("/");
      for (let i = 1; i < parts.length; i++) {
        const above = await fs.lstat(path.join(root, ...parts.slice(0, i))).catch(() => null);
        if (above === null) return true;
        if (!above.isDirectory()) return false;
      }
      const at = path.join(root, file);
      // フォルダを指すリンクは、リンクだけが書き換わる
      if (!(await fs.lstat(at).then((stat) => stat.isDirectory(), () => false))) return true;
      return (await fs.readdir(at, { recursive: true, withFileTypes: true })).every((entry) => entry.isDirectory());
    }),
  );
  return files.filter((_, i) => free[i]);
}

async function absent(root: string, files: readonly string[]): Promise<string[]> {
  const found = await Promise.all(files.map((file) => fs.lstat(path.join(root, file)).then(() => true, () => false)));
  return files.filter((_, i) => !found[i]);
}
