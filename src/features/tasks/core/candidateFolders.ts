// タスク候補の中のフォルダ（コードでは見出し heading）を作る・名前を変える・ゴミ箱へ入れる。人の画面と AI の edit_candidate で同じものを使う。
// どれもノートの操作の道なので、中のタスク候補の状態・記録・確かめ・ノートのチャットは noteMoved・noteTrashed が付いていかせる
import fs from "node:fs/promises";
import path from "node:path";
import { joinPath, parentPath } from "@shared/foundation/path";
import type { Actor } from "@shared/foundation/actors";
import type { Project } from "@shared/projects/types";
import { candidateNotePath, safeTaskName } from "@shared/tasks/names";
import { Invalid, NotFound } from "@/foundation/core/errors";
import type { TaskNotes, TaskService } from "./service";

/** 見出し（タスク候補の中のフォルダ）の形をそろえる（「/」で区切った名前ごとに使えない文字を置き換え、空の名前は除く。頭の「.」も外れるので外を指さない） */
export function normalizeHeading(heading: string): string | null {
  const parts = heading
    .split("/")
    .map((p) => safeTaskName(p))
    .filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join("/") : null;
}

export function createCandidateFolders(s: TaskService, notes: TaskNotes) {
  /** いまあるフォルダ（そろえた形。リンクはたどらない。置き場の読み方 scanTaskRoot もリンクを見出しにしない） */
  const existing = async (project: Project, heading: string): Promise<string> => {
    const rel = normalizeHeading(heading);
    const stat = rel === null ? null : await fs.lstat(path.join(s.candidateDirOf(project), rel)).catch(() => null);
    if (rel === null || !stat?.isDirectory()) throw new NotFound(`タスク候補のフォルダ「${heading}」はありません`);
    return rel;
  };

  return {
    /** いまあるフォルダか確かめる（なければ 404。AI の承認を聞く前に確かめる） */
    existing,

    /** フォルダを作る（「a/b」で入れ子。途中のフォルダも作る。同じ名前があれば 409）。作ったフォルダを返す */
    async add(project: Project, heading: string, actor: Actor): Promise<string> {
      const rel = normalizeHeading(heading);
      if (rel === null) throw new Invalid("フォルダの名前を入れてください");
      await notes.create(project, candidateNotePath(rel), { dir: true }, actor);
      s.changed(project, null);
      return rel;
    },

    /** フォルダの名前を変える（name は最後の 1 つの名前。同じ親の中のまま）。変えたあとのフォルダを返す */
    async rename(project: Project, heading: string, name: string, actor: Actor): Promise<string> {
      const rel = await existing(project, heading);
      const leaf = safeTaskName(name);
      if (!leaf) throw new Invalid("名前を入れてください");
      const next = joinPath(parentPath(rel), leaf);
      if (next === rel) return rel;
      await notes.move(project, candidateNotePath(rel), candidateNotePath(next), actor);
      s.changed(project, null);
      return next;
    },

    /** フォルダを中のタスク候補ごと Kickoff のゴミ箱へ入れる（3 日は戻せる）。入れたフォルダを返す */
    async trash(project: Project, heading: string): Promise<string> {
      const rel = await existing(project, heading);
      await notes.trash(project, candidateNotePath(rel));
      return rel;
    },
  };
}
