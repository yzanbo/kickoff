import assert from "node:assert/strict";
import { test } from "vitest";
import { nextSeenDraft } from "./useReturnedDraft";

test("戻した内容の key: 閉じている間に届いた・消えたら作り直す。開いている間は、届いた内容は閉じるまで待ち、消えても作り直さない", () => {
  const none = { text: null, key: 0 };
  const seen = nextSeenDraft(none, "A", false);
  assert.deepEqual(seen, { text: "A", key: 1 });
  assert.equal(nextSeenDraft(seen, "A", false), seen);
  // ほかのウィンドウで既定に戻した
  assert.deepEqual(nextSeenDraft(seen, null, false), { text: null, key: 2 });
  // このポップオーバーで既定に戻した・始めた: 閉じたあとも作り直さない
  const cleared = nextSeenDraft(seen, null, true);
  assert.deepEqual(cleared, { text: null, key: 1 });
  assert.equal(nextSeenDraft(cleared, null, false), cleared);
  // 書いている途中に新しい内容が届いた
  assert.equal(nextSeenDraft(seen, "B", true), seen);
  assert.deepEqual(nextSeenDraft(seen, "B", false), { text: "B", key: 2 });
});
