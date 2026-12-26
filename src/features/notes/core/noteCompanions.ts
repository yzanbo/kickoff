// ノートと組のファイル（会議の録音の音声）: Kickoff の中でノートを動かす・名前を変える・ゴミ箱に入れるときに一緒にする（Finder での操作は付いてこない）。
// どれが組かは上の機能が知る（meetingRecording が登録する）。notes は行き先の名前を決めてファイルを動かし、動かし終えたことを知らせるだけ
import path from "node:path";
import type { NoteArea } from "@shared/notes/areas";
import type { Project } from "@shared/projects/types";
import { Conflict } from "@/foundation/core/errors";
import { withParentOnDisk } from "@/foundation/core/files/diskNames";
import type { FolderFiles } from "@/foundation/core/files/folderFiles";

/** ノート（かフォルダ）の場所（path は置き場のフォルダからの相対） */
export interface NoteSpot {
  project: Project;
  area: NoteArea;
  path: string;
}

/** 組のファイルの動き（置き場のフォルダからの相対） */
export interface CompanionMove {
  from: string;
  to: string;
}

/** Kickoff の中でノート・フォルダ・ファイルを動かした・名前を変えた（companions は一緒に動かした組のファイル） */
export interface NoteFollowMoved {
  from: NoteSpot;
  to: NoteSpot;
  companions: CompanionMove[];
}

/** 組のファイルを持つ上の機能が登録するもの */
export interface NoteCompanionSource {
  /** そのノートの組のファイル（置き場のフォルダからの相対。いまないものを含んでよい） */
  of(note: NoteSpot): string[];
  /** 動かし終えたあと（どの置き場の・ファイルでもフォルダでも呼ぶ。中で受け止めて投げない: ファイルはもう動いているので、操作を失敗にしないため） */
  moved(e: NoteFollowMoved): Promise<void>;
  /** Kickoff のゴミ箱へ入れ終えたあと（画面からでも、AI の kickoff-trash でも。フォルダなら中のものも一緒に入っている） */
  trashed?(note: NoteSpot): void;
}

const stemOf = (p: string) => path.posix.basename(p).replace(/\.[^.]*$/, "");

/** 組のファイルの行き先（ノートと同じ名前で始まるもの「会議.m4a」「会議-続き2.m4a」は、ノートの新しい名前に付け替える。ほかは名前のまま新しいフォルダへ） */
export function companionTarget(noteFrom: string, noteTo: string, companion: string): string {
  const name = path.posix.basename(companion);
  const stem = stemOf(noteFrom);
  const renamed = name.startsWith(stem) ? stemOf(noteTo) + name.slice(stem.length) : name;
  const dir = path.posix.dirname(noteTo);
  return dir === "." ? renamed : `${dir}/${renamed}`;
}

/**
 * 動かす先のパス（親のフォルダは、ディスクに書いてある名前に直す。渡された書き方のまま知らせると、DB だけが別のパスになり、状態と記録が外れる）。
 * 直すと元と同じパスになるなら、渡されたまま（動かないのに成功とせず、folderFiles が重なりとして断る）
 */
async function landingOf(files: FolderFiles, dest: FolderFiles, from: string, to: string): Promise<string> {
  // 元と同じフォルダの中なら、元のパスの書き方に合わせる（親の書き方が分かれると、書き方だけの変更が自分自身と重なる）
  if (dest === files && path.posix.dirname(from) === path.posix.dirname(to)) return to;
  const landing = await withParentOnDisk(dest.root, to);
  return dest === files && landing === from ? to : landing;
}

export function createNoteCompanions() {
  const sources: NoteCompanionSource[] = [];

  /**
   * 一緒に動かす組のファイル（いまあるものだけ）。target が null ならゴミ箱へ入れる分（to は使わない）。
   * 行き先に同じ名前があれば、ノートに触る前に 409（ノートだけが動いて組が離れないように）
   */
  async function plan(files: FolderFiles, from: NoteSpot, target: { files: FolderFiles; path: string } | null): Promise<CompanionMove[]> {
    const moves: CompanionMove[] = [];
    for (const companion of sources.flatMap((s) => s.of(from))) {
      if (companion === from.path || !(await files.exists(companion))) continue;
      const to = target ? companionTarget(from.path, target.path, companion) : companion;
      if (target && (to === target.path || (await (target.files === files ? files.taken(companion, to) : target.files.exists(to))))) throw new Conflict(`行き先に同じ名前のファイルがあるので、組の音声を一緒に動かせません: ${to}`);
      moves.push({ from: companion, to });
    }
    return moves;
  }

  return {
    add: (source: NoteCompanionSource) => void sources.push(source),
    /**
     * ノートを組のファイルと一緒に動かし、動かし終えたら登録の順に知らせて待つ（持ち主が本文のリンク・表を付け替える）。
     * files は元の置き場、dest は行き先の置き場（files と同じなら同じ置き場の中で動かす）。動かした先のパスを返す（親のフォルダの書き方が、渡したものと違うことがある）
     */
    async moveWith(files: FolderFiles, dest: FolderFiles, from: NoteSpot, target: NoteSpot): Promise<string> {
      const to = { ...target, path: await landingOf(files, dest, from.path, target.path) };
      const pairs = await plan(files, from, { files: dest, path: to.path });
      const move = (a: string, b: string) => (dest === files ? files.move(a, b) : files.moveTo(a, dest, b));
      const back = (a: string, b: string) => (dest === files ? files.move(a, b) : dest.moveTo(a, files, b));
      const done: CompanionMove[] = [];
      try {
        for (const p of [{ from: from.path, to: to.path }, ...pairs]) {
          await move(p.from, p.to);
          done.unshift(p);
        }
      } catch (e) {
        // 組の 1 つを動かせなければ、動かした分を戻してから断る（ノートだけが動くと、録音とのつながりが切れる）。戻せないものがあっても、残りは戻す
        for (const p of done) await back(p.to, p.from).catch(() => {});
        throw e;
      }
      const moved: NoteFollowMoved = { from, to, companions: pairs };
      for (const source of sources) await source.moved(moved);
      return to.path;
    },
    /** ゴミ箱へ入れ終えたことを、登録の順に知らせる */
    trashed(note: NoteSpot): void {
      for (const source of sources) source.trashed?.(note);
    },
    /** ゴミ箱へ一緒に入れる組のファイルの実体のパス（ノートと同じ行に入れ、戻すと一緒に戻るように） */
    async trashPaths(files: FolderFiles, note: NoteSpot): Promise<string[]> {
      return Promise.all((await plan(files, note, null)).map((p) => files.resolve(p.from)));
    },
  };
}

export type NoteCompanions = ReturnType<typeof createNoteCompanions>;
