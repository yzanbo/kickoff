import assert from "node:assert/strict";
import { test } from "vitest";
import { settle } from "@shared/foundation/testing/async";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { runWithAlert } from "./useGroupActions";

test("runWithAlert: 失敗したら、渡した題のお知らせを出す", async () => {
  const asked = answerConfirm(null);
  runWithAlert(() => Promise.reject(new Error("消せない")), "チャットのグループを削除できませんでした");
  await settle();
  assert.deepEqual(
    asked.map((a) => a.title),
    ["チャットのグループを削除できませんでした"],
  );
});

test("runWithAlert: うまくいったら、何も出さない", async () => {
  const asked = answerConfirm(null);
  runWithAlert(() => Promise.resolve(), "チャットのグループを削除できませんでした");
  await settle();
  assert.deepEqual(asked, []);
});
