// ワークツリーをフォルダごと Kickoff のゴミ箱へ移す・元へ戻す。git の管理フォルダ（.git/worktrees/<名前>）も一緒に名前を変えて移すので、
// 中身の多さに関係なく一瞬で git の一覧から外れ、戻すと索引（ステージ）・無視しているファイルまで元どおりになる
// （git worktree prune すると管理フォルダが消えて戻せないので prune しない）
import fs from "node:fs/promises";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import type { WorktreeTrashDetails } from "@shared/trash/types";
import type { MoveBases } from "@/features/chat/core/index";
import type { StoredTrashItem, TrashApi } from "@/features/trash/core/index";
import { Invalid, NotFound } from "@/foundation/core/errors";
import { ratioProgress } from "@/foundation/core/files/copyTree";
import { movePath } from "@/foundation/core/files/folderFiles";
import { forgetWorktrees } from "@/foundation/core/workplace/worktrees";
import { dropTrashRefs, saveBranchRef } from "@/features/git/core/index";
import { BranchGoneError, branchKeptText, branchRemains, deleteSavedBranch } from "./branchRemove";

/** 外付けのディスクのワークツリーを、すぐ済ませる手順で入れておく隠しフォルダの名前（ワークツリーの置き場 <名前>-worktrees/ の中） */
export const EXTERNAL_TRASH_DIR = ".kickoff-trash";

/** ワークツリーの git の管理フォルダ（一番上の .git のファイルの gitdir:。相対なら一番上から。読めなければ 400） */
export async function adminDirOf(root: string): Promise<string> {
  const text = await fs.readFile(path.join(root, ".git"), "utf8").catch(() => "");
  const dir = /^gitdir:\s*(.+)$/m.exec(text)?.[1]?.trim();
  if (!dir) throw new Invalid(`ワークツリーの git の管理フォルダが分かりません: ${root}`);
  const abs = path.resolve(root, dir);
  if (!(await fs.stat(abs).then((st) => st.isDirectory(), () => false))) throw new Invalid(`ワークツリーの git の管理フォルダが見つかりません: ${abs}`);
  return abs;
}

/**
 * フォルダを入れる置き場（null = Kickoff のゴミ箱）。ゴミ箱と違うディスク（外付け）なら、名前の変更で移せる同じディスクの隣の隠しフォルダ
 * （ふつうは <名前>-worktrees/.kickoff-trash）。そこからゴミ箱へ写すのは後片付けの手順（写し終わるまでは、ゴミ箱の件の覚え書きの place がここを指す）。
 * outermost = いちばん外側のワークツリー（outermostOf）。外側の中に置くと、続けて外側を消したときに置き場ごと動き、覚え書きの指す場所に中身がなくなる
 */
export async function placeFor(root: string, outermost: string, trashDir: string): Promise<string | null> {
  await fs.mkdir(trashDir, { recursive: true });
  const [a, b] = await Promise.all([fs.stat(root), fs.stat(trashDir)]);
  return a.dev === b.dev ? null : path.join(path.dirname(outermost), EXTERNAL_TRASH_DIR);
}

/** ゴミ箱へ移すワークツリーと、覚え書き・消すブランチ */
export interface DiscardPlan {
  repo: string;
  /** 一番上のフォルダ */
  root: string;
  /** root を中に入れている、いちばん外側のワークツリー（入れ子でなければ root） */
  outermost: string;
  projectId: number;
  byChatId: number | null;
  label: string;
  details: WorktreeTrashDetails;
  /** 控えに入れるブランチの先（消すブランチのコミットを 3 日の間に消されないように。なければ null） */
  branchTip: string | null;
  /** 消すブランチ（消さなければ null。消すなら branchTip も要る = 控えのないまま消さない） */
  deleteBranch: string | null;
  moveBases: Pick<MoveBases, "assertFree">;
  /** ブランチを消すのを、リポジトリの操作の順番の鍵の中でする */
  withRepoLock<T>(run: () => Promise<T>): Promise<T>;
}

/**
 * フォルダと git の管理フォルダをゴミ箱の 1 件へ移し、ブランチの先を控えに入れ、頼まれたらブランチを消す。
 * 途中で失敗したら、移したものを元へ戻し、ゴミ箱の件と控えを取り消して投げる（何も変えない）。
 * ブランチが消えたあとの失敗だけは戻さず、件と控えを残して branchGone で返す（戻すと、ブランチも控えもなくなる）。ほかが先に消していたときも、同じ理由で戻さずに済んだものとする。
 * 残っているか読めないときも戻さずに残し、消せなかったことを branchKept で返す（消えていたら、コミットを指すのは控えだけになる）。
 * 控えに入れられない・ブランチを消せないうえに、フォルダも元へ戻せなかったときも投げない（ワークツリーはもうないので、残りの手順を進めてもらう）。
 * ブランチが残ったことは branchKept で、ブランチから外れていてコミットの控えを作れなかったことは unsaved で返す
 */
