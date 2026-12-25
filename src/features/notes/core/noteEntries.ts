// ノートのフォルダの中のフォルダとファイルを一覧にする（リンクは除く）
import fs from "node:fs/promises";
import path from "node:path";
import type { NoteList } from "@shared/notes/types";

/** 一覧に出す数の上限（大きなフォルダを指しても重くならないように） */
const MAX_ENTRIES = 5000;

/** なくなっていたら null（ほかの失敗はそのまま） */
const goneAsNull = (e: NodeJS.ErrnoException): null => {
  if (e.code === "ENOENT") return null;
  throw e;
};

/**
 * フォルダ dir の中を、フォルダの中まで読む（隠しファイルは hidden のときだけ。上限を超えたら truncated）。
 * 読んでいる間に名前が変わった・消えたものは飛ばす（一覧ごと失敗にしない。変わったことは見張りと知らせが伝え、画面が読み直す）
 */
export async function readNoteEntries(dir: string, { hidden = false }: { hidden?: boolean } = {}): Promise<Pick<NoteList, "entries" | "truncated">> {
  const entries: NoteList["entries"] = [];
  let truncated = false;
  const walk = async (rel: string): Promise<void> => {
    const items = (await fs.readdir(path.join(dir, rel), { withFileTypes: true }).catch(goneAsNull)) ?? [];
    items.sort((a, b) => a.name.localeCompare(b.name, "ja"));
    for (const item of items) {
      const dot = item.name.startsWith(".");
      if ((dot && !hidden) || !(item.isDirectory() || item.isFile())) continue;
      if (entries.length >= MAX_ENTRIES) {
        truncated = true;
        return;
      }
      const child = rel ? `${rel}/${item.name}` : item.name;
      const stat = await fs.stat(path.join(dir, child)).catch(goneAsNull);
      if (!stat) continue;
      entries.push({ path: child, dir: item.isDirectory(), modified_at: stat.mtime.toISOString() });
      // 隠しフォルダは行だけ出し、中は読まない（.git などの中身の多いフォルダで一覧を重くしないため。中は Finder で見る）
      if (item.isDirectory() && !dot) await walk(child);
    }
  };
  await walk("");
  return { entries, truncated };
}
