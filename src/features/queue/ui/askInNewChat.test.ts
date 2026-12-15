import assert from "node:assert/strict";
import { test } from "vitest";
import type { Attachment } from "@shared/chat/types";
import { makeAttachment, makeQueuedMessage } from "@shared/chat/testing";
import { runAskInNewChat, seedOf } from "./askInNewChat";

const message = (id: string, text: string, attachments: Attachment[] = []) => makeQueuedMessage(id, { text, attachments });

test("送信待ちの指示から新しいチャットの初めの入力を作る: 列の順に、文は空行でつなぎ、添付は順に並べる", () => {
  const queue = [message("a", " 1 つ目 ", [makeAttachment("x")]), message("b", ""), message("c", "3 つ目", [makeAttachment("y"), makeAttachment("z")])];
  // 選んだ順ではなく列の順（空の文は飛ばす。添付だけの指示の添付は残す）
  const seed = seedOf(queue, ["c", "a", "b"]);
  assert.equal(seed.text, "1 つ目\n\n3 つ目");
  assert.deepEqual(
    seed.attachments.map((a) => a.id),
    ["x", "y", "z"],
  );
  assert.deepEqual(seedOf(queue, ["b"]), { text: "", attachments: [] });
});

test("runAskInNewChat: 開く処理がキャンセル（false / Promise<false>）されたときは送信待ちから削除しない", async () => {
  let removed = 0;
  const seed = { text: "送信待ちの文", attachments: [makeAttachment("a")] };
  assert.equal(
    await runAskInNewChat(() => Promise.resolve(false), seed, true, async () => {
      removed++;
    }),
    false,
  );
  assert.equal(
    await runAskInNewChat(() => false, seed, true, async () => {
      removed++;
    }),
    false,
  );
  assert.equal(removed, 0);
});

test("runAskInNewChat: 開けたときだけ remove: true で送信待ちから削除する（remove: false なら残す）", async () => {
  let removed = 0;
  const seed = { text: "送信待ちの文", attachments: [] };
  assert.equal(
    await runAskInNewChat(() => Promise.resolve(true), seed, false, async () => {
      removed++;
    }),
    true,
  );
  assert.equal(removed, 0);
  assert.equal(
    await runAskInNewChat(() => Promise.resolve(true), seed, true, async () => {
      removed++;
    }),
    true,
  );
  assert.equal(
    await runAskInNewChat(() => undefined, seed, true, async () => {
      removed++;
    }),
    true,
  );
  assert.equal(removed, 2);
});
