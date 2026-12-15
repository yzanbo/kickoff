import assert from "node:assert/strict";
import { test } from "vitest";
import type { ChatEvent } from "@shared/chat/chatEvent";
import { AI_SHOW_VISUAL_TOOL, AI_UPDATE_VISUAL_TOOL } from "@shared/chat/indexedTools";
import { SHOW_VISUAL_RESULT_MARK, UPDATE_VISUAL_RESULT_MARK, visualIdLine } from "@shared/chat/visualEvent";
import { eventSequence } from "@shared/chat/testing";
import { mainVisualReplies, visualCallIdsIn } from "./visualReplies";

test("visualCallIdsIn: 既知・1 対 1 照合済みラッパーだけを含め、他ツールの誤爆文や error の ID 混在に反応しない", () => {
  const ev = eventSequence();
  const events: ChatEvent[] = [
    ev("user", { text: "描いて" }),
    // 正規の未知ラッパー show
    ev("tool_use", { id: "wrap-show", name: "call_mcp_tool", input: { name: "show_visual" } }),
    ev("visual", { action: "show", visual_id: "v-11111111", kind: "svg", code: "<svg/>", title: "図A", lead: "説明A" }),
    ev("tool_result", { tool_use_id: "wrap-show", content: `「図A」${SHOW_VISUAL_RESULT_MARK}${visualIdLine("v-11111111")}`, is_error: false }),
    // 同じターン内の error イベントが持つ visual_id を含む別ツール結果（他 MCP ツール）
    ev("visual", { action: "error", tool: "update", error: "見つかりません", visual_id: "v-99999999" }),
    ev("tool_use", { id: "other-mcp-1", name: "mcp__github__get_issue", input: {} }),
    ev("tool_result", { tool_use_id: "other-mcp-1", content: `ログ参照: ${visualIdLine("v-99999999")} ${UPDATE_VISUAL_RESULT_MARK}`, is_error: false }),
    // すでに 1 対 1 で消費済みの図 ID を後から返す別ツール
    ev("tool_use", { id: "other-mcp-2", name: "mcp__custom__read_log", input: {} }),
    ev("tool_result", { tool_use_id: "other-mcp-2", content: visualIdLine("v-11111111"), is_error: false }),
    // 既知ツール呼び出し（視覚的に失敗しても図呼び出し集合には含める）
    ev("tool_use", { id: "known-upd", name: AI_UPDATE_VISUAL_TOOL, input: { visual_id: "v-11111111" } }),
    ev("tool_result", { tool_use_id: "known-upd", content: "denied", is_error: true }),
    // サブエージェント側の未知ラッパー呼び出し（メインの visual と誤結合させない）
    ev("tool_use", { id: "sub-other", name: "mcp__custom__tool", input: {}, parent: "agent-1" }),
    ev("tool_result", { tool_use_id: "sub-other", content: SHOW_VISUAL_RESULT_MARK, is_error: false, parent: "agent-1" }),
    ev("result", { status: "completed" }),
  ];

  const ids = visualCallIdsIn(events);
  assert.deepEqual([...ids].sort(), ["known-upd", "wrap-show"]);
});

test("mainVisualReplies: メイン成功図の前文・最新改題だけを返し、サブエージェントと失敗図を除外する", () => {
  const ev = eventSequence();
  const events: ChatEvent[] = [
    ev("user", { text: "作成" }),
    ev("tool_use", { id: "s1", name: AI_SHOW_VISUAL_TOOL, input: {} }),
    ev("visual", { action: "show", visual_id: "v-11111111", kind: "svg", code: "<svg/>", title: "初版", lead: "説明" }),
    ev("tool_result", { tool_use_id: "s1", content: visualIdLine("v-11111111"), is_error: false }),
    ev("visual", { action: "show", visual_id: "v-22222222", kind: "svg", code: "<svg/>", title: "サブ", lead: "サブ説明", parent: "agent-1" }),
    ev("visual", { action: "error", tool: "show", error: "失敗", title: "失敗" }),
    ev("result", { status: "completed" }),
    ev("user", { text: "改題" }),
    ev("visual", { action: "update", visual_id: "v-11111111", code: "<svg>2</svg>", title: "確定題", title_changed: true }),
    ev("result", { status: "completed" }),
  ];

  const replies = mainVisualReplies(events);
  assert.equal(replies.size, 1);
  assert.equal(replies.get(events[2].id), "説明\n\n（図: 確定題）");
});
