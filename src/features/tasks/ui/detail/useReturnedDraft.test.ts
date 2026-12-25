import assert from "node:assert/strict";
import { test } from "vitest";
import { nextSeenDraft } from "./useReturnedDraft";

test("戻した内容の key: 閉じている間に届いた・消えたら作り直す。開いている間は、閉じるまで待つ。このポップオーバーで既定に戻したときは、閉じても作り直さない", () => {
  const none = { text: null, key: 0, discarding: false };
  const seen = nextSeenDraft(none, "A", false);
  assert.deepEqual(seen, { text: "A", key: 1, discarding: false });
  assert.equal(nextSeenDraft(seen, "A", false), seen);
  // ほかのウィンドウで既定に戻した・始めた
  assert.deepEqual(nextSeenDraft(seen, null, false), { text: null, key: 2, discarding: false });
  // 開いている間に、ほかのウィンドウで消えた: 閉じてから作り直す（消えた内容を欄に残さない）
  assert.equal(nextSeenDraft(seen, null, true), seen);
  // このポップオーバーで既定に戻した
  const cleared = nextSeenDraft({ ...seen, discarding: true }, null, true);
  assert.deepEqual(cleared, { text: null, key: 1, discarding: false });
  assert.equal(nextSeenDraft(cleared, null, false), cleared);
  // 書いている途中に新しい内容が届いた
  assert.equal(nextSeenDraft(seen, "B", true), seen);
  assert.deepEqual(nextSeenDraft(seen, "B", false), { text: "B", key: 2, discarding: false });
});
