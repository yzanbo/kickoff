import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "vitest";
import { seedDevData, type DevDataSeedRules } from "./devData";
import { APPLICATION_ID } from "./db";
import { tempDir } from "@/foundation/core/testing/tempDir";

/** 機能が足す決まりなし（土台だけの写し方） */
const NO_RULES: DevDataSeedRules = { skip: [], emptyTables: [], deleteRows: [], resetSettings: [] };

test("seedDevData: 開発の保存先がなければ、本番のデータを一度だけ写す（起動中の印・キャッシュは写さない）", () => {
  const root = tempDir();
  const prod = path.join(root, "Kickoff");
  const dev = path.join(root, "Kickoff Dev");
  fs.mkdirSync(path.join(prod, "Local Storage"), { recursive: true });
  fs.writeFileSync(path.join(prod, "Local Storage", "leveldb"), "settings");
  fs.writeFileSync(path.join(prod, "token"), "x".repeat(32));
  fs.writeFileSync(path.join(prod, "SingletonLock"), "");
  fs.mkdirSync(path.join(prod, "Cache"));
  // 控えに関わるものは写さない（開発版で製品版の控えに戻すと、同じ本体になってしまう）。同じ名前でも、直下でなければ写す
  for (const name of ["db-backups", "uploads-kept-20261223T000000Z", "notes/db-backups"]) fs.mkdirSync(path.join(prod, name), { recursive: true });
  for (const name of ["kickoff.db.before-338", "kickoff.db-kept-20261223T000000Z", "db-restore.json"]) fs.writeFileSync(path.join(prod, name), "");
  // 本番のアプリが開いたままの（WAL に書きかけがある）データベース
  const db = new DatabaseSync(path.join(prod, "kickoff.db"));
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE projects (name TEXT); INSERT INTO projects VALUES ('kickoff');");
  db.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO meta VALUES ('database_id', 'prod-id');");
  db.exec("CREATE TABLE devices (id INTEGER PRIMARY KEY, name TEXT, token_hash TEXT); INSERT INTO devices (name, token_hash) VALUES ('Pixel', 'h');");
  db.exec("CREATE TABLE agent_sessions (session_id TEXT PRIMARY KEY); INSERT INTO agent_sessions VALUES ('s-prod');");
  db.exec(`PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = 301;`);

  assert.equal(seedDevData(prod, dev, NO_RULES), true);
  assert.equal(fs.readFileSync(path.join(dev, "Local Storage", "leveldb"), "utf8"), "settings");
  assert.ok(fs.existsSync(path.join(dev, "token")));
  assert.ok(!fs.existsSync(path.join(dev, "SingletonLock")));
  assert.ok(!fs.existsSync(path.join(dev, "Cache")));
  assert.deepEqual(fs.readdirSync(dev).sort(), ["Local Storage", "kickoff.db", "notes", "token"]);
  assert.ok(fs.existsSync(path.join(dev, "notes", "db-backups")));
  const copy = new DatabaseSync(path.join(dev, "kickoff.db"));
  assert.deepEqual(copy.prepare("SELECT name FROM projects").all().map((r) => r.name), ["kickoff"]);
  // 写した先は別の本体: 本体の ID を作り直し、端末の表と Kickoff が作ったセッションの覚えを空にする（本番の DB は変えない）
  const devId = (copy.prepare("SELECT value FROM meta WHERE key = 'database_id'").get() as { value: string }).value;
  assert.match(devId, /^[0-9a-f]{32}$/);
  assert.deepEqual(copy.prepare("SELECT * FROM devices").all(), []);
  assert.deepEqual(copy.prepare("SELECT * FROM agent_sessions").all(), []);
  assert.equal((db.prepare("SELECT value FROM meta WHERE key = 'database_id'").get() as { value: string }).value, "prod-id");
  assert.equal(db.prepare("SELECT * FROM devices").all().length, 1);
  copy.close();

  // 写したあとは別々のデータ（2 回目は何もしない）
  db.exec("INSERT INTO projects VALUES ('dandori')");
  assert.equal(seedDevData(prod, dev, NO_RULES), false);
  db.close();
});

test("seedDevData: 本番のデータがなければ何もしない", () => {
  const root = tempDir();
  assert.equal(seedDevData(path.join(root, "Kickoff"), path.join(root, "Kickoff Dev"), NO_RULES), false);
  assert.ok(!fs.existsSync(path.join(root, "Kickoff Dev")));
});

