import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { errorMessage } from "@shared/foundation/errors";
import { timed } from "@/foundation/core/system/stallWatch";
import { startIncremental, switchToIncremental } from "./autoVacuum";

/** 保存先の中のデータベースのファイル名 */
export const DB_FILE = "kickoff.db";
/** 保存先の中の、DB の控えのフォルダ（backup.ts） */
export const DB_BACKUPS_FOLDER = "db-backups";
/** 保存先の中の、控えに戻している途中の進み具合のファイル */
export const DB_RESTORE_FILE = "db-restore.json";

/** SQLite で今の時刻（ISO 8601・ミリ秒まで）を作る式 */
export const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

/** Kickoff のデータベースの印（PRAGMA application_id。'KICK'） */
export const APPLICATION_ID = 0x4b49434b;

/** PRAGMA user_version は、この数に版を足して持つ（v1 = 301。前の系統の 200 ＋ 版・リリース前の 100 ＋ 版とは別） */
export const USER_VERSION_BASE = 300;

/** スキーマの 1 版（版ごとに 1 つのトランザクションで流す。組み立ては @/app/core/migrations.ts） */
export interface Migration {
  readonly version: number;
  readonly sql: string;
}

/** 新しい Kickoff で開いたことのある DB（この Kickoff では開けない。壊れてはいない） */
export class NewerDatabase extends Error {}
/** 版をそろえられなかった（元の失敗は cause） */
export class MigrationFailure extends Error {}

/** データベースの系統と版。empty: 作ったばかり（空） / current: いまの系統の v<version> */
export type SchemaState = { kind: "empty" } | { kind: "current"; version: number };

const pragmaNumber = (db: DatabaseSync, name: "user_version" | "application_id") =>
  (db.prepare(`PRAGMA ${name}`).get() as Record<string, number>)[name];

/**
 * 開いたデータベースが何かを調べる（読むだけ）。印が 'KICK' で user_version が 301〜300＋latest か、空の DB だけを通し、
 * ほか（ほかのアプリ・前の系統・リリース前・このアプリより新しい版）は、データに触らずに例外を投げる
 */
export function inspectSchema(db: DatabaseSync, latest: number): SchemaState {
  const applicationId = pragmaNumber(db, "application_id");
  const raw = pragmaNumber(db, "user_version");
  if (applicationId === APPLICATION_ID && raw > USER_VERSION_BASE && raw <= USER_VERSION_BASE + latest) {
    return { kind: "current", version: raw - USER_VERSION_BASE };
  }
  if (applicationId === 0 && raw === 0) {
    const { objects } = db.prepare("SELECT count(*) AS objects FROM sqlite_master").get() as { objects: number };
    if (objects === 0) return { kind: "empty" };
  }
  const Failure = applicationId === APPLICATION_ID && raw > USER_VERSION_BASE + latest ? NewerDatabase : Error;
  throw new Failure(
    `Kickoff のデータベースではないか、対応していない版のため開けません（application_id = ${applicationId}、user_version = ${raw}）。データには触れていません`,
  );
}

