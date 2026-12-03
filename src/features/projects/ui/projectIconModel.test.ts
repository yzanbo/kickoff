import assert from "node:assert/strict";
import { test } from "vitest";
import { iconFaceOf } from "./projectIconModel";

test("印の中身: 頭文字（既定）・自分で決めた文字・画像。画像が読めるまでは頭文字", () => {
  const base = { name: "kickoff", icon_kind: null, icon_text: "ko" } as const;
  assert.deepEqual(iconFaceOf(base, null), { kind: "letters", text: "K" });
  assert.deepEqual(iconFaceOf({ ...base, icon_kind: "text" }, null), { kind: "letters", text: "ko" });
  assert.deepEqual(iconFaceOf({ ...base, icon_kind: "image" }, "blob:x"), { kind: "image", url: "blob:x" });
  assert.deepEqual(iconFaceOf({ ...base, icon_kind: "image" }, null), { kind: "letters", text: "K" });
  // 文字のアイコンでも文字がなければ頭文字
  assert.deepEqual(iconFaceOf({ ...base, icon_kind: "text", icon_text: null }, null), { kind: "letters", text: "K" });
});
