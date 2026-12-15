import assert from "node:assert/strict";
import { test } from "vitest";
import type { TodoItem, TodoList } from "@shared/chat/todoList";
import { askToFixPrompt, resolutionTarget, todoChipSummary } from "./todoChipModel";

const item = (patch: Partial<TodoItem> & { key: string; content: string }): TodoItem => ({
  sessionId: "ag-1",
  itemId: null,
  status: "pending",
  promptId: 1,
  touchedAt: 2,
  ...patch,
});

test("todoChipSummary: 取りやめを除いて数え、作業中と ⚠ の文言・隠す対象を組み立てる", () => {
  const list: TodoList = {
    items: [
      item({ key: "1", content: "読む", status: "completed" }),
      item({ key: "2", content: "直す", status: "in_progress", activeForm: "直しています" }),
      item({ key: "3", content: "やめる", status: "cancelled" }),
      item({ key: "4", content: "テスト", status: "failed" }),
    ],
    carriedFailed: [item({ key: "0", content: "ビルド", status: "failed", sessionId: "cp-1", itemId: "t0" })],
    stale: [],
    history: [],
  };
  const s = todoChipSummary(list, "full");
  assert.equal(s.done, 1);
  assert.equal(s.total, 3);
  assert.equal(s.hasWarning, true);
  assert.equal(s.warnText, "1 件できなかった・前の作業 1 件");
  assert.equal(s.current?.activeForm, "直しています");
  assert.deepEqual(s.warningItems.map((t) => t.content), ["テスト", "ビルド"]);
  // 隠すときの印は failed を除いた残りの一覧で作る（取りやめだけは空文字）
  assert.ok(s.remainingSignatureAfterHide.includes("直す"));
  assert.ok(!s.remainingSignatureAfterHide.includes("テスト"));
});

test("todoChipSummary: いまの一覧のできなかっただけ・持ち越しだけの表示と残り印の境界", () => {
  const onlyFailedInItems: TodoList = {
    items: [item({ key: "1", content: "テスト", status: "failed" }), item({ key: "2", content: "省く", status: "cancelled" })],
    carriedFailed: [],
    stale: [],
    history: [],
  };
  const s1 = todoChipSummary(onlyFailedInItems, "full");
  assert.equal(s1.warnText, "1 件できなかった");
  assert.equal(s1.remainingSignatureAfterHide, "");

  const carriedOnly: TodoList = {
    items: [item({ key: "1", content: "別の作業", status: "in_progress" })],
    carriedFailed: [item({ key: "0", content: "古い失敗", status: "failed" })],
    stale: [],
    history: [],
  };
  const s2 = todoChipSummary(carriedOnly, "carried");
  assert.equal(s2.warnText, "前の作業で 1 件");
  assert.equal(s2.current, undefined);
  assert.deepEqual(s2.warningItems.map((t) => t.content), ["古い失敗"]);

  const carriedWithLive: TodoList = { ...carriedOnly };
  assert.equal(todoChipSummary(carriedWithLive, "full").warnText, "前の作業で 1 件");
});

test("askToFixPrompt と resolutionTarget: 依頼文と API 入力の形を組み立てる", () => {
  assert.equal(askToFixPrompt("テストを通す"), "「テストを通す」ができていません。原因を調べて、できるようにしてください。");
  const target = item({ key: "1", sessionId: "s1", itemId: "id-9", content: "調べる", status: "failed" });
  assert.deepEqual(resolutionTarget(target, "done"), { session_id: "s1", item_id: "id-9", content: "調べる", resolution: "done" });
  assert.deepEqual(resolutionTarget(item({ key: "2", sessionId: null, itemId: null, content: "直す", status: "failed" }), "hidden"), {
    session_id: null,
    item_id: null,
    content: "直す",
    resolution: "hidden",
  });
});
