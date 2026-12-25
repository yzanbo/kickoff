import assert from "node:assert/strict";
import { test } from "vitest";
import { makeAttachment } from "@shared/chat/testing";
import { storage } from "@/features/queue/ui/storage";
import { NO_QUEUED_EDITS } from "./storedQueuedEdits";

const file = makeAttachment("a1", { name: "image.png" });

test("送信待ちの書き直しの保存: チャットごとで ID を含み、形の合わない項目・添付は捨て、空なら保存しない", () => {
  const setting = storage.settings.queuedEdits(1);
  assert.equal(setting.ids, true);
  assert.equal(setting.encode(NO_QUEUED_EDITS), null);
  assert.deepEqual(setting.decode(JSON.stringify({ q1: { text: "直した", attachments: [file, { id: 1 }], added: "x" }, q4: { text: "", opened: "1" }, q2: { attachments: [] }, q3: null })), {
    q1: { text: "直した", attachments: [file], added: [], opened: "" },
    q4: { text: "", attachments: [], added: [], opened: "1" },
  });
  assert.equal(setting.decode("[]"), undefined);
});
