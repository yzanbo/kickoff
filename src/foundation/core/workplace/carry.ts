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
import { gitPrefix, readStashes, repoTop } from "./reads";

/** 持っていく途中の変更（stash の項目の ID と、見分ける印） */
export interface CarriedChanges {
  sha: string;
  tag: string;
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

/** ステージした、大文字・小文字だけの名前の変更（「前 → 後」。区別しないディスクでは、git stash が前の名前を書き戻せずに失敗する） */
async function caseRenames(top: Git): Promise<string[]> {
  if ((await top.maybe(["config", "--type=bool", "core.ignorecase"])).trim() !== "true") return [];
  const [deleted, added] = await Promise.all([diffNames(top, "--cached", "--diff-filter=D"), diffNames(top, "--cached", "--diff-filter=A")]);
  const before = new Map(deleted.map((name) => [name.toLowerCase(), name]));
  return added.flatMap((name) => (before.has(name.toLowerCase()) ? [`${before.get(name.toLowerCase())} → ${name}`] : []));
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

/** 未解決（ぶつかったまま）のファイル（リポジトリ全体。一番上からのパス） */
export async function unresolvedFiles(dir: string): Promise<string[]> {
  return git((await repoTop(dir)) ?? dir).nul(["diff", "--name-only", "--diff-filter=U", "--no-relative", "-z"]);
}

/** 持っていった変更を、元の場所 dir に戻す（ステージしたかどうかも保つ。退避に入れるのは carryStash.ts、新しいワークツリーへ入れるのは carryApply.ts） */
export async function applyCarry(dir: string, carried: CarriedChanges): Promise<void> {
  await git(dir, { timeout: 120_000 }).run(["stash", "apply", "--index", carried.sha]);
}

/** 持っていき終えた stash の項目を消す（ほかの作業場所が stash を足していても、印で探し直して自分の項目だけを消す） */
export async function dropCarry(dir: string, carried: CarriedChanges): Promise<void> {
  for (let attempt = 0; attempt < DROP_ATTEMPTS; attempt++) {
    const found = (await readStashes(dir)).find((s) => s.sha === carried.sha && s.message.endsWith(carried.tag));
    if (!found || (await dropStashAt(dir, found.ref, carried.sha))) return;
  }
}

/** 位置がずれ続けるときにあきらめるまでの回数（残った退避は害がないので、消せなくても失敗にしない） */
const DROP_ATTEMPTS = 3;

/**
 * 位置 ref（stash@{n}）の退避を消し、消えたのが sha のものかを返す。git は位置でしか消せず、一覧を読んでから消すまでの間に、
 * ほかの作業場所が退避を足す・消すと位置がずれる。違うものを消していたら、一覧に戻す（並びはいちばん上になる）
 */
export async function dropStashAt(dir: string, ref: string, sha: string): Promise<boolean> {
  const out = await git(dir).run(["stash", "drop", ref]);
  const dropped = /\(([0-9a-f]{40,64})\)/.exec(out)?.[1];
  if (dropped === undefined || dropped === sha) return true;
  const message = await git(dir).text(["log", "-1", "--format=%s", dropped]);
  await git(dir).run(["stash", "store", "-m", message, dropped]);
  return false;
}

/**
 * 持っていく変更のうち、dir にいまその中身で入っていないファイル（リポジトリの一番上からのパス。消したはずなのに残っているものも）。
 * tracked = もとからあるファイルと git add 済みの新しいファイル / untracked = まだ git add していない新しいファイル
 */
export async function carryMissing(dir: string, { sha }: Pick<CarriedChanges, "sha">): Promise<{ tracked: string[]; untracked: string[] }> {
  // git diff の名前はリポジトリの一番上から数えるので、そこで動かす
  const top = git((await repoTop(dir)) ?? dir);
  const [carried, differs] = await Promise.all([diffNames(top, `${sha}^1`, sha), diffNames(top, sha)]);
  const now = new Set(differs);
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
