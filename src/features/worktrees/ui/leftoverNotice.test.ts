import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import type { WorktreeCleanupLeftover } from "@shared/worktrees/cleanup";
import { setAskHost, type AskRequest } from "@/foundation/ui/kit/ask";
import { noticeLeftovers } from "./leftoverNotice";

const leftover: WorktreeCleanupLeftover = { id: "c1", project_id: 1, path: "/r-worktrees/feat-x", branch: "feat-x", steps: ["pull"], created_at: "2026-12-01T00:00:00.000Z" };

test("前の終了の「できなかった」は、ダイアログの受け手が置かれるまで出さずに待ち、出して閉じてから一覧から外す", async () => {
  setAskHost(undefined);
  onTestFinished(() => setAskHost(undefined));
  const dismissed: string[] = [];
  const asked: AskRequest[] = [];
  const shown = noticeLeftovers({ list: async () => [leftover], dismiss: async (id) => void dismissed.push(id) });
  // 受け手がないうちは出さない・外さない
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(dismissed, []);
  setAskHost((req) => void asked.push(req));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(asked.length, 1);
  assert.ok(asked[0].kind === "confirm" && asked[0].title === "前回の終了で、ワークツリーの後片付けが終わりませんでした");
  // 閉じるまでは外さない（閉じる前に終了したら次の起動でまた出す）
  assert.deepEqual(dismissed, []);
  if (asked[0].kind === "confirm") asked[0].resolve(true, [], "");
  await shown;
  assert.deepEqual(dismissed, ["c1"]);
});

test("できなかったものがなければ、受け手を待たずに終わる", async () => {
  setAskHost(undefined);
  await noticeLeftovers({ list: async () => [], dismiss: async () => assert.fail("外すものはない") });
  await noticeLeftovers({ list: () => Promise.reject(new Error("つながらない")), dismiss: async () => assert.fail("外すものはない") });
});
