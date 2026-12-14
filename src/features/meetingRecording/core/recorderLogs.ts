// 録音のコマンドのログ（<id>/recorder.log）を、区切りの置き場を消す前に logs/ へ写して残す。
// 録れなかった・止まったの原因は、止めたあとにしか分からないことが多いため。残すのは新しいもの KEEP 個まで（1 つ数十 KB）
import fs from "node:fs/promises";
import path from "node:path";

const KEEP = 10;

/** 残すログの置き場（録音の置き場の中。録音の id のフォルダとは名前が重ならない） */
export function recorderLogsDir(folder: string): string {
  return path.join(folder, "logs");
}

/** 名前の並びから、消すログを選ぶ（名前は録音の id で、時刻から始まるので名前の順が古い順） */
export function logsToDrop(names: readonly string[], keep = KEEP): string[] {
  const logs = names.filter((n) => n.endsWith(".log")).sort();
  return logs.slice(0, Math.max(0, logs.length - keep));
}

/** <folder>/<id>/recorder.log を <folder>/logs/<id>.log に写し、古いものを消す。ログがなければ何もしない（残せなくても録音の続きは止めない） */
export async function keepRecorderLog(folder: string, id: string): Promise<void> {
  const dir = recorderLogsDir(folder);
  try {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    await fs.copyFile(path.join(folder, id, "recorder.log"), path.join(dir, `${id}.log`));
  } catch {
    return;
  }
  for (const name of logsToDrop(await fs.readdir(dir))) await fs.rm(path.join(dir, name), { force: true });
}
