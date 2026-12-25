// 引っ越しが済んでいないプロジェクトを止める理由（tasks・notes・meetingRecording の登録先に渡す）。止めないと、いまの名前のフォルダが別にできて、次の引っ越しでぶつかる
import fs from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { MOVED_ROOTS } from "@shared/folderMove/pathMap";
import type { MovedArea } from "@shared/foundation/pathMoves";
import type { Project } from "@shared/projects/types";
import { areaDirDecided, type createNoteDirs, type NoteFolderHold } from "@/features/notes/core/index";
import { readMark, writeMark } from "./marks";
import type { FolderMoveRun } from "./run";

const AREAS = Object.keys(MOVED_ROOTS) as MovedArea[];

const oldNames = (area: MovedArea): string[] => MOVED_ROOTS[area].map((r) => r.from);

interface MoveHoldsDeps {
  db: DatabaseSync;
  /** 起動のときの引っ越しの結果 */
  run: FolderMoveRun;
  dirs: Pick<ReturnType<typeof createNoteDirs>, "dirOf" | "hiddenDirOf">;
  projectOf(id: number): Project | undefined;
  now(): string;
}

export function createMoveHolds(d: MoveHoldsDeps) {
  /** 置き場のすぐ下にある古い名前のフォルダ（ノートのフォルダをまだ決めていない・読めないなら null） */
  const oldFoldersOf = (project: Project): string[] | null => {
    if (!areaDirDecided(project, "notes")) return null;
    const found: string[] = [];
    for (const area of AREAS.filter((a) => areaDirDecided(project, a))) {
      try {
        const names = fs.readdirSync(area === "notes" ? d.dirs.dirOf(project) : d.dirs.hiddenDirOf(project)).map((n) => n.normalize("NFC"));
        found.push(...oldNames(area).filter((n) => names.includes(n)));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") return null;
      }
    }
    return [...new Set(found)];
  };

  /** 済んでいなければ、その理由（済んでいれば null） */
  const waitingReason = (projectId: number): string | null => {
    if (readMark(d.db, projectId)) return null;
    if (d.run.failed !== null) return d.run.failed;
    const unit = d.run.units.find((u) => u.project_ids.includes(projectId) && u.state !== "done");
    if (unit) return unit.reason ?? "";
    // 起動のあとで作った・ノートのフォルダを決めたプロジェクト。動かすものがなければ、ここで済んだことにする
    const project = d.projectOf(projectId);
    const old = project ? oldFoldersOf(project) : null;
    if (old === null) return null;
    if (old.length > 0) return `前の名前のフォルダ「${old.join("」「")}」があります`;
    const at = d.now();
    writeMark(d.db, projectId, { folders: at, texts: at });
    return null;
  };

  const reasonOf = (projectId: number): string | null => {
    const reason = waitingReason(projectId);
    return reason === null ? null : `フォルダの引っ越しが済んでいないので、いまは使えません（${reason}）。Kickoff を起動し直すと、もう一度試します`;
  };

  return {
    reasonOf,
    /** 古い名前のフォルダとその中を、動かさせない（動かすと、記録が付いていかず、次の引っ越しの手順ともずれる） */
    notes: {
      pending: (project) => waitingReason(project.id) !== null,
      refusalOf: (project, area, file) => (oldNames(area).includes(file.split("/")[0].normalize("NFC")) ? reasonOf(project.id) : null),
    } satisfies NoteFolderHold,
  };
}
