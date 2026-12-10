// 参考資料の先（ノート・ファイル）の場所と、いまあるか。1 件の画面と AI に見せる文で「見つからない」と添えるため、読むたびに調べる
// （名前を変えた・動かした・消したなどはいつでも起きるので、控えにも DB にも書かない）
import fs from "node:fs/promises";
import path from "node:path";
import type { Project } from "@shared/projects/types";
import type { TaskRef } from "@shared/tasks/types";

/** 参考資料の場所の基（ノートはノートのフォルダ、ファイル・フォルダはプロジェクトの本体のフォルダ。画面の開き方 refOpenOf と同じ） */
export interface RefBases {
  notesDir: string;
  project: Pick<Project, "repo_path">;
}

/** ノート・ファイルの参考資料の絶対パス */
export const refPathOf = (bases: RefBases, kind: "note" | "file", target: string): string => path.join(kind === "note" ? bases.notesDir : bases.project.repo_path, target);

/** ないと見なす stat の失敗（読めない・権限がないものは、あるものとして扱う） */
const GONE = new Set(["ENOENT", "ENOTDIR"]);

/** 先が見つからないか（ノート・ファイルだけ調べる。ほかの種類はいつも false） */
export async function refMissing(bases: RefBases, ref: Pick<TaskRef, "kind" | "target">): Promise<boolean> {
  if (ref.kind !== "note" && ref.kind !== "file") return false;
  return fs.stat(refPathOf(bases, ref.kind, ref.target)).then(
    () => false,
    (err: NodeJS.ErrnoException) => GONE.has(err.code ?? ""),
  );
}
