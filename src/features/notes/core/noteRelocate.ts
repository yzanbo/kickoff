// 見つからないノートを、上の機能が登録した探し方で探し直す（tasks が、番号付きのフォルダを同じ番号のタスクのいまのフォルダへ読み替える）。
// 使うのは AI の open_note（古い場所の書き方がメモリー・ノートに残っていても開けるように）
import fs from "node:fs/promises";
import path from "node:path";
import { isInside } from "@/foundation/core/system/paths";
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import type { Project } from "@shared/projects/types";

/**
 * 見つからないノートのパス（ノートのフォルダからの相対）から、ありそうな場所の候補（先に当てる順）と、そこを探した理由を返す（分からなければ null）。
 * 理由は見つけた場所の説明として AI への返事に「〜のノート」の形で添える（tasks なら「同じ番号のタスクのフォルダ」）
 */
export type NoteRelocator = (project: Project, path: string) => Promise<{ reason: string; paths: readonly string[] } | null>;

/** 探し直して見つけたノート（path はノートのフォルダからの相対。reason は登録した探し方が返した理由） */
export interface RelocatedNote {
  path: string;
  reason: string;
}

export function createNoteRelocation(dirOf: (project: Project) => string) {
  const relocators: NoteRelocator[] = [];
  return {
    add(fn: NoteRelocator): void {
      relocators.push(fn);
    },
    /** いまある場所（ファイル。フォルダの外・「.」で始まる名前の候補は使わない）。見つからなければ null */
    async findFile(project: Project, rel: string): Promise<RelocatedNote | null> {
      const dir = dirOf(project);
      for (const relocate of relocators) {
        const found = await relocate(project, rel);
        if (!found) continue;
        for (const candidate of found.paths) {
          const abs = path.join(dir, candidate);
          if (!isInside(dir, abs) || isHiddenNotePath(candidate)) continue;
          if ((await fs.stat(abs).catch(() => null))?.isFile()) return { path: candidate, reason: found.reason };
        }
      }
      return null;
    },
  };
}

export type NoteRelocation = ReturnType<typeof createNoteRelocation>;
