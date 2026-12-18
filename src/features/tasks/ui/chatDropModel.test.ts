import assert from "node:assert/strict";
import { test } from "vitest";
import { relinkConfirm } from "./chatDropModel";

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
