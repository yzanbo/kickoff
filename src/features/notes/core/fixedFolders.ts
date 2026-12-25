// 守るフォルダ（Kickoff が決まった名前で探すフォルダ。名前を変える・動かす・ゴミ箱へ入れると、中のものを見失う）。どれを守るかは上の機能が登録し、
// 断る（service.ts）・一覧に鍵の印を出す・AI の kickoff-trash が断る（turnParts.ts）は、どれもここの登録から動く
import fs from "node:fs/promises";
import path from "node:path";
import type { NoteArea } from "@shared/notes/areas";
import type { FixedNoteFolder } from "@shared/notes/types";
import type { Project } from "@shared/projects/types";

/** 守るフォルダ（上の機能が登録する） */
export interface FixedFolder {
  /** 置き場のフォルダからの相対 */
  path: string;
  /** 画面の名前（AI に伝える名前の表に使う） */
  label: string;
  /** 守る置き場（録音のフォルダは、AI に見せないノートにもできる） */
  areas: readonly NoteArea[];
  /** 動かせない理由（断る文と、画面の鍵の説明） */
  reason: string;
  /**
   * 記録のうえで、いま中にあるはずのもの（置き場のフォルダからの相対）。フォルダがないのに 1 つ以上あれば、消えたと知らせる（missingFolders.ts）。
   * 省けば知らせない（初めからないのか、消えたのかを見分けられないフォルダ）
   */
  expected?(project: Project, area: NoteArea): string[] | Promise<string[]>;
}

/** 画面の名前と本当の名前の組（path は置き場のフォルダからの相対。番号や名前の変わる所は言葉で書く） */
export interface NoteNameNote {
  label: string;
  path: string;
}

/** 名前を変える・動かす・ゴミ箱へ入れるのを断る理由（断らなければ null）。file は置き場のフォルダからの相対 */
export type NoteMoveRefusal = (project: Project, area: NoteArea, file: string) => string | null | Promise<string | null>;

/** 置き場の形をまだそろえていないプロジェクトの守り（上の機能が登録する） */
export interface NoteFolderHold {
  pending(project: Project): boolean;
  refusalOf: NoteMoveRefusal;
  /** 作る・動かす・外から入れる行き先を断る理由（断らなければ null） */
  refusalOfTarget(project: Project, area: NoteArea, file: string): string | null;
}

export type FixedFolders = ReturnType<typeof createFixedFolders>;

/** 同じ実体か（リンクはたどらない: リンクだけを消しても、指す先のフォルダは残る） */
async function isSameEntry(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map((p) => fs.lstat(p).catch(() => null)));
  return x !== null && y !== null && x.dev === y.dev && x.ino === y.ino;
}

function firstOf<T>(items: readonly T[], answer: (item: T) => string | null): string | null {
  for (const item of items) {
    const found = answer(item);
    if (found !== null) return found;
  }
  return null;
}

export function createFixedFolders(d: { dirOf(project: Project, area: NoteArea): string }) {
  const folders: FixedFolder[] = [];
  const holds: NoteFolderHold[] = [];
  const of = (area: NoteArea) => folders.filter((f) => f.areas.includes(area));

  return {
    /** その置き場の守るフォルダ（登録したまま） */
    of,
    add: (folder: FixedFolder) => void folders.push(folder),
    addHold: (hold: NoteFolderHold) => void holds.push(hold),
    /** 置き場の形をまだそろえていないか */
    pending: (project: Project): boolean => holds.some((h) => h.pending(project)),
    /** 行き先を断る理由（守るフォルダの中へは、いつもは入れられる。登録した守りが断るときだけ） */
    refusalOfTarget: (project: Project, area: NoteArea, file: string): string | null => firstOf(holds, (h) => h.refusalOfTarget(project, area, file)),
    /** 守るフォルダの画面の名前と本当の名前（AI に伝える） */
    names: (): NoteNameNote[] => folders.map(({ label, path: p }) => ({ label, path: p })),
    /** その置き場の守るフォルダ（画面の鍵の印。まだないフォルダも入る） */
    listOf: (area: NoteArea): FixedNoteFolder[] => of(area).map(({ path: p, reason }) => ({ path: p, reason })),
    /** その置き場の守るフォルダの絶対パス（dir は置き場のフォルダ） */
    pathsIn: (dir: string, area: NoteArea): string[] => of(area).map((f) => path.join(dir, f.path)),
    /**
     * 守るフォルダそのものなら理由を返す（中のものは、登録した守りが断るときだけ）。名前の文字ではなく実体で比べる
     * （macOS は大文字・小文字と濁点の分け方を区別しないので、「_Tasks」でも同じフォルダに当たる）
     */
    refusalOf: (async (project, area, file) => {
      for (const hold of holds) {
        const reason = await hold.refusalOf(project, area, file);
        if (reason !== null) return reason;
      }
      const dir = d.dirOf(project, area);
      const target = path.resolve(dir, file);
      for (const f of of(area)) if (await isSameEntry(target, path.join(dir, f.path))) return f.reason;
      return null;
    }) satisfies NoteMoveRefusal,
  };
}
