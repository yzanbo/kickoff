import assert from "node:assert/strict";
import { test } from "vitest";
import { eventSequence } from "@shared/chat/testing";
import { inlineRowsOf } from "./inlineRows";

test("カードの中の会話の行: 発言・返答・ツールのまとまり（数と最後の 1 つ）・作業の終わり・お知らせだけを並べ、サブエージェントの中・結果・思考は出さない", () => {
  const ev = eventSequence();
  const rows = inlineRowsOf([
    ev("notice", { message: "親の会話を引き継いで始めました" }),
    ev("user", { text: "調べて" }),
    ev("thinking", { text: "考え" }),
    ev("tool_use", { id: "a", name: "Read", input: { file_path: "a.ts" } }),
    ev("tool_result", { tool_use_id: "a", content: "…" }),
    ev("tool_use", { id: "b", name: "Grep", input: { pattern: "x" } }),
    ev("text", { text: "中の文", parent: "b" }),
    ev("text", { text: "原因は A でした。" }),
    ev("error", { message: "通信が切れました" }),
    ev("result", { status: "failed" }),
  ]);
  assert.deepEqual(
    rows.map((r) => (r.kind === "tools" ? `tools:${r.count}:${r.last.name}` : r.kind === "end" ? `end:${r.status}` : `${r.kind}:${r.text}`)),
    ["note:親の会話を引き継いで始めました", "user:調べて", "tools:2:Grep", "reply:原因は A でした。", "note:通信が切れました", "end:failed"],
  );
});
