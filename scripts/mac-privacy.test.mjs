import assert from "node:assert/strict";
import { test } from "vitest";
import { DEVELOPMENT_BUNDLE_ID, parseCdhash, PRODUCTION_BUNDLE_ID, resetResultOf } from "./mac-privacy.mjs";

test("codesign -dvvv の出力から cdhash を取り出す", () => {
  const output = [
    "Executable=/tmp/Example.app/Contents/MacOS/Example",
    "Identifier=app.nexy.Kickoff",
    "CandidateCDHash sha256=a101f8244f0ba6c27cdc0f164db6e35328c63dd4",
    "CDHash=a101f8244f0ba6c27cdc0f164db6e35328c63dd4",
    "Signature=adhoc",
  ].join("\n");
  assert.equal(parseCdhash(output), "a101f8244f0ba6c27cdc0f164db6e35328c63dd4");
});

test("署名がないときは null", () => {
  assert.equal(parseCdhash("/tmp/x.app: code object is not signed at all\n"), null);
  assert.equal(parseCdhash(""), null);
});

test("tccutil の結果: 記録のない ID（64）・砂場などで断られた（77）・一部だけ失敗した（70）を分ける", () => {
  const partly = "Successfully reset Accessibility approval status for app.nexy.Kickoff.dev\n";
  assert.equal(resetResultOf({ status: 0, stdout: partly }), "cleared");
  assert.equal(resetResultOf({ status: 70, stdout: partly }), "cleared");
  assert.equal(resetResultOf({ status: 70, stdout: "" }), "denied");
  assert.equal(resetResultOf({ status: 64, stdout: "" }), "nothing");
  assert.equal(resetResultOf({ status: 77, stdout: "" }), "denied");
  assert.equal(resetResultOf({ status: null, stdout: null }), "denied");
});

test("開発版の ID は製品版と別で、製品版の ID から作る", () => {
  assert.notEqual(DEVELOPMENT_BUNDLE_ID, PRODUCTION_BUNDLE_ID);
  assert.ok(DEVELOPMENT_BUNDLE_ID.startsWith(`${PRODUCTION_BUNDLE_ID}.`));
});
