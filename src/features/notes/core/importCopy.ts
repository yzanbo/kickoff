// Finder から写して入れる（⌥ で写す・別のディスクから移す）: 写し終えたら、元と写しの中のファイルの数と大きさの合計を比べる。
// 合わなければ写しを消して失敗にする（元は消さない。別のディスクから移すときも、元を macOS のゴミ箱へ入れるのは確かめたあとに画面が頼む）
import fs from "node:fs/promises";
import path from "node:path";
import { Conflict } from "@/foundation/core/errors";

/** 中のファイル（リンクも 1 つと数える。フォルダそのものは数えない）の数と、大きさの合計（バイト） */
export interface TreeSize {
  files: number;
  bytes: number;
}

/** ファイル・フォルダの中の数と大きさ（リンクはたどらず、リンクそのものの大きさ。写しはリンクをそのまま写すので同じになる） */
export async function treeSize(target: string): Promise<TreeSize> {
  const stat = await fs.lstat(target);
  if (!stat.isDirectory()) return { files: 1, bytes: stat.size };
  const total: TreeSize = { files: 0, bytes: 0 };
  for (const name of await fs.readdir(target)) {
    const inner = await treeSize(path.join(target, name));
    total.files += inner.files;
    total.bytes += inner.bytes;
  }
  return total;
}

/** 写す（リンクはそのまま・時刻も写す。行き先に何かあれば失敗） */
const copyTree = (from: string, to: string) => fs.cp(from, to, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true, errorOnExist: true, force: false });

/**
 * from を to（まだないパス）へ写し、中の数と大きさが元と同じか確かめる。合わない・途中で失敗したら、書きかけの写しを消して投げる（元には触らない）。
 * copy は写し方（テストが写し損ねを作る）
 */
export async function copyVerified(from: string, to: string, copy: (from: string, to: string) => Promise<void> = copyTree): Promise<void> {
  try {
    await copy(from, to);
    const [source, copied] = await Promise.all([treeSize(from), treeSize(to)]);
    if (source.files !== copied.files || source.bytes !== copied.bytes) {
      throw new Conflict(`写したものが元と合いません（元は ${source.files} 個・${source.bytes} バイト、写しは ${copied.files} 個・${copied.bytes} バイト）`);
    }
  } catch (e) {
    await fs.rm(to, { recursive: true, force: true }).catch(() => {});
    throw e;
  }
}
