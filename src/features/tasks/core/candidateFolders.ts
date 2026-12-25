// タスク候補の中のフォルダ（コードでは見出し heading）を作る・名前を変える・ゴミ箱へ入れる。人の画面と AI の edit_candidate で同じものを使う。
// どれもノートの操作の道なので、中のタスク候補の状態・記録・確かめ・ノートのチャットは noteMoved・noteTrashed が付いていかせる
import fs from "node:fs/promises";
import path from "node:path";
import { isSameFileName, joinPath, parentPath } from "@shared/foundation/path";
import type { Actor } from "@shared/foundation/actors";
import type { Project } from "@shared/projects/types";
import { candidateNotePath, safeTaskName } from "@shared/tasks/names";
import { Invalid, NotFound } from "@/foundation/core/errors";
import { createNumbered } from "./candidateNumbering";
import type { TaskNotes, TaskService } from "./service";

/** 見出しを「/」で区切った名前（続いた「/」と端の「/」の空だけを除く。空白だけの名前は Finder で付けられるので除かない。除くと、親のフォルダを指すことになる） */
const headingParts = (heading: string): string[] => heading.split("/").filter((p) => p !== "");

/** フォルダの名前に使える形（空白・「.」だけなら null。safeTaskName は「..」を「無題のノート」にするので、そのまま使うと別のフォルダを指す） */
const folderName = (name: string): string | null => (/^[\s.]*$/.test(name) ? null : safeTaskName(name));

const missing = (heading: string) => new NotFound(`タスク候補のフォルダ「${heading}」はありません`);

export function createCandidateFolders(s: TaskService, notes: TaskNotes) {
  /**
   * 親 parent（null は直下）の中の、その名前のフォルダの、ディスクに書いてある名前（なければ null。リンクはたどらない。置き場の読み方 scanTaskRoot もリンクを見出しにしない）。
   * macOS は大文字・小文字や濁点の分け方だけが違う名前でも同じフォルダを開くが、候補があるか（candidateExists）と DB のパスは文字のまま比べるので、渡された文字は使わない
   */
  const folderNameIn = async (project: Project, parent: string | null, name: string): Promise<string | null> => {
    const dir = path.join(s.candidateDirOf(project), parent ?? "");
    const statOf = (n: string) => fs.lstat(path.join(dir, n)).catch(() => null);
    const found = await statOf(name);
    if (!found?.isDirectory()) return null;
    const names = await fs.readdir(dir);
    const spelled = names.includes(name) ? name : names.find((n) => isSameFileName(n, name));
    if (spelled !== undefined) return spelled;
    // macOS は「ß」と「ss」なども同じ名前とみなす。文字では見分けられないので、実体で探す
    for (const n of names) {
      const stat = await statOf(n);
      if (stat?.ino === found.ino && stat.dev === found.dev) return n;
    }
    return name;
  };

  /**
   * 渡された見出し（タスク候補の中のフォルダ）を、いまあるフォルダの名前に合わせて引く（名前が 1 つもなければ rel は null）。上から 1 つずつ、渡された名前のフォルダが
   * あればそれを使い、なければ使える形にそろえる。Finder で付けた名前（全角の空白・長い名前など）はそろえると変わるので、いつもそろえると、一覧に見えているのと別のフォルダを指す。
   * 頭が「.」の名前はいつもそろえる（隠しフォルダと、外を指す「..」を使わない）。使える形にできない名前（空白・「.」だけ）のフォルダがなければ 404
   */
  const resolve = async (project: Project, heading: string): Promise<{ rel: string | null; exists: boolean }> => {
    let rel: string | null = null;
    let exists = true;
    for (const part of headingParts(heading)) {
      const safe = folderName(part);
      let found: string | null = exists && !part.startsWith(".") ? await folderNameIn(project, rel, part) : null;
      if (found === null && safe === null) throw missing(heading);
      if (found === null && exists && safe !== null) found = await folderNameIn(project, rel, safe);
      exists = found !== null;
      rel = joinPath(rel, found ?? safe ?? part);
    }
    return { rel, exists: exists && rel !== null };
  };

  /** いまあるフォルダ（なければ 404） */
  const existing = async (project: Project, heading: string): Promise<string> => {
    const { rel, exists } = await resolve(project, heading);
    if (rel === null || !exists) throw missing(heading);
    return rel;
  };

  /** 作るフォルダの、親の見出し（渡されたまま。直下なら ""）と、使える形にそろえた名前 */
  const newFolder = (heading: string): { parentName: string; leaf: string } => {
    const parts = headingParts(heading);
    const leaf = folderName(parts.pop() ?? "");
    if (leaf === null) throw new Invalid("フォルダの名前を入れてください");
    return { parentName: parts.join("/"), leaf };
  };

  /** add（numbered でない）が作るフォルダ（親がなければ、それも作られる） */
  const planned = async (project: Project, heading: string): Promise<string> => {
    const { parentName, leaf } = newFolder(heading);
    return joinPath((await resolve(project, parentName)).rel, leaf);
  };

  return {
    planned,

    /** 候補を入れる・動かす先のフォルダ（いまあるフォルダならその名前。なければ、使える形にそろえた名前 = 作られる） */
    target: async (project: Project, heading: string): Promise<string | null> => (await resolve(project, heading)).rel,

    /** いまあるフォルダか確かめる（なければ 404。AI の承認を聞く前に確かめる） */
    existing,

    /**
     * フォルダを作る（「a/b」で入れ子。途中のフォルダも作る。同じ名前があれば 409）。作ったフォルダを返す。
     * numbered なら、同じ名前があれば番号を付け、途中のフォルダがなければ 404（NewCandidateBody の numbered と同じ）
     */
    async add(project: Project, heading: string, actor: Actor, { numbered = false }: { numbered?: boolean } = {}): Promise<string> {
      const make = async (rel: string): Promise<string> => {
        await notes.create(project, candidateNotePath(rel), { dir: true }, actor);
        s.changed(project, null);
        return rel;
      };
      if (!numbered) return make(await planned(project, heading));
      const { parentName, leaf } = newFolder(heading);
      return s.serial(project.id, async () => {
        const parent = parentName !== "" ? await existing(project, parentName) : null;
        return joinPath(parent, await createNumbered(path.join(s.candidateDirOf(project), parent ?? ""), leaf, "", (name) => make(joinPath(parent, name))));
      });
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
