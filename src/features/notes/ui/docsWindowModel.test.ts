import assert from "node:assert/strict";
import { test } from "vitest";
import { createDocsReceiver, createDocsRequests, docsWindowTitle, emptiedOut, type DocsOpen } from "./docsWindowModel";

const doc = (id: string, projectId = 1, path = "タスク/0001_a/a.md"): DocsOpen => ({ id, projectId, area: "notes", path });

test("頼みは受け取ったと返るまで持ち、そのプロジェクトのウィンドウが受け取れるようになったら頼んだ順に送り直す", () => {
  const requests = createDocsRequests();
  requests.add(doc("a"));
  requests.add(doc("b", 2));
  requests.add(doc("c"));
  assert.deepEqual(requests.resendFor(1).map((r) => r.id), ["a", "c"]);
  assert.deepEqual(requests.resendFor(3), []);
  requests.settle("a");
  assert.deepEqual(requests.resendFor(1).map((r) => r.id), ["c"]);
  // 知らない印を外しても何も起きない
  requests.settle("x");
  assert.deepEqual(requests.resendFor(2).map((r) => r.id), ["b"]);
});

test("資料のウィンドウは自分のプロジェクトの頼みだけを 1 回開き、送り直しには返すだけ", () => {
  const receive = createDocsReceiver(1);
  assert.equal(receive(doc("a")), "open");
  assert.equal(receive(doc("a")), "ack");
  assert.equal(receive(doc("b", 2)), "skip");
  assert.equal(receive(doc("c")), "open");
});

test("タブがあった欄が空になったときだけ閉じる（タブが届く前は閉じない）", () => {
  assert.equal(emptiedOut(0, 0), false);
  assert.equal(emptiedOut(0, 1), false);
  assert.equal(emptiedOut(2, 1), false);
  assert.equal(emptiedOut(1, 0), true);
});

test("ウィンドウの名前はプロジェクトの名前を添える（分からなければ「資料」）", () => {
  assert.equal(docsWindowTitle("kickoff"), "資料 — kickoff");
  assert.equal(docsWindowTitle(undefined), "資料");
  assert.equal(docsWindowTitle(""), "資料");
});