export async function discardWorktree(trashBin: TrashApi, plan: DiscardPlan): Promise<{ item: StoredTrashItem; branchGone: BranchGoneError | null; branchKept: string | null; unsaved: string | null }> {
  const admin = await adminDirOf(plan.root);
  const place = await placeFor(plan.root, plan.outermost, trashBin.dirOf("worktree"));
  const item = await trashBin.putFolder(plan.root, {
    kind: "worktree",
    place,
    projectId: plan.projectId,
    byChatId: plan.byChatId,
    label: plan.label,
    details: { ...plan.details, has_folder: true },
    companions: [admin],
  });
  forgetWorktrees(plan.repo);
  const { branchTip: tip, deleteBranch } = plan;
  // 控えに入れ終えた（入れる前の失敗なら、ブランチには触っていない）
  let saved = false;
  try {
    await saveBranchRef(plan.repo, item.id, tip);
    saved = true;
    if (deleteBranch && tip) await plan.withRepoLock(() => deleteSavedBranch(plan.repo, deleteBranch, { trashId: item.id, tip }, plan.moveBases));
    return { item, branchGone: null, branchKept: null, unsaved: null };
  } catch (e) {
    if (e instanceof BranchGoneError) return { item, branchGone: e, branchKept: null, unsaved: null };
    if (saved && deleteBranch) {
      const remains = await branchRemains(plan.repo, deleteBranch);
      if (remains !== true) return { item, branchGone: null, branchKept: remains === null ? branchKeptText(deleteBranch, e) : null, unsaved: null };
    }
    // 戻せなければ、中身を失わないようゴミ箱の件（と控え）のまま残す
    const restored = await storedWorktree(trashBin, item).then((parts) => putBack(parts)).then(() => true, () => false);
    if (restored) {
      await dropTrashRefs(plan.repo, item.id);
      await fs.rm(path.join(trashBin.placeOf(item), item.id), { recursive: true, force: true });
      trashBin.items.remove(item.id);
    }
    forgetWorktrees(plan.repo);
    if (restored) throw e;
    if (deleteBranch) return { item, branchGone: null, branchKept: branchKeptText(deleteBranch, e), unsaved: null };
    return { item, branchGone: null, branchKept: null, unsaved: `コミット ${tip?.slice(0, 7)} の控えを作れませんでした（${errorMessage(e)}）。Git の掃除で消えることがあるので、要るなら早めにゴミ箱から戻してください` };
  }
}

/** ゴミ箱の件のワークツリーのフォルダと git の管理フォルダの、置き場所（stored）と元の場所（origin） */
interface StoredWorktree {
  stored: string;
  origin: string;
  admin: { stored: string; origin: string };
}

/** ゴミ箱の件のフォルダと git の管理フォルダの場所（フォルダごと入れた件だけ。見つからなければ 404） */
export async function storedWorktree(trashBin: TrashApi, item: StoredTrashItem): Promise<StoredWorktree> {
  const stored = await trashBin.storedOf(item);
  const [admin] = stored.companions;
  if (!stored.item || !item.origin || !admin) throw new NotFound("ゴミ箱の中にワークツリーのフォルダが見つかりません");
  return { stored: stored.item, origin: item.origin, admin };
}

/**
 * ゴミ箱の件のフォルダと git の管理フォルダを元の場所へ移す（管理フォルダ → フォルダの順。フォルダを移せなければ管理フォルダもゴミ箱へ戻して投げる）。
 * 同じディスクなら名前の変更、違うディスク（外付けへ戻す）なら写す（onProgress でフォルダを写した割合 0〜1 を知らせる）。元の場所が空いているかは呼ぶ側が確かめる
 */
export async function putBack({ stored, origin, admin }: StoredWorktree, onProgress?: (ratio: number) => void): Promise<void> {
  await fs.mkdir(path.dirname(admin.origin), { recursive: true });
  await movePath(admin.stored, admin.origin);
  try {
    await fs.mkdir(path.dirname(origin), { recursive: true });
    await movePath(stored, origin, onProgress ? { onProgress: ratioProgress(onProgress) } : {});
  } catch (e) {
    await movePath(admin.origin, admin.stored).catch(() => {});
    throw e;
  }
}
