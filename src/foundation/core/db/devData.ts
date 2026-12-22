import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { APPLICATION_ID, DB_BACKUPS_FOLDER, DB_FILE, DB_RESTORE_FILE, USER_VERSION_BASE } from "./db";

/** 写さないもの（起動中の印・作り直せるキャッシュ） */
const SKIP = new Set([
  "SingletonLock",
  "SingletonSocket",
  "SingletonCookie",
  "DevToolsActivePort",
  "Cache",
  "Code Cache",
  "GPUCache",
  "GPUPersistentCache",
  "DawnGraphiteCache",
  "DawnWebGPUCache",
  "GraphiteDawnCache",
]);

/**
 * 保存先の直下の、データベースに関わるものか（データベースは下で別に写す）。控え・更新前の写し・よけておいた壊れた DB とフォルダも写さない
 * （becomeAnotherHost を通らないので、開発版でその控えに戻すと、製品版と同じ本体になってしまう）
 */
const isDbEntry = (name: string): boolean => name.startsWith(DB_FILE) || name === DB_BACKUPS_FOLDER || name === DB_RESTORE_FILE || name.includes("-kept-");

/**
 * 機能が足す、写すときの決まり（土台は機能の名前を持たないので、src/app が並べて渡す）。
 * 製品版の動いている途中の仕事を開発版が続けない・製品版と取り合わない（同じキーを取り合うなど）ために使う
 */
export interface DevDataSeedRules {
  /** 写さないもの（保存先の直下からの相対パス。「/」区切り。フォルダなら中も） */
  skip: readonly string[];
  /** 写した DB で空にする表（並びの順に消す。子の表を先に。写した DB にまだなければ飛ばす） */
  emptyTables: readonly string[];
  /** 写した DB で一部の行だけを消す表と、その条件（where は src/app に固定で書いた SQL。外から受け取らない。表がまだなければ飛ばす） */
  deleteRows: readonly { table: string; where: string }[];
  /** 写した DB で既定に戻す設定のキー（settings の行を消す = 既定） */
  resetSettings: readonly string[];
}

/** 表の名前として使ってよい字（SQL に名前のまま入れるため） */
const TABLE_NAME = /^[a-z_][a-z0-9_]*$/;

/**
 * 開発の保存先がまだなければ、本番のデータ（プロジェクト・チャット・画面の設定など）を一度だけ写す。
 * 写したあとは別々のデータになる。データベースは、本番のアプリが動いていても崩れないよう VACUUM INTO で写し、別の本体にする（becomeAnotherHost）。
 * 本番のデータベースがいまの系統（user_version が 300 ＋ 版）でなければ写さない（開けないため。開発版は空のデータベースから作る）。
 * rules は機能が足す写さないもの・空にする表・既定に戻す設定
 */
export function seedDevData(prodDir: string, devDir: string, rules: DevDataSeedRules): boolean {
  if (fs.existsSync(devDir) || !fs.existsSync(prodDir)) return false;
  const skipped = new Set(rules.skip.map((p) => path.join(prodDir, p)));
  fs.cpSync(prodDir, devDir, { recursive: true, filter: (src) => !SKIP.has(path.basename(src)) && !skipped.has(src) && !(path.dirname(src) === path.normalize(prodDir) && isDbEntry(path.basename(src))) });
  const prodDb = path.join(prodDir, DB_FILE);
  if (fs.existsSync(prodDb)) {
    const devDb = path.join(devDir, DB_FILE);
    const db = new DatabaseSync(prodDb, { readOnly: true });
    let copied = false;
    try {
      if (isCurrentLine(db)) {
        db.exec(`VACUUM INTO '${devDb.replaceAll("'", "''")}'`);
        copied = true;
      }
    } finally {
      db.close();
    }
    if (copied) becomeAnotherHost(devDb, rules);
  }
  return true;
}

/** いまの系統の DB か（印が 'KICK' で user_version が 300 より大きい。版が新しすぎるかは開くときに調べる） */
function isCurrentLine(db: DatabaseSync): boolean {
  const pragma = (name: string) => Object.values(db.prepare(`PRAGMA ${name}`).get() as Record<string, number>)[0];
  return pragma("application_id") === APPLICATION_ID && pragma("user_version") > USER_VERSION_BASE;
}

/**
 * 写した DB を別の本体にする: 本体の ID（meta の database_id）を作り直し、端末の表と Kickoff が作ったセッションの覚えを空にする
 * （そのままだと、スマホが製品版と開発版を同じ本体と見なし、製品版につないだ端末のトークンで開発版にも入れるため）。
 * 機能が足した表を空にし、設定を既定に戻す
 */
function becomeAnotherHost(file: string, rules: DevDataSeedRules): void {
  const db = new DatabaseSync(file);
  try {
    db.exec("UPDATE meta SET value = lower(hex(randomblob(16))) WHERE key = 'database_id'");
    // Kickoff が作ったセッションの覚えも空にする（写した先が製品版のセッションを自分のものとして片付けないように）
    db.exec("DELETE FROM devices; DELETE FROM agent_sessions");
    const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?");
    for (const { table, where } of [...rules.emptyTables.map((name) => ({ table: name, where: "1" })), ...rules.deleteRows]) {
      if (!TABLE_NAME.test(table)) throw new Error(`空にする表の名前が正しくありません: ${table}`);
      // 製品版がまだその表を作っていない（前の版）なら、開発版が作るときに空で作る
      if (exists.get(table)) db.exec(`DELETE FROM ${table} WHERE ${where}`);
    }
    // 戻す設定がなければ設定の表に触らない（設定の表がない DB でも写せるように。prepare は表がなければ投げる）
    if (rules.resetSettings.length > 0) {
      const reset = db.prepare("DELETE FROM settings WHERE key = ?");
      for (const key of rules.resetSettings) reset.run(key);
    }
  } finally {
    db.close();
  }
}
