import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { makeTaskDetail } from "@shared/tasks/testing";
import { alreadyDone, relinkConfirm } from "./chatDropModel";

test("relinkConfirm: 全部がつなぎ替えなら「つなぎ替えますか」、混ざっていれば「つなぎますか」とそのうちの数", () => {
  const task = { number: 63, name: "タスク" };
  assert.deepEqual(relinkConfirm(3, 3, task), {
    title: "3 件を 0063 タスク につなぎ替えますか？",
    message: "どれもほかのタスクにつながっています。つなぎ替えると、元のタスクから外れます（どちらのタスクの記録にも残ります）。",
    confirmLabel: "つなぎ替える",
  });
  const mixed = relinkConfirm(3, 1, task);
  assert.equal(mixed.title, "3 件を 0063 タスク につなぎますか？");
  assert.match(mixed.message, /^うち 1 件はほかのタスクに/);
  assert.equal(mixed.confirmLabel, "つなぐ");
});

test("alreadyDone: 先につないだ親の応答にもう入っていればつながず、先に外した親の応答にもういなければ外さない", () => {
  const detail = makeTaskDetail(63, { chats: [makeChat(1), makeChat(2, { parent_chat_id: 1 })] });
  assert.equal(alreadyDone(undefined, 2, "link"), false);
  assert.equal(alreadyDone(detail, 2, "link"), true);
  assert.equal(alreadyDone(detail, 3, "link"), false);
  assert.equal(alreadyDone(undefined, 2, "unlink"), false);
  assert.equal(alreadyDone(detail, 2, "unlink"), false);
  assert.equal(alreadyDone(detail, 3, "unlink"), true);
});
