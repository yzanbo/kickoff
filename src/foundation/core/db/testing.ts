// わざと壊す DB（控え・壊れの見分け・控えに戻すテストが使う）。テストからだけ使う
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { APPLICATION_ID, USER_VERSION_BASE } from "./db";

/** 表・索引 2 つ・全文検索の入った小さな DB（WAL。本物の DB と同じく、検索は元の表を持つ） */
export function sampleDb(file: string): DatabaseSync {
  // defensive を外すのは、検索の索引の中身を消して壊すため（breakSearch）
  const db = new DatabaseSync(file, { defensive: false });
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL, tag TEXT) STRICT;
    CREATE INDEX idx_notes_body ON notes(body);
    CREATE INDEX idx_notes_tag ON notes(tag) WHERE tag IS NOT NULL;
    CREATE VIRTUAL TABLE note_search USING fts5(body, content = 'notes', content_rowid = 'id', tokenize = 'trigram');`);
  const add = db.prepare("INSERT INTO notes (body, tag) VALUES (?, ?)");
  db.exec("BEGIN");
  for (let i = 0; i < 300; i++) add.run(`メモ ${i} ${"あ".repeat(40)}`, i % 3 === 0 ? "印" : null);
  db.exec("COMMIT; INSERT INTO note_search(note_search) VALUES ('rebuild');");
  return db;
}

/** Kickoff の印と版 1 の付いた小さな DB（label = どれかを見分ける文。書き終えて閉じる） */
export function kickoffDb(file: string, label: string): void {
  const db = sampleDb(file);
  db.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT; PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = ${USER_VERSION_BASE + 1};`);
  db.prepare("INSERT INTO meta (key, value) VALUES ('label', ?)").run(label);
  db.close();
}

/** 検索の索引の中身を消す */
export const breakSearch = (db: DatabaseSync): void => db.exec("DELETE FROM note_search_data WHERE id > 10");

/** 索引の行の数を表と合わなくする（2 つの索引の置き場所を取り替える） */
export function breakIndexCount(file: string): void {
  const db = new DatabaseSync(file, { defensive: false });
  try {
    const root = (name: string) => rootPage(db, name);
    const [body, tag] = [root("idx_notes_body"), root("idx_notes_tag")];
    db.exec(`PRAGMA writable_schema = ON;
      UPDATE sqlite_master SET rootpage = ${tag} WHERE name = 'idx_notes_body';
      UPDATE sqlite_master SET rootpage = ${body} WHERE name = 'idx_notes_tag';`);
  } finally {
    db.close();
  }
}

/** 表・索引の根のページを 0xff で埋める（だれも開いていない DB に使う） */
export function clearPage(file: string, name: string): void {
  const db = new DatabaseSync(file);
  let page: number;
  let size: number;
  try {
    page = rootPage(db, name);
    size = Number(db.prepare("PRAGMA page_size").get()?.page_size);
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
  writeAt(file, (page - 1) * size, Buffer.alloc(size, 0xff));
}

/** ファイルの頭（SQLite の印）を壊す */
export const breakHeader = (file: string): void => writeAt(file, 0, Buffer.alloc(100, 0xff));

const rootPage = (db: DatabaseSync, name: string): number => Number(db.prepare("SELECT rootpage FROM sqlite_master WHERE name = ?").get(name)?.rootpage);

function writeAt(file: string, at: number, bytes: Buffer): void {
  const fd = fs.openSync(file, "r+");
  try {
    fs.writeSync(fd, bytes, 0, bytes.length, at);
  } finally {
    fs.closeSync(fd);
  }
}
