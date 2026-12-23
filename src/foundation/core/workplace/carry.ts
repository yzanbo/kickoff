// コミットしていない変更を、作業場所から新しいワークツリーへ持っていく。
// git stash を使う: まだ Git にないファイルも持っていき（-u）、Git で無視しているものは持っていかず、ステージしたかどうかも保つ（apply --index）。
// stash の一覧はリポジトリのすべての作業場所で共有なので、印（メッセージ）と中身の ID で自分の項目を見分け、位置（stash@{n}）を決め打ちしない
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileNames } from "@shared/foundation/fileNames";
import { GIT_OPERATION_LABELS } from "@shared/foundation/gitOperation";
import { git, nulList, type Git } from "./git";
import { gitOperation } from "./operation";
import { changedCount, gitPrefix, readStashes, repoTop } from "./reads";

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
  if ((await changedCount(dir, { scope: "." })) === 0) return null;
  const operation = await gitOperation(dir);
  if (operation) return `${GIT_OPERATION_LABELS[operation]}の途中なので、コミットしていない変更を持っていけません。変更の画面で「続ける」か「取りやめる」を押して終えてから、やり直してください`;
  const unresolved = await unresolvedFiles(dir);
  if (unresolved.length > 0) return `ぶつかったまま解決していないファイルがあるので、コミットしていない変更を持っていけません: ${fileNames(unresolved)}。中身を直し、変更の画面で解決済みにしてからやり直してください`;
  const prefix = await gitPrefix(dir);
  if (!prefix) return null;
  const staged = await git(dir).nul(["diff", "--cached", "--name-only", "--no-renames", "--no-relative", "-z"]);
  const outside = staged.filter((file) => !file.startsWith(`${prefix}/`));
  if (outside.length === 0) return null;
  return `プロジェクトのフォルダ（${prefix}）の外に、ステージした変更があるので、コミットしていない変更を持っていけません: ${fileNames(outside)}。ステージを外すか、コミットしてからやり直してください`;
}

/** 未解決（ぶつかったまま）のファイル（リポジトリ全体。一番上からのパス） */
export async function unresolvedFiles(dir: string): Promise<string[]> {
  return git((await repoTop(dir)) ?? dir).nul(["diff", "--name-only", "--diff-filter=U", "--no-relative", "-z"]);
}

/**
 * dir（プロジェクトのフォルダ。リポジトリの中のフォルダならその中だけ）のコミットしていない変更を stash に入れ、作業ツリーから外す。
 * 変更がなければ null。label = 退避の一覧に出す名前（ぶつかったときは控えとして残るため）
 */
export async function stashForCarry(dir: string, label = "Kickoff の控え"): Promise<CarriedChanges | null> {
  if ((await changedCount(dir, { scope: "." })) === 0) return null;
  const tag = `kickoff-carry-${randomUUID()}`;
  await git(dir, { timeout: 120_000 }).run(["stash", "push", "--include-untracked", "-m", `${label} ${tag}`, "--", "."]);
  const sha = await findStash(dir, tag);
  // 入れたのに見つからないときは、手で探せるように印を書く（変更は作業ツリーからもう外れている）
  if (!sha) throw new Error(`持っていく変更を入れた退避「${tag}」が見つかりません`);
  return { sha, tag };
}

/** 持っていった変更を、元の場所 dir に戻す（ステージしたかどうかも保つ。新しいワークツリーへ入れるのは carryApply.ts） */
export async function applyCarry(dir: string, carried: CarriedChanges): Promise<void> {
  await git(dir, { timeout: 120_000 }).run(["stash", "apply", "--index", carried.sha]);
}

/** 持っていき終えた stash の項目を消す（ほかの作業場所が stash を足していても、印で探し直して自分の項目だけを消す） */
export async function dropCarry(dir: string, carried: CarriedChanges): Promise<void> {
  const found = (await readStashes(dir)).find((s) => s.sha === carried.sha && s.message.endsWith(carried.tag));
  if (found) await git(dir).run(["stash", "drop", found.ref]);
}

/**
 * 持っていく変更のうち、dir にいまその中身で入っていないファイル（リポジトリの一番上からのパス。消したはずなのに残っているものも）。
 * tracked = もとからあるファイルと git add 済みの新しいファイル / untracked = まだ git add していない新しいファイル
 */
export async function carryMissing(dir: string, { sha }: Pick<CarriedChanges, "sha">): Promise<{ tracked: string[]; untracked: string[] }> {
  // git diff の名前はリポジトリの一番上から数えるので、そこで動かす
  const top = git((await repoTop(dir)) ?? dir);
  const names = ["diff", "--name-only", "--no-renames", "--no-relative", "-z"];
  const [carried, differs] = await Promise.all([top.nul([...names, `${sha}^1`, sha]), top.nul([...names, sha])]);
  const now = new Set(differs);
  return { tracked: carried.filter((file) => now.has(file)), untracked: await untrackedMissing(top, sha) };
}

/** 退避にある、まだ git add していなかった新しいファイル（3 つ目の親）のうち、作業ツリーの中身と違うもの。別の索引に読み込んで比べる（改行の変換やリンクを git に任せる） */
async function untrackedMissing(top: Git, sha: string): Promise<string[]> {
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

/** 持っていくファイルの一覧（移す前の確かめに出す。dir の中から見たパス） */
export async function carryFiles(dir: string): Promise<string[]> {
  const parts = await git(dir).nul(["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", "."]);
  const files: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (entry.length < 4) continue;
    const code = entry.slice(0, 2);
    files.push(entry.slice(3));
    // 名前の変更は元の名前が続くので読み飛ばす
    if (code.includes("R") || code.includes("C")) i++;
  }
  return files;
}

async function findStash(dir: string, tag: string): Promise<string | null> {
  return (await readStashes(dir)).find((s) => s.message.endsWith(tag))?.sha ?? null;
}