test("seedDevData: 本番のデータベースが前の系統（200 ＋ 版）なら、データベースだけ写さない（開発版は空から作る）", () => {
  const root = tempDir();
  const prod = path.join(root, "Kickoff");
  const dev = path.join(root, "Kickoff Dev");
  fs.mkdirSync(prod);
  fs.writeFileSync(path.join(prod, "token"), "x".repeat(32));
  const db = new DatabaseSync(path.join(prod, "kickoff.db"));
  db.exec(`CREATE TABLE projects (name TEXT); PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = 238;`);
  db.close();
  assert.equal(seedDevData(prod, dev, NO_RULES), true);
  assert.ok(fs.existsSync(path.join(dev, "token")));
  assert.ok(!fs.existsSync(path.join(dev, "kickoff.db")));
});

test("seedDevData: 機能が足した決まりで、保存先の直下のものを写さず、写した DB の表を空にし・一部の行だけを消し、設定を既定に戻す（決まりがなければ、どれも写したまま）", () => {
  const root = tempDir();
  const prod = path.join(root, "Kickoff");
  fs.mkdirSync(path.join(prod, "meetingRecordings", "1"), { recursive: true });
  fs.writeFileSync(path.join(prod, "meetingRecordings", "1", "part-0001.m4a"), "audio");
  // 直下でない同じ名前のものは写す（直下からの相対パスで比べる）
  fs.mkdirSync(path.join(prod, "uploads", "meetingRecordings"), { recursive: true });
  const db = new DatabaseSync(path.join(prod, "kickoff.db"));
  db.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO meta VALUES ('database_id', 'prod-id');");
  db.exec("CREATE TABLE devices (id INTEGER PRIMARY KEY); CREATE TABLE agent_sessions (session_id TEXT PRIMARY KEY);");
  db.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO settings VALUES ('hotkey', '\"Cmd+R\"'), ('theme', '\"dark\"');");
  db.exec("CREATE TABLE recordings (id INTEGER PRIMARY KEY); INSERT INTO recordings VALUES (1); CREATE TABLE rows (id INTEGER PRIMARY KEY, mine INTEGER); INSERT INTO rows VALUES (1, 0), (2, 1); CREATE TABLE recording_ops (recording_id INTEGER REFERENCES recordings(id)); INSERT INTO recording_ops VALUES (1);");
  db.exec(`PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = 317;`);
  db.close();
  const rules: DevDataSeedRules = { skip: ["meetingRecordings"], emptyTables: ["recording_ops", "recordings", "not_yet_created"], deleteRows: [{ table: "rows", where: "mine = 1" }, { table: "not_yet_created", where: "mine = 1" }], resetSettings: ["hotkey"] };

  const dev = path.join(root, "Kickoff Dev");
  assert.equal(seedDevData(prod, dev, rules), true);
  assert.ok(!fs.existsSync(path.join(dev, "meetingRecordings")));
  assert.ok(fs.existsSync(path.join(dev, "uploads", "meetingRecordings")));
  const copy = new DatabaseSync(path.join(dev, "kickoff.db"));
  assert.deepEqual(copy.prepare("SELECT * FROM recordings").all(), []);
  assert.deepEqual(copy.prepare("SELECT * FROM recording_ops").all(), []);
  assert.deepEqual(copy.prepare("SELECT id FROM rows").all().map((r) => r.id), [1]);
  assert.deepEqual(copy.prepare("SELECT key FROM settings").all().map((r) => r.key), ["theme"]);
  copy.close();

  // 決まりがなければ、どれも写して残す
  const plain = path.join(root, "Kickoff Plain");
  assert.equal(seedDevData(prod, plain, NO_RULES), true);
  assert.ok(fs.existsSync(path.join(plain, "meetingRecordings", "1", "part-0001.m4a")));
  const kept = new DatabaseSync(path.join(plain, "kickoff.db"));
  assert.equal(kept.prepare("SELECT * FROM recordings").all().length, 1);
  assert.equal(kept.prepare("SELECT * FROM settings").all().length, 2);
  kept.close();

  // 表の名前でないものは SQL に入れない
  assert.throws(() => seedDevData(prod, path.join(root, "Kickoff Bad"), { ...NO_RULES, emptyTables: ["x; DROP TABLE meta"] }), /表の名前が正しくありません/);
});