/** いまの版より新しい版を順に流す（版ごとに 1 つのトランザクション。印と user_version も同じトランザクションで付ける） */
function migrate(db: DatabaseSync, migrations: readonly Migration[], from: number) {
  for (const m of migrations) {
    if (m.version <= from) continue;
    db.exec("BEGIN");
    try {
      db.exec(m.sql);
      db.exec(`PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = ${USER_VERSION_BASE + m.version};`);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
}

/** 版をそろえる前の写しのファイル（DB のファイルの名前に足す。1 世代で、そろえるたびに書き直す） */
export const migrationBackupOf = (file: string): string => `${file}.before-update`;

/**
 * 版をそろえる前に、いまの DB を写す（途中の版で止まると、新しい Kickoff はその版を流せず、前の Kickoff は新しすぎて開けないので、
 * 前の Kickoff で開ける DB を残す）。書きかけの写しで前の写しを消さないよう、別の名前に書いてから置き換える
 */
function backupBeforeMigrate(db: DatabaseSync, backup: string): string {
  const writing = `${backup}.tmp`;
  fs.rmSync(writing, { force: true });
  db.exec(`VACUUM INTO '${writing.replaceAll("'", "''")}'`);
  fs.renameSync(writing, backup);
  return backup;
}

/** 版をそろえられなかったときの文（そろえる前の写しの場所と、前の Kickoff に戻す手順。WAL の残りは写しに当たると壊すので消してもらう） */
function migrationFailure(e: unknown, file: string, backup: string, from: number, to: number): Error {
  const name = path.basename(file);
  return new MigrationFailure(
    `データベースの版を v${from} から v${to} へそろえられませんでした（${errorMessage(e)}）。そろえる前の写しが ${backup} にあります。` +
      `前の Kickoff に戻すときは、Kickoff を終了してから、この写しの名前を ${name} に変えて置き換え、同じフォルダの ${name}-wal と ${name}-shm があれば消してください`,
    { cause: e },
  );
}

/** DB を作ったときに決めた ID（meta の表。画面が覚えている ID 入りの表示の状態を、DB を作り直したら捨てる目印） */
export function readDatabaseId(db: Pick<DatabaseSync, "prepare">): string {
  return (db.prepare("SELECT value FROM meta WHERE key = 'database_id'").get() as { value: string }).value;
}

/**
 * Kickoff のデータベースを開く: 何のデータベースかを触る前に調べる（違えば例外）→ WAL・外部キー → 版をそろえる（前の版の DB なら先に写す）→
 * 空きを少しずつ返せる設定に切り替える（前からの DB で 1 回だけ）→ 詰まりの見張りの名前付け。
 * backupFile = 版をそろえる前の写しの置き場、onCompacting = 切り替えの詰め直しを始める前に呼ぶ
 */
export const openDb = timed("boot:openDatabase", (file: string, migrations: readonly Migration[], backupFile: string = migrationBackupOf(file), onCompacting: () => void = () => {}): DatabaseSync => {
  const db = new DatabaseSync(file);
  try {
    // WAL にするとファイルが変わるので、その前に調べる
    const state = inspectSchema(db, migrations.at(-1)?.version ?? 0);
    if (state.kind === "empty") startIncremental(db);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    const from = state.kind === "current" ? state.version : 0;
    const latest = migrations.at(-1)?.version ?? 0;
    // 作ったばかりの DB と、もう最新の DB は写さない（守るデータがない・何も変えない）
    const backup = state.kind === "current" && from < latest ? timed("boot:backupBeforeMigrate", backupBeforeMigrate)(db, backupFile) : null;
    try {
      timed("boot:migrate", migrate)(db, migrations, from);
    } catch (e) {
      throw backup === null ? e : migrationFailure(e, file, backup, from, latest);
    }
    timed("boot:compact", switchToIncremental)(db, onCompacting);
    return timeStatements(db);
  } catch (e) {
    db.close();
    throw e;
  }
});

/**
 * 詰まりの見張り（system/stallWatch.ts）に SQL の名前を付ける: prepare を包み、文の run / get / all / iterate と exec を
 * 「sqlite:<select|insert|update|delete> <表>」の名前で測る（名前は遅かったときだけ作る）。店のコードは変えない
 */
function timeStatements(db: DatabaseSync): DatabaseSync {
  const prepare = db.prepare.bind(db);
  const exec = db.exec.bind(db);
  db.prepare = (sql, options) => {
    const label = () => sqliteLabel(sql);
    const stmt = timed(label, prepare)(sql, options);
    stmt.run = timed(label, stmt.run.bind(stmt)) as typeof stmt.run;
    stmt.get = timed(label, stmt.get.bind(stmt)) as typeof stmt.get;
    stmt.all = timed(label, stmt.all.bind(stmt)) as typeof stmt.all;
    // iterate は作るときだけ（読み進める分は呼んだ側の時間に入る）
    stmt.iterate = timed(label, stmt.iterate.bind(stmt)) as typeof stmt.iterate;
    return stmt;
  };
  db.exec = timed(sqliteLabel, exec);
  return db;
}

/** SQL の頭から、詰まりの記録に書く名前を作る（「sqlite:select chat_events」など。表が読めなければ動詞だけ） */
export function sqliteLabel(sql: string): string {
  const head = sql.trimStart();
  const verb = (/^\w+/.exec(head)?.[0] ?? "?").toLowerCase();
  const table =
    verb === "insert" || verb === "replace"
      ? /\bINTO\s+["`[]?(\w+)/i.exec(head)?.[1]
      : verb === "update"
        ? /^UPDATE\s+(?:OR\s+\w+\s+)?["`[]?(\w+)/i.exec(head)?.[1]
        : /\bFROM\s+["`[]?(\w+)/i.exec(head)?.[1];
  return table ? `sqlite:${verb} ${table}` : `sqlite:${verb}`;
}
