// コアを起動できなかった原因の見分けと、控えに戻せるか（メインが、起動できないときのダイアログのボタンを決める）
import fs from "node:fs";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import { listAllBackups, pagesIntact, type BackupFile } from "./backup";
import { errcodeOf, isDamageCode } from "./damage";
import { DB_BACKUPS_FOLDER, DB_FILE, migrationBackupOf, MigrationFailure, NewerDatabase } from "./db";
import { checkBackup, readRestorePlan, type FreshFolder, type RestorePlan } from "./restore";

/**
 * damaged = DB が壊れている / missing = DB だけがない / newer = 新しい Kickoff の DB / migration = 版をそろえられない / full = 空きがない /
 * busy = ほかが使っている / restore = 控えに戻したが始められない / fresh = 新しく始めたが始められない / other = ほか
 */
export type StartFailureKind = "damaged" | "missing" | "newer" | "migration" | "full" | "busy" | "restore" | "fresh" | "other";

/** 戻せる控え（name = db-backups の中の名前・at = 取った時刻 ms） */
export interface BackupOffer {
  name: string;
  at: number;
}

export interface StartFailure {
  kind: StartFailureKind;
  message: string;
  /** 戻せる控え（中身を確かめたうちの、いちばん新しいもの。なければ null） */
  offer: BackupOffer | null;
  /** 控えはあるが、どれも使えない */
  backupsUnusable: boolean;
  /** 入れ替える前の DB に戻せる（restore・fresh だけ） */
  canUndo: boolean;
}

/** 原因を見分けたあとの失敗（コアのプロセスの入口が failure をメインへ渡す） */
export class StartError extends Error {
  constructor(readonly failure: StartFailure, cause: unknown) {
    super(failure.message, { cause });
  }
}

/** DB だけがない（消えた・0 バイト）。空の DB で始めると、控えと残っているファイルを片付けてしまうので、開く前に止める */
class DatabaseMissing extends Error {}

const sizeOf = (file: string): number => fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;

/** DB がないのに、使っていた跡（控え・まだ移していない書き込み・更新前の写し・ゴミ箱や添付の中身）があれば投げる。初めての起動なら何もしない */
export function assertDatabasePresent(dataDir: string, folders: readonly FreshFolder[], now: number): void {
  const file = path.join(dataDir, DB_FILE);
  if (sizeOf(file) > 0) return;
  const filled = ({ name }: FreshFolder) => (fs.existsSync(path.join(dataDir, name)) ? fs.readdirSync(path.join(dataDir, name)) : []).some((child) => !child.startsWith("."));
  if (sizeOf(`${file}-wal`) > 0 || fs.existsSync(migrationBackupOf(file)) || listAllBackups(dataDir, now).length > 0 || folders.some(filled))
    throw new DatabaseMissing(`データベース（${file}）がないか、空になっています`);
}

/** 失敗と、その元の失敗（版をそろえる途中の壊れ・空き不足は、cause に入っている） */
function chainOf(e: unknown): unknown[] {
  const out: unknown[] = [];
  for (let at: unknown = e; at !== undefined && at !== null && out.length < 5; at = at instanceof Error ? at.cause : undefined) out.push(at);
  return out;
}

function kindOf(e: unknown, plan: RestorePlan | null): StartFailureKind {
  const chain = chainOf(e);
  const codes = chain.map(errcodeOf).flatMap((c) => (c === null ? [] : [c & 0xff]));
  if (codes.some((c) => c === 5 || c === 6)) return "busy";
  if (codes.includes(13) || chain.some((x) => x instanceof Error && "code" in x && x.code === "ENOSPC")) return "full";
  if (plan?.state === "fix") return plan.kind === "fresh" ? "fresh" : "restore";
  if (codes.some(isDamageCode)) return "damaged";
  if (e instanceof DatabaseMissing) return "missing";
  if (e instanceof NewerDatabase) return "newer";
  return e instanceof MigrationFailure ? "migration" : "other";
}

const usable = (backup: BackupFile, latest: number, pages: boolean): boolean => {
  try {
    checkBackup(backup.file, latest, pages);
    return true;
  } catch {
    return false;
  }
};

const offerOf = ({ file, at }: BackupFile): BackupOffer => ({ name: path.basename(file), at });

/** 並びの初めから見て、中身を確かめて使えると分かった控え（なければ null） */
function firstUsable(backups: readonly BackupFile[], latest: number): BackupOffer | null {
  const best = backups.find((b) => usable(b, latest, true));
  return best ? offerOf(best) : null;
}

/** firstUsable と同じ答えを、全部のページの調べを別スレッドに回して出す（コアが動いている間に使う。同期で調べると、大きな DB で画面も作業も止まる） */
export async function findUsable(backups: readonly BackupFile[], latest: number, workerFile: string): Promise<BackupOffer | null> {
  for (const backup of backups) if (usable(backup, latest, false) && (await pagesIntact(backup.file, workerFile))) return offerOf(backup);
  return null;
}

/** 起動できなかった原因と、選べるもの。控えは database_id を問わない（頭の壊れた DB からは ID を読めないため） */
export function startFailureOf(e: unknown, dataDir: string, latest: number, now: number): StartFailure {
  let plan: RestorePlan | null = null;
  try {
    plan = readRestorePlan(dataDir);
  } catch {
    // 進み具合を読めないこと自体が、もとの失敗
  }
  const kind = kindOf(e, plan);
  const replaced = kind === "restore" || kind === "fresh";
  const failure: StartFailure = { kind, message: errorMessage(e), offer: null, backupsUnusable: false, canUndo: replaced && plan !== null && plan.undoDb.length + plan.undoFolders.length > 0 };
  if (kind !== "damaged" && kind !== "missing" && !replaced) return failure;
  const failed = replaced ? (plan?.backupAt ?? null) : null;
  const backups = listAllBackups(dataDir, now).filter((b) => failed === null || b.at < failed);
  const offer = firstUsable(backups, latest);
  if (offer) return { ...failure, offer };
  const where = kind === "damaged" ? `\nデータベース: ${path.join(dataDir, DB_FILE)}${backups.length > 0 ? `\n控え: ${path.join(dataDir, DB_BACKUPS_FOLDER)}` : ""}` : "";
  return { ...failure, message: `${failure.message}${where}`, backupsUnusable: backups.length > 0 };
}
