// ワークツリーのフォルダの様子（ある・ない・別のものに替わった）と、フォルダのない記録を 1 件だけ外す。
// git の prunable では決めない: ロックの付いたものはフォルダがなくても付かず、同じ場所に別のリポジトリがあっても付かない
import fs from "node:fs/promises";
import path from "node:path";
import type { FolderState } from "@shared/foundation/workplace";
import { Invalid } from "@/foundation/core/errors";
import { realPathLoose } from "@/foundation/core/system/paths";
import { gitCommonDir } from "./reads";

const readText = (file: string) => fs.readFile(file, "utf8").catch(() => "");

/** そのワークツリーの git の管理フォルダ（.git/worktrees/<名前>。中の gitdir が <root>/.git を指すもの。なければ null）。gitdir は相対のこともある */
async function adminDirFor(repo: string, root: string): Promise<string | null> {
  const parent = path.join(await gitCommonDir(repo), "worktrees");
  const want = realPathLoose(path.join(root, ".git"));
  for (const name of await fs.readdir(parent).catch((): string[] => [])) {
    const admin = path.join(parent, name);
    const gitdir = (await readText(path.join(admin, "gitdir"))).trim();
    if (gitdir && realPathLoose(path.resolve(admin, gitdir)) === want) return admin;
  }
  return null;
}

/** フォルダの .git のファイルが、その管理フォルダを指しているか（本体・別のリポジトリの .git はフォルダなので読めず、違うと分かる） */
async function pointsTo(root: string, admin: string): Promise<boolean> {
  const dir = /^gitdir:\s*(.+)$/m.exec(await readText(path.join(root, ".git")))?.[1]?.trim();
  return dir !== undefined && realPathLoose(path.resolve(root, dir)) === realPathLoose(admin);
}

async function stateWith(root: string, admin: string | null): Promise<FolderState> {
  if (!(await fs.lstat(root).then(() => true, () => false))) return "missing";
  return admin !== null && (await pointsTo(root, admin)) ? "present" : "replaced";
}

/** root（ワークツリーの一番上）のフォルダの様子。repo が Git でなければ投げる */
export const folderStateOf = async (repo: string, root: string): Promise<FolderState> => stateWith(root, await adminDirFor(repo, root));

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

/**
 * フォルダのあるディスク（/Volumes/<名前>）が見えなければ、その名前（見えていれば・外付けでなければ null）。
 * 外れているだけのディスクの記録を外すと、つなぎ直したときに git のワークツリーとして使えなくなる
 */
export async function missingVolumeOf(folder: string): Promise<string | null> {
  const name = /^\/Volumes\/([^/]+)/.exec(folder)?.[1];
  if (name === undefined) return null;
  return (await fs.lstat(path.join("/Volumes", name)).then(() => true, () => false)) ? null : name;
}
