import assert from "node:assert/strict";
import { test } from "vitest";
import { AI_SHOW_VISUAL_TOOL, AI_UPDATE_VISUAL_TOOL } from "@shared/chat/indexedTools";
import { visualIdLine } from "@shared/chat/visualEvent";
import { testStore } from "@/app/core/testing/testStore";

test("findVisualTitle: mainOnly 指定時はサブエージェントの図・描き直しを除外し、500 件超チャンクと壊れた入力も安全に扱う", () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  const add = store.events.add.bind(store.events);

  // 新形式のメイン図とサブエージェントによる描き直し
  add(chat.id, { type: "visual", action: "show", visual_id: "v-11111111", kind: "svg", code: "<svg/>", title: "  メイン題  ", lead: "説明" });
  add(chat.id, { type: "visual", action: "update", visual_id: "v-11111111", code: "<svg>2</svg>", title: "サブ改題", title_changed: true, parent: "agent-1" });
  assert.deepEqual(store.events.findVisualTitle(chat.id, "v-11111111"), { exists: true, title: "サブ改題" });
  assert.deepEqual(store.events.findVisualTitle(chat.id, "v-11111111", { mainOnly: true }), { exists: true, title: "メイン題" });

  // サブエージェント専用の図
  add(chat.id, { type: "visual", action: "show", visual_id: "v-22222222", kind: "svg", code: "<svg/>", title: "サブ専用", lead: "説明", parent: "agent-1" });
  assert.deepEqual(store.events.findVisualTitle(chat.id, "v-22222222"), { exists: true, title: "サブ専用" });
  assert.deepEqual(store.events.findVisualTitle(chat.id, "v-22222222", { mainOnly: true }), { exists: false, title: null });

  // 過去チャット互換（500 件超の IN チャンク＋input がオブジェクトでない壊れた行＋サブエージェント更新除外）
  for (let i = 0; i < 510; i++) {
    const id = `legacy-${i}`;
    add(chat.id, { type: "tool_use", id, name: "Bash", input: { command: "true" } });
    add(chat.id, { type: "tool_result", tool_use_id: id, content: visualIdLine("v-33333333"), is_error: false });
  }
  add(chat.id, { type: "tool_use", id: "broken-in", name: AI_SHOW_VISUAL_TOOL, input: "not-an-object" as never });
  add(chat.id, { type: "tool_result", tool_use_id: "broken-in", content: visualIdLine("v-33333333"), is_error: false });
  add(chat.id, { type: "tool_use", id: "old-upd", name: AI_UPDATE_VISUAL_TOOL, input: { visual_id: "v-33333333", code: "<svg/>", title: "  旧確定題 " } });
  add(chat.id, { type: "tool_result", tool_use_id: "old-upd", content: visualIdLine("v-33333333"), is_error: false });
  add(chat.id, { type: "tool_use", id: "old-sub-upd", name: AI_UPDATE_VISUAL_TOOL, input: { visual_id: "v-33333333", code: "<svg/>", title: "旧サブ改題" }, parent: "agent-2" });
  add(chat.id, { type: "tool_result", tool_use_id: "old-sub-upd", content: visualIdLine("v-33333333"), is_error: false, parent: "agent-2" });

  assert.deepEqual(store.events.findVisualTitle(chat.id, "v-33333333"), { exists: true, title: "旧サブ改題" });
  assert.deepEqual(store.events.findVisualTitle(chat.id, "v-33333333", { mainOnly: true }), { exists: true, title: "旧確定題" });
});

test("parentedVisualsInRange: 指定範囲内で parent を持つ visual イベントだけを ID 順で返す", () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "running" });
  const r0 = store.events.add(chat.id, { type: "result", status: "completed" });
  const vMain = store.events.add(chat.id, { type: "visual", action: "show", visual_id: "v-aaaaaaaa", kind: "svg", code: "<svg/>", lead: "メイン" });
  const vSub = store.events.add(chat.id, { type: "visual", action: "show", visual_id: "v-bbbbbbbb", kind: "svg", code: "<svg/>", lead: "後付け予定" });
  store.events.add(chat.id, { type: "text", text: "サブ文", parent: "agent-1" });
  const afterMark = store.events.add(chat.id, { type: "tool_result", tool_use_id: "c1", content: "ok", is_error: false, parent: "agent-1" });
  const vLaterSub = store.events.add(chat.id, { type: "visual", action: "show", visual_id: "v-cccccccc", kind: "svg", code: "<svg/>", lead: "範囲外", parent: "agent-1" });

  store.events.setParent(chat.id, vSub.id, "visual", "agent-1");
  const rows = store.events.parentedVisualsInRange(chat.id, r0.id, afterMark.id);
  assert.deepEqual(rows.map((e) => e.id), [vSub.id]);
  assert.equal(rows[0].type === "visual" && rows[0].data.parent, "agent-1");
  assert.equal(vMain.id < vSub.id && vLaterSub.id > afterMark.id, true);
});
