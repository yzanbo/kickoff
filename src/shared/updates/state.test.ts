import assert from "node:assert/strict";
import { test } from "vitest";
import type { UpdateState } from "./types";
import { blocksCheck, checkDisabled, noticeVersionOf, updateVersionOf } from "./state";

const all: UpdateState[] = [
  { kind: "idle" },
  { kind: "checking", previous: { kind: "idle" } },
  { kind: "latest" },
  { kind: "unreachable" },
  { kind: "downloading", version: "1.0.1", percent: 0 },
  { kind: "ready", version: "1.0.1" },
  { kind: "waiting", version: "1.0.1", running: 1, recording: false },
  { kind: "confirming", version: "1.0.1", quiet: false },
  { kind: "held", version: "1.0.1" },
  { kind: "installing", version: "1.0.1" },
  { kind: "failed", version: "1.0.1" },
];
const kinds = (pick: (s: UpdateState) => boolean) => all.filter(pick).map((s) => s.kind);

test("blocksCheck・checkDisabled: ダウンロード中・待っている・入れている間は確かめず、確かめている間はボタンも押せない", () => {
  assert.deepEqual(kinds(blocksCheck), ["downloading", "waiting", "confirming", "held", "installing"]);
  assert.deepEqual(kinds(checkDisabled), ["checking", "downloading", "waiting", "confirming", "held", "installing"]);
});

test("updateVersionOf: 新しい版を持つ様子だけが版を返す", () => {
  assert.deepEqual(all.map(updateVersionOf), [null, null, null, null, "1.0.1", "1.0.1", "1.0.1", "1.0.1", "1.0.1", "1.0.1", "1.0.1"]);
});

test("noticeVersionOf: 入れるか飛ばすまで知らせ、ダウンロード中・確かめた結果だけのときは知らせない", () => {
  assert.deepEqual(all.map(noticeVersionOf), [null, null, null, null, null, "1.0.1", "1.0.1", "1.0.1", "1.0.1", "1.0.1", "1.0.1"]);
});
