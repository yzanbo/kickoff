// DB を入れ替えたあとに 1 回だけ出す知らせの覚え（meta。起動し直しても、閉じるまで残す）
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { ReplacedNotice } from "@shared/dbBackup/types";
import { readMeta, writeMeta } from "@/foundation/core/db/meta";
import type { RestorePlan } from "@/foundation/core/db/restore";
import type { RestoreLeftover } from "@/foundation/core/feature";

const REPLACED = "db_replaced";

export function readReplaced(db: DatabaseSync): ReplacedNotice | null {
  const saved = readMeta(db, REPLACED);
  return saved === null ? null : (JSON.parse(saved) as ReplacedNotice);
}

export const clearReplaced = (db: DatabaseSync): void => writeMeta(db, REPLACED, null);

/** 入れ替えたことを覚える。ファイルの直しが何回かの起動に分かれたら、まだ閉じていない知らせに残したものを足す */
export function rememberReplaced(db: DatabaseSync, plan: Pick<RestorePlan, "kind" | "backupAt" | "undoDb" | "undoFolders">, leftovers: readonly RestoreLeftover[], dataDir: string): void {
  const before = readReplaced(db);
  if (before) {
    // 覚えたあと、済んだ印を書く前に落ちると、同じものがもう一度届く
    const more = leftovers.filter((l) => !before.leftovers.some((b) => b.text === l.text && b.path === l.path));
    return writeMeta(db, REPLACED, JSON.stringify({ ...before, leftovers: [...before.leftovers, ...more] }));
  }
  const kept: RestoreLeftover[] = [];
  const old = plan.undoDb[0]?.[0];
  if (old) kept.push({ text: "入れ替える前のデータベースを、別の名前で残しました。", path: path.join(dataDir, old) });
  if (plan.undoFolders.length > 0) kept.push({ text: "ゴミ箱・添付などのファイルを、名前に -kept- の付いた別のフォルダに残しました。", path: path.join(dataDir, plan.undoFolders[0][0].split(path.sep)[0]) });
  const notice: ReplacedNotice = { kind: "replaced", backup_at: plan.backupAt === null ? null : new Date(plan.backupAt).toISOString(), leftovers: [...leftovers, ...kept] };
  writeMeta(db, REPLACED, JSON.stringify(notice));
}
