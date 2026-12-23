import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { settle } from "@shared/foundation/testing/async";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { createGroup, runWithAlert } from "./groupDialogs";

test("createGroup: 作れなかったら、お知らせを出す（投げない）", async () => {
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ error: "作れない" }, { status: 500 })));
  const asked = answerConfirm(null);
  await createGroup(1, "名前");
  assert.deepEqual(
    asked.map((a) => a.title),
    ["チャットのグループを作成できませんでした"],
  );
});

test("createGroup: 作れたら、何も出さない", async () => {
  const sent: { url: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return Promise.resolve(Response.json({}));
  });
  const asked = answerConfirm(null);
  await createGroup(1, "名前");
  assert.deepEqual(sent, [{ url: "/api/projects/1/groups", body: { name: "名前" } }]);
  assert.deepEqual(asked, []);
});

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
