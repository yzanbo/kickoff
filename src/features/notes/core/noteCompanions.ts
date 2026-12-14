// ノートと組のファイル（会議の録音の音声）: Kickoff の中でノートを動かす・名前を変える・ゴミ箱に入れるときに一緒にする（Finder での操作は付いてこない）。
// どれが組かは上の機能が知る（meetingRecording が登録する）。notes は行き先の名前を決めてファイルを動かし、動かし終えたことを知らせるだけ
import path from "node:path";
import type { NoteArea } from "@shared/notes/areas";
import type { Project } from "@shared/projects/types";
import { Conflict } from "@/foundation/core/errors";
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

export function createNoteCompanions() {
  const sources: NoteCompanionSource[] = [];
  return {
    add: (source: NoteCompanionSource) => void sources.push(source),
    /**
     * 一緒に動かす組のファイル（いまあるものだけ）。toPath が null ならゴミ箱へ入れる分（to は使わない）。
     * 行き先に同じ名前があれば、ノートに触る前に 409（ノートだけが動いて組が離れないように）
     */
    async plan(files: FolderFiles, from: NoteSpot, target: { files: FolderFiles; path: string } | null): Promise<CompanionMove[]> {
      const moves: CompanionMove[] = [];
      for (const companion of sources.flatMap((s) => s.of(from))) {
        if (companion === from.path || !(await files.exists(companion))) continue;
        const to = target ? companionTarget(from.path, target.path, companion) : companion;
        if (target && (to === target.path || (await target.files.exists(to)))) throw new Conflict(`行き先に同じ名前のファイルがあるので、組の音声を一緒に動かせません: ${to}`);
        moves.push({ from: companion, to });
      }
      return moves;
    },
    /** 動かし終えた（登録の順に待つ） */
    async moved(e: NoteFollowMoved): Promise<void> {
      for (const source of sources) await source.moved(e);
    },
  };
}

export type NoteCompanions = ReturnType<typeof createNoteCompanions>;
