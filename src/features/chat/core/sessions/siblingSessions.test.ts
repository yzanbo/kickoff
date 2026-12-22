import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { testStore, type TestStores } from "@/app/core/testing/testStore";
import { DB_BACKUPS_FOLDER, DB_FILE, DB_RESTORE_FILE } from "@/foundation/core/db/db";
import { appDataDir } from "@/foundation/core/system/appEnv";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { awaitingSessionIds } from "@/features/trash/core/index";
import { siblingSessionCheck } from "./siblingSessions";

/** 製品版と開発版の保存先を作る */
function twoHosts() {
  const root = tempDir();
  const prod = appDataDir(root, "production");
  const dev = appDataDir(root, "development");
  fs.mkdirSync(prod, { recursive: true });
  fs.mkdirSync(dev, { recursive: true });
  return { root, prod, dev };
}

const holdersOf = (store: TestStores) => ({ remembered: store.chatProviderSessions.remembered, awaiting: (ids: readonly string[], db = store.db) => awaitingSessionIds(db, ids) });

const listed = (answer: Set<string> | "unreadable") => (answer === "unreadable" ? answer : [...answer].sort());

test("ほかの Kickoff の DB が使っているセッションだけを返す（自分の保存先は見ない。DB がなければ空）", () => {
  const { root, prod, dev } = twoHosts();
  const store = testStore({ file: path.join(prod, DB_FILE) });
  const project = store.projects.create({ name: "p", repo_path: "/work/p", provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, title: "c", provider: "claude", status: "completed" });
  store.chats.update(chat.id, { session_id: "s-chat" });
  store.chatProviderSessions.save(chat.id, "codex", "s-other-ai", null);
  store.events.add(chat.id, { type: "init", session_id: "s-init", model: "m" });
  store.close();

  const fromDev = siblingSessionCheck(dev, root);
  const holders = holdersOf(store);
  const ids = ["s-chat", "s-init", "s-other-ai", "s-none"];
  assert.deepEqual(listed(fromDev(ids, holders)), ["s-chat", "s-init", "s-other-ai"]);
  // 相手がまだ前の版で、記録の索引・写し元の表・戻した会話の表がなくても答えは同じ
  const older = testStore({ file: path.join(prod, DB_FILE) });
  older.db.exec("DROP INDEX idx_chat_events_session; DROP INDEX idx_chat_events_upload; DROP TABLE session_sources; DROP TABLE restored_sessions;");
  older.close();
  assert.deepEqual(listed(fromDev(ids, holders)), ["s-chat", "s-init", "s-other-ai"]);
  // 製品版から見ると、開発版の DB はないので空（自分の DB は見ない）
  assert.deepEqual(listed(siblingSessionCheck(prod, root)(["s-chat"], holders)), []);
});

test("ほかの Kickoff の DB が読めない（版が違って表がない・壊れている）ときは、使っているかが分からないと答える", () => {
  const { root, prod, dev } = twoHosts();
  const none = { remembered: () => new Set<string>(), awaiting: () => new Set<string>() };
  fs.writeFileSync(path.join(prod, DB_FILE), "Kickoff のデータベースではない");
  assert.equal(siblingSessionCheck(dev, root)(["s1", "s2"], none), "unreadable");
  fs.unlinkSync(path.join(prod, DB_FILE));
  const store = testStore({ file: path.join(prod, DB_FILE) });
  store.db.exec("PRAGMA foreign_keys = OFF; DROP TABLE chat_events;");
  store.close();
  assert.equal(siblingSessionCheck(dev, root)(["s1"], none), "unreadable");
});

test("ほかの Kickoff の DB だけがなく、控えか戻している途中の印があれば、使っているかが分からないと答える（戻したあとに使うものが分からない）", () => {
  for (const name of [DB_BACKUPS_FOLDER, DB_RESTORE_FILE]) {
    const root = tempDir();
    fs.mkdirSync(path.join(appDataDir(root, "production"), name), { recursive: true });
    const none = { remembered: () => new Set<string>(), awaiting: () => new Set<string>() };
    assert.equal(siblingSessionCheck(appDataDir(root, "development"), root)(["s1"], none), "unreadable");
  }
});
