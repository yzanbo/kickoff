// 記録した「前の場所 → いまの場所」を、機能ごとの表を直す関数に渡す形（PathMoves）にする
import path from "node:path";
import { MOVED_ROOTS, movedPath, NO_MOVES } from "@shared/folderMove/pathMap";
import type { MovedArea, PathMoves } from "@shared/foundation/pathMoves";
import { RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/transcript";
import { isInside } from "@/foundation/core/system/paths";
import type { AreaRecord } from "./record";
import type { MoveUnit } from "./units";

/**
 * settled = もう動かし終えたフォルダに、あとからプロジェクトが加わっただけのとき。絶対パスは、前の名前のフォルダの中を指すものだけを直す
 * （どのプロジェクトの行にもあるので、そのままだと、引っ越しのあとに作った「_tasks/…/設計.md」まで決まった名前とみなす）
 */
export function pathMovesOf(unit: Pick<MoveUnit, "projects" | "common" | "areas">, records: readonly AreaRecord[], { settled = false }: { settled?: boolean } = {}): PathMoves {
  const recordOf = (area: MovedArea, projectId: number | null) => records.find((r) => r.area === area && (area === "notes" || r.projectId === projectId));
  const roots = unit.areas
    .flatMap((a) => [a.root, ...a.aliases].map((root) => ({ root, area: a.area, projectId: a.projectId })))
    .sort((a, b) => b.root.length - a.root.length);
  return {
    projectIds: unit.projects.map((p) => p.id),
    common: unit.common,
    rel: (area, projectId, target) => movedPath(area, recordOf(area, projectId)?.moves ?? NO_MOVES, target),
    abs(target) {
      if (!path.isAbsolute(target)) return target;
      const at = roots.find((r) => target !== r.root && isInside(r.root, target));
      if (!at) return target;
      const rel = path.relative(at.root, target).split(path.sep).join("/");
      if (settled && !MOVED_ROOTS[at.area].some((r) => r.from === rel.split("/")[0].normalize("NFC"))) return target;
      const to = movedPath(at.area, recordOf(at.area, at.projectId)?.moves ?? NO_MOVES, rel);
      return to === rel ? target : path.join(at.root, to);
    },
    hasRecording(area, projectId, target) {
      const files = recordOf(area, projectId)?.recordings ?? null;
      const wanted = target.normalize("NFC");
      return files === null ? null : !wanted.startsWith(`${RECORDING_NOTE_FOLDER}/`) || files.some((f) => f.normalize("NFC") === wanted);
    },
  };
}
