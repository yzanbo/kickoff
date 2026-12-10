// 見つからないノートを、上の機能が登録した探し方で探し直す（tasks が、番号付きのフォルダを同じ番号のタスクのいまのフォルダへ読み替える）。
// 使うのは AI の open_note（古い場所の書き方がメモリー・ノートに残っていても開けるように）
import fs from "node:fs/promises";
import path from "node:path";
import { isInside } from "@/foundation/core/system/paths";
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import type { Project } from "@shared/projects/types";

/** 見つからないノートのパス（ノートのフォルダからの相対）から、ありそうな場所の候補を返す（先に当てる順。分からなければ空） */
export type NoteRelocator = (project: Project, path: string) => Promise<readonly string[]>;

export function createNoteRelocation(dirOf: (project: Project) => string) {
  const relocators: NoteRelocator[] = [];
  return {
    add(fn: NoteRelocator): void {
      relocators.push(fn);
    },
    /** いまある場所（ファイル。フォルダの外・「.」で始まる名前の候補は使わない）。見つからなければ null */
    async findFile(project: Project, rel: string): Promise<string | null> {
      const dir = dirOf(project);
      for (const relocate of relocators) {
        for (const candidate of await relocate(project, rel)) {
          const abs = path.join(dir, candidate);
          if (!isInside(dir, abs) || isHiddenNotePath(candidate)) continue;
          if ((await fs.stat(abs).catch(() => null))?.isFile()) return candidate;
        }
      }
      return null;
    },
  };
}

export type NoteRelocation = ReturnType<typeof createNoteRelocation>;
