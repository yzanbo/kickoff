// 引っ越しの結果の知らせ（済んだことは閉じるまで残し、済んでいないことは起動のたびに出す）
import type { FolderMoveStatus } from "@shared/folderMove/types";
import { Conflict } from "@/foundation/core/errors";
import type { Kernel } from "@/foundation/core/kernel";
import { readFinished, setAbsent, writeFinished } from "./marks";
import type { MoveNotice } from "./routes";
import type { FolderMoveRun } from "./run";

/** run が null なのは、引っ越しを流さない起動（テスト） */
export function createMoveNotice(k: Pick<Kernel, "db" | "bus">, run: FolderMoveRun | null): MoveNotice {
  const moved = run?.units.filter((u) => u.moved) ?? [];
  if (moved.length > 0) {
    const before = readFinished(k.db);
    writeFinished(k.db, { names: [...(before?.names ?? []), ...moved.map((u) => u.name)], conflicts: [...(before?.conflicts ?? []), ...moved.flatMap((u) => u.conflicts)] });
  }
  const waiting = run?.units.filter((u) => u.state !== "done") ?? [];
  let closed = false;
  return {
    status: (): FolderMoveStatus => ({ finished: readFinished(k.db), waiting: closed ? [] : waiting, failed: closed ? null : (run?.failed ?? null) }),
    dismiss: () => {
      closed = true;
      writeFinished(k.db, null);
      k.bus.publish({ type: "folder_move" });
    },
    settleAbsent: (projectId) => {
      const unit = waiting.find((u) => u.project_ids.includes(projectId) && u.missing.length > 0);
      if (!unit) throw new Conflict("見つからないフォルダはありません");
      for (const id of unit.project_ids) setAbsent(k.db, id, true);
    },
  };
}
