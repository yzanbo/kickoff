// DB の控えの類いの、置き場と名前（設定の「ストレージ」が測り、消すもの）。同じときに残したものは 1 件にまとめる
import fs from "node:fs";
import path from "node:path";
import { listAllBackups, listBackups } from "@/foundation/core/db/backup";
import { DB_FILE, migrationBackupOf } from "@/foundation/core/db/db";
import { restoredMigrationBackupOf } from "@/foundation/core/db/restore";

/** 引っ越しの前の控え。引っ越しの機能（features/folderMove）を消したあとも残るので、名前はここで持つ */
export const FOLDER_MOVE_BACKUPS = path.join("folder-move", "backups");

export interface BackupPlaces {
  dataDir: string;
  databaseId: string;
  now(): number;
  /** 控えに戻したときに、ゴミ箱の置き場の中へよけたもの（<置き場>/kept-<ID>）を探す置き場 */
  trashDirs(): string[];
}

const DB = (dataDir: string) => path.join(dataDir, DB_FILE);
const namesIn = (dir: string): string[] => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);
const present = (files: string[]) => files.filter((file) => fs.existsSync(file));

/** いまのデータベースの毎日の控え（新しい順） */
export const dailyBackups = ({ dataDir, databaseId, now }: BackupPlaces) => listBackups(dataDir, databaseId, now());

/** 更新前の写しと、写している途中で落ちて残ったもの（写すのは起動のときだけなので、起動のあとにあるものは残り物） */
export function updateBackups({ dataDir }: BackupPlaces): { copy: string | null; unfinished: string[] } {
  const copy = migrationBackupOf(DB(dataDir));
  return { copy: present([copy])[0] ?? null, unfinished: present([`${copy}.tmp`, `${restoredMigrationBackupOf(DB(dataDir))}.tmp`]) };
}

/** 控えに戻した・新しく始めたときに残したもの。id は、同じときに残したものに共通の日時 */
export interface AsidePlaces {
  id: string;
  /** 戻す前のデータベースのファイル */
  database: string[];
  /** ゴミ箱・添付・ファイルの控えのフォルダ */
  folders: string[];
}

const BROKEN = new RegExp(`^${DB_FILE.replace(".", "\\.")}\\.broken-([0-9A-Z]+)(?:-wal|-shm)?$`);
const KEPT = /^(?:.+-)?kept-([0-9A-Z]+)$/;

/** 新しい順 */
export function asidePlaces({ dataDir, trashDirs }: BackupPlaces): AsidePlaces[] {
  const found = new Map<string, AsidePlaces>();
  const add = (id: string | undefined, kind: "database" | "folders", file: string) => {
    if (id === undefined) return;
    const one = found.get(id) ?? { id, database: [], folders: [] };
    one[kind].push(file);
    found.set(id, one);
  };
  for (const name of namesIn(dataDir)) {
    add(BROKEN.exec(name)?.[1], "database", path.join(dataDir, name));
    add(KEPT.exec(name)?.[1], "folders", path.join(dataDir, name));
  }
  for (const dir of trashDirs()) for (const name of namesIn(dir)) add(KEPT.exec(name)?.[1], "folders", path.join(dir, name));
  return [...found.values()].toSorted((a, b) => b.id.localeCompare(a.id));
}

/** 戻した控えを、新しい形にそろえる前の写し（なければ null） */
export const restoredCopy = ({ dataDir }: BackupPlaces): string | null => present([restoredMigrationBackupOf(DB(dataDir))])[0] ?? null;

/** いまのものでないデータベース（「新しく始める」で変わる前）の、毎日の控え */
export function formerBackups(places: BackupPlaces): string[] {
  const own = new Set(dailyBackups(places).map((b) => b.file));
  return listAllBackups(places.dataDir, places.now()).flatMap((b) => (own.has(b.file) ? [] : [b.file]));
}

/** 引っ越しの前の控え（1 回分ごとのフォルダ） */
export function folderMoveBackups({ dataDir }: BackupPlaces): string[] {
  const dir = path.join(dataDir, FOLDER_MOVE_BACKUPS);
  return namesIn(dir).map((name) => path.join(dir, name));
}

/** よけたものの名前の日時（20261224T213000123Z）を時刻に（読めなければ null） */
export function asideTimeOf(id: string): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z$/.exec(id);
  if (!m) return null;
  const [y, mo, d, h, mi, s, ms] = m.slice(1).map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h, mi, s, ms));
}
