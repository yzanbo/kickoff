import assert from "node:assert/strict";
import { test } from "vitest";
import { TODO_CONTENT_MAX } from "@shared/ai/todoStatus";
import { nextTodoSnapshot, type StoredTodoSnapshot } from "./todoSnapshot";

test("nextTodoSnapshot: 初回の空一覧と直前と同じ一覧は書かず、正規化した写しだけを返す", () => {
  assert.equal(nextTodoSnapshot(undefined, { session_id: "s1", items: [] }), null);

  const first = nextTodoSnapshot(undefined, {
    session_id: "s1",
    items: [
      { id: "", content: "調べる", status: "done" as never, description: "  詳細  " },
      { id: "2", content: "直す", status: "blocked" as never, description: "   " },
    ],
    explanation: "  最初の方針  ",
  });
  assert.deepEqual(first, {
    items: [
      { id: null, content: "調べる", status: "completed", description: "詳細" },
      { id: "2", content: "直す", status: "failed" },
    ],
    explanation: "最初の方針",
  });

  // 同じ中身（表記違いの別名を含む）は記録を増やさない
  assert.equal(
    nextTodoSnapshot(first!, {
      session_id: "s1",
      items: [
        { id: null, content: "調べる", status: "completed", description: "詳細" },
        { id: "2", content: "直す", status: "failed" },
      ],
      explanation: "最初の方針",
    }),
    null,
  );
});

test("nextTodoSnapshot: merge が真なら前の写しへ id・文で重ね、偽で空になれば空一覧を返す", () => {
  const prev: StoredTodoSnapshot = {
    items: [
      { id: "a", content: "読む", status: "in_progress", description: "先頭から" },
      { id: null, content: "書く", status: "pending" },
    ],
    explanation: "作業中",
  };
  const merged = nextTodoSnapshot(prev, {
    session_id: "s1",
    merge: true,
    items: [
      { id: "a", content: "", status: "completed" },
      { id: "b", content: "確かめる", status: "inProgress" as never },
      { id: null, content: "書く", status: "skipped" as never },
    ],
  });
  assert.deepEqual(merged, {
    items: [
      { id: "a", content: "読む", status: "completed", description: "先頭から" },
      { id: null, content: "書く", status: "cancelled" },
      { id: "b", content: "確かめる", status: "in_progress" },
    ],
    explanation: "作業中",
  });

  // merge で何も変わらなければ null
  assert.equal(
    nextTodoSnapshot(merged!, { session_id: "s1", merge: true, items: [{ id: "a", content: "読む", status: "completed" }] }),
    null,
  );

  // すでに写しがある状態から丸ごと空になったら空一覧を残す
  assert.deepEqual(nextTodoSnapshot(merged!, { session_id: "s1", items: [] }), { items: [] });
});

test("nextTodoSnapshot: 空・空白の content は merge 後も除外し、上限超の文は TODO_CONTENT_MAX に丸める", () => {
  // 初回に空・空白だけの failed が来ても記録しない
  assert.equal(nextTodoSnapshot(undefined, { session_id: "s1", items: [{ id: "1", content: "   ", status: "failed" }] }), null);

  const longText = `  ${"あ".repeat(TODO_CONTENT_MAX + 50)}  `;
  const clipped = "あ".repeat(TODO_CONTENT_MAX);
  const first = nextTodoSnapshot(undefined, {
    session_id: "s1",
    items: [
      { id: "empty", content: "", status: "failed" },
      { id: "long", content: longText, status: "failed" },
    ],
  });
  assert.deepEqual(first, { items: [{ id: "long", content: clipped, status: "failed" }] });

  // merge: true でも新規の空項目は除き、既存項目への空 content は元の文を残す
  const merged = nextTodoSnapshot(first!, {
    session_id: "s1",
    merge: true,
    items: [
      { id: "long", content: "", status: "completed" },
      { id: "new-empty", content: " \n ", status: "failed" },
    ],
  });
  assert.deepEqual(merged, { items: [{ id: "long", content: clipped, status: "completed" }] });

  // merge: true で status を省略した既存項目は元の状態を保ち、新規項目で省略されたときは pending にする
  const keepStatus = nextTodoSnapshot(merged!, {
    session_id: "s1",
    merge: true,
    items: [
      { id: "long", content: "更新後の文" },
      { id: "new-item", content: "追加項目" },
    ],
  });
  assert.deepEqual(keepStatus, {
    items: [
      { id: "long", content: "更新後の文", status: "completed" },
      { id: "new-item", content: "追加項目", status: "pending" },
    ],
  });

  // allowDuplicate: true なら非空の同一一覧も 1 回分の写しとして返し、空一覧同士は書かない
  assert.deepEqual(nextTodoSnapshot(keepStatus!, { session_id: "s1", items: keepStatus!.items }, { allowDuplicate: true }), keepStatus);
  assert.equal(nextTodoSnapshot({ items: [] }, { session_id: "s1", items: [] }, { allowDuplicate: true }), null);
});
