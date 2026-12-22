// DB を入れ替えたあとに 1 回だけ出す知らせの覚え（meta。起動し直しても、閉じるまで残す）
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { ReplacedNotice } from "@shared/dbBackup/types";
import { readMeta, writeMeta } from "@/foundation/core/db/meta";
import type { RestorePlan } from "@/foundation/core/db/restore";
import type { RestoreLeftover } from "@/foundation/core/feature";

const REPLACED = "db_replaced";

/** 覚え。closed = 閉じたときに出していた leftovers の数（閉じていなければ null。閉じたあとも、同じ入れ替えの知らせをまた出さないために残す） */
interface SavedReplaced {
  /** 入れ替えの ID（RestorePlan の id）。違えば、控えに入っていた前の入れ替えの覚え */
  id: string;
  backup_at: string | null;
  leftovers: RestoreLeftover[];
  closed: number | null;
}

const read = (db: DatabaseSync): SavedReplaced | null => {
  const saved = readMeta(db, REPLACED);
  return saved === null ? null : (JSON.parse(saved) as SavedReplaced);
};
const write = (db: DatabaseSync, saved: SavedReplaced): void => writeMeta(db, REPLACED, JSON.stringify(saved));

/** 出す知らせ。閉じたあとに新しく残したものがあれば、その分だけを出す */
export function readReplaced(db: DatabaseSync): ReplacedNotice | null {
  const saved = read(db);
  if (!saved || (saved.closed !== null && saved.leftovers.length <= saved.closed)) return null;
  return { kind: "replaced", backup_at: saved.backup_at, leftovers: saved.leftovers.slice(saved.closed ?? 0) };
}

export function clearReplaced(db: DatabaseSync): void {
  const saved = read(db);
  if (saved) write(db, { ...saved, closed: saved.leftovers.length });
}

/** 入れ替えたことを覚える。ファイルの直しが何回かの起動に分かれたら、同じ入れ替えの覚えに、残したものを足す */
export function rememberReplaced(db: DatabaseSync, plan: Pick<RestorePlan, "id" | "kind" | "backupAt" | "undoDb" | "undoFolders">, leftovers: readonly RestoreLeftover[], dataDir: string): void {
  const before = read(db);
  if (before?.id === plan.id) {
    // 覚えたあと、済んだ印を書く前に落ちると、同じものがもう一度届く
    const more = leftovers.filter((l) => !before.leftovers.some((b) => b.text === l.text && b.path === l.path));
    return write(db, { ...before, leftovers: [...before.leftovers, ...more] });
  }
  const kept: RestoreLeftover[] = [];
  const old = plan.undoDb[0]?.[0];
  if (old) kept.push({ text: "入れ替える前のデータベースを、別の名前で残しました。", path: path.join(dataDir, old) });
  if (plan.undoFolders.length > 0) kept.push({ text: "ゴミ箱・添付などのファイルを、名前に -kept- の付いた別のフォルダに残しました。", path: path.join(dataDir, plan.undoFolders[0][0].split(path.sep)[0]) });
  write(db, { id: plan.id, backup_at: plan.backupAt === null ? null : new Date(plan.backupAt).toISOString(), leftovers: [...leftovers, ...kept], closed: null });
}
