import assert from "node:assert/strict";
import { test } from "vitest";
import { AI_SHOW_VISUAL_TOOL, AI_UPDATE_VISUAL_TOOL } from "@shared/chat/indexedTools";
import { visualIdLine } from "@shared/chat/visualEvent";
import { eventSequence } from "@shared/chat/testing";
import { chatVisualsOf } from "./visualsContext";

test("chatVisualsOf: 新旧の図・描き直し・shownEvent・サブエージェントの shownParent を正しくまとめる", () => {
  const ev = eventSequence();
  const events = [
    // 1. 過去チャット互換（tool_use / tool_result）のメイン図とサブ図
    ev("tool_use", { id: "old-main", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", code: "<svg>1</svg>", lead: "旧メイン", title: "旧題" } }),
    ev("tool_result", { tool_use_id: "old-main", content: visualIdLine("v-11111111"), is_error: false }),
    ev("tool_use", { id: "old-sub", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", code: "<svg>s1</svg>", lead: "旧サブ", title: "旧サブ題" }, parent: "agent-1" }),
    ev("tool_result", { tool_use_id: "old-sub", content: visualIdLine("v-22222222"), is_error: false, parent: "agent-1" }),
    ev("result", { status: "completed" }),
    // 2. 新記録（メイン図の show + 改題 update、サブエージェント図の show + update）
    ev("tool_use", { id: "wrap-1", name: "call_mcp_tool", input: {} }),
    ev("visual", { action: "show", visual_id: "v-33333333", kind: "mermaid", code: "flowchart LR\nA-->B", lead: "新図前", title: "仮題" }),
    ev("tool_result", { tool_use_id: "wrap-1", content: visualIdLine("v-33333333"), is_error: false }),
    ev("tool_use", { id: "upd-call", name: AI_UPDATE_VISUAL_TOOL, input: {} }),
    ev("visual", { action: "update", visual_id: "v-33333333", code: "flowchart LR\nA-->C", title: "確定題", title_changed: true }),
    ev("tool_result", { tool_use_id: "upd-call", content: visualIdLine("v-33333333"), is_error: false }),
    ev("visual", { action: "show", visual_id: "v-44444444", kind: "html", code: "<p>s</p>", lead: "新サブ", parent: "agent-2" }),
    ev("visual", { action: "update", visual_id: "v-44444444", code: "<p>s2</p>", title: "サブ改題", parent: "agent-2" }),
    ev("result", { status: "completed" }),
  ];

  const visuals = chatVisualsOf(events);
  // 最新の題名とコード
  assert.equal(visuals.byId.get("v-11111111")?.title, "旧題");
  assert.equal(visuals.byId.get("v-33333333")?.title, "確定題");
  assert.equal(visuals.byId.get("v-44444444")?.title, "サブ改題");

  // byCall（新記録は visual:<id>、旧記録は tool_use.id）
  assert.equal(visuals.byCall.get("old-main"), "v-11111111");
  assert.equal(visuals.byCall.get(`visual:${events[6].id}`), "v-33333333");
  assert.equal(visuals.byCall.get(`visual:${events[9].id}`), "v-33333333");

  // shownEvent（jumpTo 先の元図イベント ID）
  assert.equal(visuals.shownEvent.get("v-11111111"), events[0].id);
  assert.equal(visuals.shownEvent.get("v-22222222"), events[2].id);
  assert.equal(visuals.shownEvent.get("v-33333333"), events[6].id);
  assert.equal(visuals.shownEvent.get("v-44444444"), events[11].id);

  // shownParent（メイン図は登録されず、サブエージェント図だけ parent を保持）
  assert.equal(visuals.shownParent.has("v-11111111"), false);
  assert.equal(visuals.shownParent.has("v-33333333"), false);
  assert.equal(visuals.shownParent.get("v-22222222"), "agent-1");
  assert.equal(visuals.shownParent.get("v-44444444"), "agent-2");
});
