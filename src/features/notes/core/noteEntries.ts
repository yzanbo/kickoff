// ノートのフォルダの中の一覧を読む（リンクは除く。隠しファイルは hidden のときだけ）
import fs from "node:fs/promises";
import path from "node:path";
import type { NoteEntry } from "@shared/notes/types";

/** 一覧に出す数の上限（大きなフォルダを指しても重くならないように） */
const MAX_ENTRIES = 5000;

export async function readNoteEntries(dir: string, hidden: boolean): Promise<{ entries: NoteEntry[]; truncated: boolean }> {
  const entries: NoteEntry[] = [];
  let truncated = false;
  const walk = async (rel: string) => {
    const items = await fs.readdir(path.join(dir, rel), { withFileTypes: true });
    items.sort((a, b) => a.name.localeCompare(b.name, "ja"));
    for (const item of items) {
      const dot = item.name.startsWith(".");
      if ((dot && !hidden) || !(item.isDirectory() || item.isFile())) continue;
      if (entries.length >= MAX_ENTRIES) {
        truncated = true;
        return;
      }
      const child = rel ? `${rel}/${item.name}` : item.name;
      const stat = await fs.stat(path.join(dir, child));
      entries.push({ path: child, dir: item.isDirectory(), modified_at: stat.mtime.toISOString() });
      // 隠しフォルダは行だけ出し、中は読まない（.git などの中身の多いフォルダで一覧を重くしないため。中は Finder で見る）
      if (item.isDirectory() && !dot) await walk(child);
    }
  };
  await walk("");
  return { entries, truncated };
}
