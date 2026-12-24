// 完了待ちの表の定義（版の SQL は ../schema.ts。../tables.ts は長さの上限に近いので分けて置く）
import { col, table } from "@/foundation/core/db/table";

/** 完了待ち（待つ側のタスクと相手の番号で 1 行。並びは持たず、いつも相手の番号の順に読む） */
export const taskWaitsTable = table(
  "task_waits",
  { id: col.int(), task_id: col.int(), target_number: col.int(), reason: col.text().nullable(), created_at: col.time() },
  { order: "target_number" },
);
