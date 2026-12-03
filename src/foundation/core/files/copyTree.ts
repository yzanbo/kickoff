// フォルダを写しながら、写した量を知らせる（別のディスクへ大きいフォルダを写すとき、進み具合を見せるため。fs.cp は途中を知らせない）
import fs from "node:fs/promises";
import path from "node:path";

/** 写した量（バイト。total は写し始める前に数えたファイルの大きさの合計） */
export type CopyProgress = (copied: number, total: number) => void;

/** 写した量を割合 0〜1 にして渡す（中が空なら 1） */
export const ratioProgress = (report: (ratio: number) => void): CopyProgress => (copied, total) => report(total > 0 ? copied / total : 1);

/** 中のファイルの大きさの合計（シンボリックリンクはたどらない） */
async function sizeOf(abs: string): Promise<number> {
  const st = await fs.lstat(abs);
  if (st.isDirectory()) {
    let sum = 0;
    for (const name of await fs.readdir(abs)) sum += await sizeOf(path.join(abs, name));
    return sum;
  }
  return st.isFile() ? st.size : 0;
}

/**
 * from を to へ写す（to はまだない前提。あれば投げる）。ファイルの権限・時刻、シンボリックリンクはリンクのまま（fs.cp の verbatimSymlinks と同じ）。
 * ソケットなどファイルでもフォルダでもリンクでもないものは写さない。ファイルを 1 つ写すたびに onProgress を呼ぶ（間引くのは呼ぶ側）
 */
export async function copyTree(from: string, to: string, onProgress?: CopyProgress): Promise<void> {
  const total = await sizeOf(from);
  let copied = 0;
  onProgress?.(0, total);
  const walk = async (src: string, dest: string): Promise<void> => {
    const st = await fs.lstat(src);
    if (st.isSymbolicLink()) {
      await fs.symlink(await fs.readlink(src), dest);
      await fs.lutimes(dest, st.atime, st.mtime).catch(() => {});
      return;
    }
    if (st.isDirectory()) {
      await fs.mkdir(dest);
      for (const name of await fs.readdir(src)) await walk(path.join(src, name), path.join(dest, name));
      // 中を写すと時刻が進むので、時刻と権限は中を写し終えてから合わせる
      await fs.chmod(dest, st.mode);
      await fs.utimes(dest, st.atime, st.mtime);
      return;
    }
    if (!st.isFile()) return;
    await fs.copyFile(src, dest, fs.constants.COPYFILE_EXCL);
    await fs.utimes(dest, st.atime, st.mtime);
    copied += st.size;
    onProgress?.(copied, total);
  };
  await walk(from, to);
}
