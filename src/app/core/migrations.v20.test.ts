import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { AI_SHOW_VISUAL_TOOL } from "@shared/chat/indexedTools";
import { visualIdLine } from "@shared/chat/visualEvent";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { testStore } from "@/app/core/testing/testStore";
import { MIGRATIONS } from "./migrations";

test("移行 v20: v19 の DB を開くと新しい図の本文・題名が全文検索に入り、過去図・失敗・サブエージェント・題名無変更の描き直しは除外され整合性が保たれる", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v19 = openDb(file, MIGRATIONS.slice(0, 19));
  const project = Number(v19.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const chat = Number(v19.prepare("INSERT INTO chats (project_id, provider, permission_mode, title, status) VALUES (?, 'claude', 'default', 'c', 'completed') RETURNING id").get(project)!.id);
  const insert = v19.prepare("INSERT INTO chat_events (chat_id, type, data) VALUES (?, ?, ?) RETURNING id");
  const ins = (type: string, data: Record<string, unknown>) => Number(insert.get(chat, type, JSON.stringify(data))!.id);

  const userId = ins("user", { text: "構成を図にして" });
  ins("tool_use", { id: "old1", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", code: "<svg/>", lead: "旧チャットの図の前説明", title: "旧チャットの図題名" } });
  ins("tool_result", { tool_use_id: "old1", content: visualIdLine("v-11111111"), is_error: false });
  const showId = ins("visual", { action: "show", visual_id: "v-22222222", kind: "svg", code: "<svg>移行前非検索コード</svg>", title: "移行前初期題名", lead: "移行前図前文です" });
  const updChangedId = ins("visual", { action: "update", visual_id: "v-22222222", code: "<svg>2</svg>", title: "移行後改題名", title_changed: true });
  ins("visual", { action: "update", visual_id: "v-22222222", code: "<svg>3</svg>", title: "無変更再保存" });
  ins("visual", { action: "error", tool: "show", error: "移行前エラー除外文", title: "移行前失敗題名" });
  ins("visual", { action: "show", visual_id: "v-33333333", kind: "svg", code: "<svg/>", title: "サブ図除外題名", lead: "サブ図除外前文", parent: "agent-1" });
  v19.close();

  const db = openDb(file, MIGRATIONS.slice(0, 20));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 20);
    db.prepare("INSERT INTO chat_event_search(chat_event_search) VALUES('integrity-check')").run();

    const searchIds = (kw: string) =>
      (db.prepare("SELECT rowid FROM chat_event_search WHERE chat_event_search MATCH ? ORDER BY rowid").all(`"${kw}"`) as { rowid: number }[]).map((r) => r.rowid);

    assert.deepEqual(searchIds("構成を図"), [userId]);
    assert.deepEqual(searchIds("旧チャットの図"), []);
    assert.deepEqual(searchIds("移行前図前文"), [showId]);
    assert.deepEqual(searchIds("移行前初期題名"), [showId]);
    assert.deepEqual(searchIds("移行前非検索コード"), []);
    assert.deepEqual(searchIds("移行後改題名"), [updChangedId]);
    assert.deepEqual(searchIds("無変更再保存"), []);
    assert.deepEqual(searchIds("移行前エラー除外"), []);
    assert.deepEqual(searchIds("移行前失敗題名"), []);
    assert.deepEqual(searchIds("サブ図除外"), []);
  } finally {
    db.close();
  }
});

test("store.events.search: 新しい図の前の文・最新改題が type=visual で検索でき、setParent 後付けで索引・LIKE 双方から即除外される", () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "検索", status: "running" });

  // 過去チャット旧形式の図は対象外
  store.events.add(chat.id, { type: "tool_use", id: "old1", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", code: "<svg/>", lead: "過去旧前文ABC", title: "過去旧題名" } });
  store.events.add(chat.id, { type: "tool_result", tool_use_id: "old1", content: visualIdLine("v-aaaaaaaa"), is_error: false });

  // メインの show（3 文字以上 trigram キーワード & 2 文字 LIKE キーワード）
  const show = store.events.add(chat.id, {
    type: "visual",
    action: "show",
    visual_id: "v-bbbbbbbb",
    kind: "mermaid",
    code: "flowchart LR\nHiddenCodeNode-->Target",
    title: "通信構成図XY",
    lead: "全体の流れを描きました",
  });
  const updSame = store.events.add(chat.id, { type: "visual", action: "update", visual_id: "v-bbbbbbbb", code: "flowchart LR\nA-->B", title: "同じ通信構成" });
  const updRename = store.events.add(chat.id, { type: "visual", action: "update", visual_id: "v-bbbbbbbb", code: "flowchart LR\nA-->C", title: "改訂ネットワーク図", title_changed: true });
  store.events.add(chat.id, { type: "visual", action: "error", tool: "show", error: "エラー除外本文", title: "失敗除外題名", code: "<svg>ErrHidden</svg>" });
  store.events.add(chat.id, { type: "visual", action: "show", visual_id: "v-cccccccc", kind: "svg", code: "<svg/>", title: "初期サブ題名", lead: "初期サブ前文", parent: "agent-0" });

  // parent が後から確定する図
  const pending = store.events.add(chat.id, { type: "visual", action: "show", visual_id: "v-dddddddd", kind: "svg", code: "<svg/>", title: "仮題QZ", lead: "未確定図前文QZ" });

  const hitsLead = store.events.search("全体の流れ");
  assert.deepEqual(hitsLead.map((h) => [h.event_id, h.type]), [[show.id, "visual"]]);
  const hitsShowTitle = store.events.search("通信構成図XY");
  assert.deepEqual(hitsShowTitle.map((h) => [h.event_id, h.type]), [[show.id, "visual"]]);
  const hitsRename = store.events.search("改訂ネットワーク図");
  assert.deepEqual(hitsRename.map((h) => [h.event_id, h.type]), [[updRename.id, "visual"]]);
  assert.equal(store.events.search("HiddenCodeNode").length, 0);
  assert.equal(store.events.search("同じ通信構成").length, 0);
  assert.notEqual(hitsSameId(store, updSame.id), true);
  assert.equal(store.events.search("過去旧前文ABC").length, 0);
  assert.equal(store.events.search("エラー除外本文").length, 0);
  assert.equal(store.events.search("初期サブ前文").length, 0);

  // parent 確定前は見つかっていた（trigram と 2 文字 LIKE の両方）
  assert.deepEqual(store.events.search("未確定図前文QZ").map((h) => h.event_id), [pending.id]);
  assert.deepEqual(store.events.search("仮題QZ").map((h) => h.event_id), [pending.id]);
  assert.deepEqual(store.events.search("QZ").map((h) => h.event_id), [pending.id]);

  // setParent 後は即除外される
  store.events.setParent(chat.id, pending.id, "visual", "agent-9");
  assert.equal(store.events.search("未確定図前文QZ").length, 0);
  assert.equal(store.events.search("QZ").length, 0);
});

function hitsSameId(store: ReturnType<typeof testStore>, id: number): boolean {
  return store.events.search("同じ").some((h) => h.event_id === id);
}
