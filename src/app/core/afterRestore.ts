// DB を控えに戻した・新しく始めたあとの直し。2 回に分けて、どちらも待ち受けの前に流す:
// 機能を組み立てる前の DB の直し（repairRestoredDb）と、組み立てたあとのファイルの直し（repairRestoredFiles）。
// 新しい機能が「途中の仕事」を DB に持つときは、ここに足す（足し忘れは restore.test.ts の表の一覧が見つける）
import type { DatabaseSync } from "node:sqlite";
import { errorMessage } from "@shared/foundation/errors";
import { DATABASE_MARK, writeMeta } from "@/foundation/core/db/meta";
import type { RestorePlan } from "@/foundation/core/db/restore";
import { tx } from "@/foundation/core/db/tx";
import type { CoreFeature, FeatureName, RestoreContext, RestoreLeftover } from "@/foundation/core/feature";
import type { Log } from "@/foundation/core/kernel";
import { pauseOutboxes } from "@/features/chat/core/index";
import { clearExpiryNotices } from "@/features/chatExpiry/core/index";
import { clearStorageJob } from "@/features/storage/core/index";
import { restartTrashPeriods } from "@/features/trash/core/index";

/**
 * ファイルの直しを流す機能（この順）。ゴミ箱はノートのチャットを戻してノートの知らせを出し、それを受けたタスクが控えを書き直すので、
 * タスクの控えを写すのを先にする
 */
export const RESTORE_FILE_STEPS = ["tasks", "trash", "meetingRecording"] as const satisfies readonly FeatureName[];

/**
 * 続き番号を、戻すと決めた日時のミリ秒まで進める（控えのあとに配った ID をもう一度配ると、ID で覚えているファイル・画面の保存・
 * つないだスマホが、別のチャットなどを同じものと取り違えるため）。まだ 1 行も入れていない表は、番号の行がないので足す
 */
function advanceSequences(db: DatabaseSync, floor: number): void {
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND sql LIKE '%AUTOINCREMENT%'").all() as { name: string }[];
  const update = db.prepare("UPDATE sqlite_sequence SET seq = max(seq, ?) WHERE name = ?");
  const insert = db.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)");
  for (const { name } of tables) if (update.run(floor, name).changes === 0) insert.run(name, floor);
}

/** 機能を組み立てる前の DB の直し（1 つのトランザクション。流し直しても同じ結果になる）。新しく始めたときは、入れ替えの印と続き番号だけ */
export function repairRestoredDb(db: DatabaseSync, { id, kind, decidedAt }: Pick<RestorePlan, "id" | "kind" | "decidedAt">): void {
  tx(db, () => {
    writeMeta(db, DATABASE_MARK, id);
    advanceSequences(db, decidedAt);
    if (kind === "fresh") return;
    clearExpiryNotices(db);
    clearStorageJob(db);
    pauseOutboxes(db);
    restartTrashPeriods(db, new Date(decidedAt).toISOString());
  });
}

/** 組み立てたあとのファイルの直し。1 つが失敗してもほかは続け、済まなかった機能の名前（次の起動でもう一度流す）と、残したものを返す */
export async function repairRestoredFiles(
  features: readonly CoreFeature[],
  pending: readonly string[],
  ctx: RestoreContext,
  log: Log,
): Promise<{ pending: string[]; leftovers: RestoreLeftover[] }> {
  const failed: string[] = [];
  const leftovers: RestoreLeftover[] = [];
  for (const name of RESTORE_FILE_STEPS) {
    if (!pending.includes(name)) continue;
    try {
      leftovers.push(...((await features.find((f) => f.name === name)?.afterRestore?.(ctx)) ?? []));
    } catch (e) {
      log.warn(`控えに戻したあとの直し（${name}）が済みませんでした。次に起動したときにもう一度行います: ${errorMessage(e)}`);
      failed.push(name);
    }
  }
  return { pending: failed, leftovers };
}
