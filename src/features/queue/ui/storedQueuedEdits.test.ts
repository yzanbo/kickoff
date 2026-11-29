import assert from "node:assert/strict";
import { test } from "vitest";
import { makeAttachment } from "@shared/chat/testing";
import { storage } from "@/features/queue/ui/storage";
import { NO_QUEUED_EDITS, parseQueuedEdits, pruneQueuedEdits } from "./storedQueuedEdits";

const file = makeAttachment("a1", { name: "image.png" });

test("送信待ちの書き直しの保存: チャットごとで ID を含み、形の合わない項目・添付は捨て、空なら保存しない", () => {
  const setting = storage.settings.queuedEdits(1);
  assert.equal(setting.ids, true);
  assert.equal(setting.encode(NO_QUEUED_EDITS), null);
  assert.deepEqual(parseQueuedEdits({ q1: { text: "直した", attachments: [file, { id: 1 }], added: "x" }, q2: { attachments: [] }, q3: null }), {
    q1: { text: "直した", attachments: [file], added: [] },
  });
  assert.equal(parseQueuedEdits([]), undefined);
});

test("pruneQueuedEdits: 送信待ちにない指示の書き直しを消し、全部あれば同じ表", () => {
  const edits = { q1: { text: "a", attachments: [], added: [] }, q2: { text: "b", attachments: [], added: [file] } };
  assert.equal(pruneQueuedEdits(edits, new Set(["q1", "q2", "q3"])), edits);
  assert.deepEqual(pruneQueuedEdits(edits, new Set(["q2"])), { q2: edits.q2 });
  assert.deepEqual(pruneQueuedEdits(edits, new Set()), {});
});
