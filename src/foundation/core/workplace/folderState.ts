// ワークツリーのフォルダの様子（ある・ない・別のものに替わった）と、フォルダのない記録を 1 件だけ外す。
// git の prunable では決めない: ロックの付いたものはフォルダがなくても付かず、同じ場所に別のリポジトリがあっても付かない
import type { Stats } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import type { FolderState } from "@shared/foundation/workplace";
import { Invalid } from "@/foundation/core/errors";
import { realPathLoose } from "@/foundation/core/system/paths";
import { gitCommonDir } from "./reads";

const ABSENT = ["ENOENT", "ENOTDIR"];

/**
 * 読めたものか、ないなら null（absent = 「ない」とみなす失敗）。ほかの失敗（権限・ディスクの不調）は投げる:
 * 「ない」「別のもの」とみなすと、変更を数えないまま、使っているワークツリーの記録とブランチを消してしまう
 */
async function unlessAbsent<T>(read: Promise<T>, absent: readonly string[] = ABSENT): Promise<T | null> {
  try {
    return await read;
  } catch (e) {
    if (absent.includes((e as NodeJS.ErrnoException).code ?? "")) return null;
    throw new Invalid(`ワークツリーのフォルダを調べられませんでした（${errorMessage(e)}）`);
  }
}

/** リンクは先をたどる（外れたディスクへのリンクだけが残っていても「ない」と分かるように） */
const statOf = (p: string): Promise<Stats | null> => unlessAbsent(fs.stat(p));

/** 同じ実体か。字面では比べない（大文字・小文字を区別しないディスクでは、違う綴りでも同じフォルダを指す） */
const sameEntry = (a: Stats | null, b: Stats | null): boolean => a !== null && b !== null && a.dev === b.dev && a.ino === b.ino;

/** そのワークツリーの git の管理フォルダ（.git/worktrees/<名前>。中の gitdir が <root>/.git を指すもの。なければ null）。gitdir は相対のこともある */
export async function adminDirFor(repo: string, root: string): Promise<string | null> {
  const parent = path.join(await gitCommonDir(repo), "worktrees");
  const link = path.join(root, ".git");
  const want = realPathLoose(link);
  const wantEntry = await statOf(link);
  let same: string | null = null;
  for (const name of (await unlessAbsent(fs.readdir(parent))) ?? []) {
    const admin = path.join(parent, name);
    // ほかのワークツリーのものを読めなくても、探しているものとは違うだけなので止めない
    const gitdir = (await fs.readFile(path.join(admin, "gitdir"), "utf8").catch(() => "")).trim();
    if (!gitdir) continue;
    const target = path.resolve(admin, gitdir);
    // 書いてあるとおりの場所のものを先に選ぶ（別のワークツリーへのリンクになった記録も、実体では同じに見える）
    if (target === path.resolve(link)) return admin;
    if (realPathLoose(target) === want || sameEntry(await fs.stat(target).catch(() => null), wantEntry)) same ??= admin;
  }
  return same;
}

/** フォルダの .git のファイルが、その管理フォルダを指しているか（本体・別のリポジトリの .git はフォルダなので読めず、違うと分かる） */
async function pointsTo(root: string, admin: string): Promise<boolean> {
  const text = await unlessAbsent(fs.readFile(path.join(root, ".git"), "utf8"), [...ABSENT, "EISDIR"]);
  const dir = /^gitdir:\s*(.+)$/m.exec(text ?? "")?.[1]?.trim();
  if (dir === undefined) return false;
  const target = path.resolve(root, dir);
  const found = await statOf(target);
  // 本体を動かしたあと: 指す先はもうないが、中身はこのワークツリーのまま。別のものとみなすと、中の作業が git とのつながりを失う
  if (found === null && path.basename(target) === path.basename(admin)) {
    throw new Invalid(`ワークツリーと本体のつながりが切れています（本体のフォルダを動かしたなど）。本体のフォルダで git worktree repair "${root}" を実行してから、もう一度試してください`);
  }
  return sameEntry(found, await statOf(admin));
}

async function stateWith(root: string, admin: string | null): Promise<FolderState> {
  if ((await statOf(root)) === null) return "missing";
  return admin !== null && (await pointsTo(root, admin)) ? "present" : "replaced";
}

/** root（ワークツリーの一番上）のフォルダの様子。repo が Git でない・フォルダを調べられないなら投げる */
export const folderStateOf = async (repo: string, root: string): Promise<FolderState> => stateWith(root, await adminDirFor(repo, root));

/** 画面に出すだけのフォルダの様子（調べられなければ「ある」とみなす。変更の数は数えられず、消すときは folderStateOf が投げて断る） */
export const shownFolderState = (repo: string, root: string): Promise<FolderState> => folderStateOf(repo, root).catch((): FolderState => "present");

/**
 * フォルダのないワークツリーの記録を、その 1 件だけ外す（管理フォルダだけを消し、root のフォルダには触らない）。
 * git worktree prune はほかの件（外れたディスクのものなど）まで消し、git worktree remove --force は、確かめた直後に戻ってきたフォルダを中身ごと消す
 */
export async function dropWorktreeRecord(repo: string, root: string): Promise<void> {
  const admin = await adminDirFor(repo, root);
  if (admin === null) throw new Invalid(`ワークツリーの git の管理フォルダが見つかりません: ${root}`);
  if ((await stateWith(root, admin)) === "present") throw new Invalid(`ワークツリーのフォルダがあります: ${root}`);
  await fs.rm(admin, { recursive: true, force: true });
}

/** たどるリンクの上限（輪になったリンクで止まらなくならないように） */
const MAX_LINKS = 32;

/** 途中のリンクを 1 つだけたどったパス（リンクがなければ null） */
async function followOneLink(p: string): Promise<string | null> {
  const parts = p.split(path.sep).slice(1);
  for (let i = 1; i <= parts.length; i += 1) {
    const head = path.sep + parts.slice(0, i).join(path.sep);
    const to = await fs.readlink(head).catch(() => null);
    if (to !== null) return path.join(path.resolve(path.dirname(head), to), ...parts.slice(i));
  }
  return null;
}

/** 途中のリンクを全部たどったパス（realpath と違い、行き先がなくても行き先のパスを返す） */
async function followLinks(p: string): Promise<string> {
  let current = path.resolve(p);
  for (let links = 0; links < MAX_LINKS; links += 1) {
    const next = await followOneLink(current);
    if (next === null) break;
    current = next;
  }
  return current;
}

/**
 * フォルダのあるディスク（/Volumes/<名前>）が見えなければ、その名前（見えていれば・外付けでなければ null）。リンクで置いた場所は行き先で見る。
 * 外れているだけのディスクの記録を外すと、つなぎ直したときに git のワークツリーとして使えなくなる
 */
export async function missingVolumeOf(folder: string, volumes = "/Volumes"): Promise<string | null> {
  const [name] = path.relative(volumes, await followLinks(folder)).split(path.sep);
  if (!name || name === "..") return null;
  const [disk, parent] = await Promise.all([path.join(volumes, name), volumes].map((p) => fs.stat(p).catch(() => null)));
  // 外したあとに空のフォルダだけが残ることがある。つながっていれば、置き場所（/Volumes）とは別のディスクになる
  return disk === null || disk.dev === parent?.dev ? name : null;
}
