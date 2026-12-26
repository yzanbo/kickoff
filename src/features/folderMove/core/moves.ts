// 記録した「前の場所 → いまの場所」を、機能ごとの表を直す関数に渡す形（PathMoves）にする
import path from "node:path";
import { MOVED_ROOTS, movedPath, NO_MOVES } from "@shared/folderMove/pathMap";
import type { MovedArea, PathMoves } from "@shared/foundation/pathMoves";
import { RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/transcript";
import { isCommonProject } from "@shared/projects/kinds";
import { isInside } from "@/foundation/core/system/paths";
import type { AreaRecord } from "./record";
import type { MoveUnit } from "./units";

export interface MoveScope {
  /** 前に済ませた置き場（この引っ越しで、中のファイルを動かさない） */
  closed: ReadonlySet<string>;
  /** 前にどこかで済ませたプロジェクトか（行には、引っ越しのあとに書いたパスもある） */
  isMarked(projectId: number): boolean;
  /** いまファイルを動かしたか（false = 前に動かし終えたフォルダの、行だけを直す） */
  fresh: boolean;
}

const startsOld = (area: MovedArea, rel: string): boolean => MOVED_ROOTS[area].some((r) => r.from === rel.split("/")[0].normalize("NFC"));

/** 済んだプロジェクトの行と、どのプロジェクトのものか分からない絶対パスは、前の名前のフォルダの中を指すものだけを直す（引っ越しのあとに作った「_tasks/…/設計.md」まで、前の決まりで読み替えない） */
export function pathMovesOf(unit: Pick<MoveUnit, "projects" | "common" | "areas">, records: readonly AreaRecord[], { closed, isMarked, fresh }: MoveScope): PathMoves {
  const recordOf = (area: MovedArea, projectId: number | null) => records.find((r) => r.area === area && (area === "notes" || r.projectId === projectId));
  /** 共通のノートの録音は、プロジェクトの ID を持たない */
  const commonId = unit.projects.find(isCommonProject)?.id ?? null;
  const marked = (projectId: number | null): boolean => {
    const id = projectId ?? commonId;
    return id !== null && isMarked(id);
  };
  const allMarked = unit.projects.every((p) => isMarked(p.id));
  const someMarked = unit.projects.some((p) => isMarked(p.id));
  const roots = unit.areas
    .flatMap((a) => [a.root, ...a.aliases].map((root) => ({ root, real: a.root, area: a.area, projectId: a.projectId })))
    .sort((a, b) => b.root.length - a.root.length);
  return {
    projectIds: unit.projects.map((p) => p.id),
    common: unit.common,
    rel(area, projectId, target) {
      const record = recordOf(area, projectId);
      if (marked(projectId) && ((record && closed.has(record.root)) || (!fresh && !startsOld(area, target)))) return target;
      return movedPath(area, record?.moves ?? NO_MOVES, target);
    },
    abs(target) {
      if (!path.isAbsolute(target)) return target;
      const at = roots.find((r) => target !== r.root && isInside(r.root, target));
      if (!at) return target;
      const isClosed = closed.has(at.real);
      if (isClosed && allMarked) return target;
      const rel = path.relative(at.root, target).split(path.sep).join("/");
      if ((isClosed || (!fresh && someMarked)) && !startsOld(at.area, rel)) return target;
      const to = movedPath(at.area, recordOf(at.area, at.projectId)?.moves ?? NO_MOVES, rel);
      return to === rel ? target : path.join(at.root, to);
    },
    hasRecording(area, projectId, target) {
      // 前に済ませたプロジェクトには、前のフォルダに置いたままの録音もあるので、ここになくても消したとはみなさない
      if (marked(projectId)) return null;
      const files = recordOf(area, projectId)?.recordings ?? null;
      const wanted = target.normalize("NFC");
      return files === null ? null : !wanted.startsWith(`${RECORDING_NOTE_FOLDER}/`) || files.some((f) => f.normalize("NFC") === wanted);
    },
  };
}
