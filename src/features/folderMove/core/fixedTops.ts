// 置き場のすぐ下にある、決まった名前のフォルダ（引っ越しの対象があるかを、実物から見る）
import fs from "node:fs/promises";
import { MOVED_ROOTS } from "@shared/folderMove/pathMap";
import type { MovedArea } from "@shared/foundation/pathMoves";

export const ifMissing =
  <T>(value: T) =>
  (e: NodeJS.ErrnoException): T => {
    if (e.code === "ENOENT") return value;
    throw e;
  };

/** 古い名前と新しい名前のフォルダ（置き場がなければ空） */
export async function fixedTops(area: MovedArea, root: string): Promise<{ old: string[]; now: string[] }> {
  const names = await fs.readdir(root).catch(ifMissing<string[]>([]));
  const pick = (wanted: readonly string[]) => names.filter((n) => wanted.includes(n.normalize("NFC")));
  return { old: pick(MOVED_ROOTS[area].map((r) => r.from)), now: pick(MOVED_ROOTS[area].map((r) => r.to)) };
}
