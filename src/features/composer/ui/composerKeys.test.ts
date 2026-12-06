import assert from "node:assert/strict";
import { test } from "vitest";
import { sendModeOf } from "./composerKeys";

test("sendModeOf: 「いま」のキー = now・「あとで」のキー = later・送るキーと送信ボタンは切り替えのとおり（undefined）", () => {
  assert.equal(sendModeOf("now"), "now");
  assert.equal(sendModeOf("later"), "later");
  assert.equal(sendModeOf("plain"), undefined);
});
