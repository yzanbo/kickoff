import assert from "node:assert/strict";
import { test } from "vitest";
import { eventSequence } from "@shared/chat/testing";
import { todoHandoffContext } from "./todoHandoff";

test("todoHandoffContext: 未着手・作業中・できなかった・持ち越しだけを添え、完了・取りやめ・stale・手で片付けたものは除く", () => {
  const e = eventSequence();
  // ToDo がない場合は null（通常の切り替えの引き継ぎ文を変えない）
  assert.equal(todoHandoffContext([e("user", { text: "こんにちは", message_uuid: "u0" })], "claude"), null);

  const events = [
    e("user", { text: "1", message_uuid: "u1" }),
    e("init", { session_id: "s1" }),
    e("todo_snapshot", {
      session_id: "s1",
      items: [
        { id: null, content: "古い未完了", status: "pending" },
        { id: null, content: "古い失敗", status: "failed" },
        { id: null, content: "隠される失敗", status: "failed" },
      ],
    }),
    e("result", { status: "completed" }),
    e("todo_resolution", { session_id: "s1", item_id: null, content: "隠される失敗", resolution: "hidden" }),
    // 2 回目で古い未完了は触れられず、さらに別の失敗が増えた後、次の回で新しい一覧に切り替え
    e("user", { text: "2", message_uuid: "u2" }),
    e("result", { status: "completed" }),
    e("user", { text: "3", message_uuid: "u3" }),
    e("init", { session_id: "s1" }),
    e("todo_snapshot", {
      session_id: "s1",
      items: [
        { id: null, content: "済んだ", status: "completed" },
        { id: null, content: "やめた", status: "cancelled" },
        { id: null, content: "調査", status: "in_progress" },
        { id: null, content: "実装", status: "pending" },
        { id: null, content: "検証", status: "failed", description: "原因不明" },
        { id: null, content: "手で済ませた", status: "failed" },
      ],
    }),
    e("result", { status: "completed" }),
    e("todo_resolution", { session_id: "s1", item_id: null, content: "手で済ませた", resolution: "done" }),
  ];

  const text = todoHandoffContext(events, "gemini");
  assert.ok(text);
  assert.match(text, /前の AI（Gemini（Antigravity））の未完了の ToDo:/);
  assert.match(text, /- \[作業中\] 調査/);
  assert.match(text, /- \[未着手\] 実装/);
  assert.match(text, /- \[できなかった\] 検証（原因不明）/);
  assert.match(text, /前の作業でできなかった ToDo:\n- \[できなかった\] 古い失敗/);
  assert.doesNotMatch(text, /済んだ|やめた|手で済ませた|隠される失敗|古い未完了/);

  // 全部完了・取りやめ・手で完了だけなら null
  const allFinished = [
    e("user", { text: "x", message_uuid: "ux" }),
    e("init", { session_id: "s2" }),
    e("todo_snapshot", { session_id: "s2", items: [{ id: null, content: "A", status: "completed" }, { id: null, content: "B", status: "cancelled" }] }),
  ];
  assert.equal(todoHandoffContext(allFinished, "codex"), null);
});
