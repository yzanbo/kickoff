import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import type { LeaveReply, LeaveRequest, LeaveResult } from "@shared/foundation/ipc";
import { stampOf } from "@shared/foundation/leave";
import { deferred } from "@shared/foundation/testing/async";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { setAskHost, type AskRequest } from "@/foundation/ui/kit/ask";
import { openDirtyDocument } from "@/foundation/ui/testing/openUnsaved";
import { createLeaveReceiver } from "./leaveRequests";

/** 受け手と、返した返事・止めた入力の文。asked は出た確かめのダイアログ */
function setup() {
  const clock = createFakeScheduler();
  const replies: LeaveReply[] = [];
  const holds: (string | null)[] = [];
  const asked: AskRequest[] = [];
  const user = { asking: false };
  setAskHost((req) => void asked.push(req));
  onTestFinished(() => setAskHost(undefined));
  const receive = createLeaveReceiver({
    reply: (_id, r) => void replies.push(r),
    hold: (text) => void holds.push(text),
    watchDialogs: () => () => user.asking,
    timer: clock.timer,
  });
  let nextId = 1;
  const request = async (r: LeaveRequest): Promise<LeaveResult | null> => {
    await receive(7, nextId++, r);
    const last = replies.at(-1);
    return last?.state === "done" ? last.result : null;
  };
  return { clock, replies, holds, asked, user, receive, request };
}
const at = (key: string, text: string) => ({ key, step: "body" as const, stamp: stampOf(text) });

test("list: このウィンドウの番号を付けて並べ、under なら見分けの頭で絞る", async () => {
  const t = setup();
  openDirtyDocument({ key: "1:a" });
  openDirtyDocument({ key: "2:a" });
  const all = await t.request({ kind: "list", under: null });
  const some = await t.request({ kind: "list", under: ["2:"] });
  assert.ok(all?.kind === "items" && some?.kind === "items");
  assert.deepEqual(
    all.items.map((i) => [i.window, i.key]),
    [
      [7, "1:a"],
      [7, "2:a"],
    ],
  );
  assert.deepEqual(
    some.items.map((i) => i.key),
    ["2:a"],
  );
});

test("同じ番号の頼みは、送り直しなので 1 回だけ行う", async () => {
  const t = setup();
  const doc = openDirtyDocument({ key: "a" });
  const save: LeaveRequest = { kind: "save", at: at("a", "書きかけ") };
  await Promise.all([t.receive(7, 1, save), t.receive(7, 1, save)]);
  assert.equal(doc.saves, 1);
  assert.deepEqual(
    t.replies.map((r) => r.state),
    ["working", "done"],
  );
});

test("save: 保存できても同じ文が書きかけのままなら、進めないと返す", async () => {
  const t = setup();
  openDirtyDocument({ key: "a", save: async () => ({ ok: true, hash: null }) });
  assert.deepEqual(await t.request({ kind: "save", at: at("a", "書きかけ") }), { kind: "saved", ok: false, hash: null });
});

test("save: 保存の途中の確かめが出ている間は waiting、閉じたら working と知らせる", async () => {
  const t = setup();
  const saved = deferred<void>();
  openDirtyDocument({ key: "a", save: () => saved.promise.then(() => ({ ok: false })) });
  const done = t.request({ kind: "save", at: at("a", "書きかけ") });
  t.user.asking = true;
  t.clock.advance(500);
  t.user.asking = false;
  t.clock.advance(500);
  saved.resolve();
  await done;
  assert.deepEqual(
    t.replies.map((r) => r.state),
    ["working", "waiting", "working", "done"],
  );
  assert.equal(t.clock.pending.timers, 0);
});

test("release: 聞いている途中なら閉じ、入力を戻す", async () => {
  const t = setup();
  openDirtyDocument({ key: "a" });
  const list = await t.request({ kind: "list", under: null });
  assert.ok(list?.kind === "items");
  const { items } = list;
  await t.request({ kind: "hold", text: "確かめています…" });
  void t.receive(7, 99, { kind: "ask", question: { key: "a", title: "a", items, variants: items }, action: "" });
  const [dialog] = t.asked;
  assert.ok(dialog.kind === "choice");
  assert.equal(dialog.signal?.aborted, false);
  await t.request({ kind: "release" });
  assert.equal(dialog.signal?.aborted, true);
  assert.deepEqual(t.holds, ["確かめています…", null]);
});

test("settle は保存済みにそろえ、discard は捨てる（書き足されていれば触らない）。flush は控えに残す", async () => {
  const t = setup();
  let flushed = 0;
  const settled = openDirtyDocument({ key: "a", flush: () => void flushed++ });
  const dropped = openDirtyDocument({ key: "b" });
  const added = openDirtyDocument({ key: "c" });
  await t.request({ kind: "settle", at: at("a", "書きかけ"), hash: "h" });
  added.text = "書きかけの続き";
  await t.request({ kind: "discard", items: [at("b", "書きかけ"), at("c", "書きかけ")] });
  assert.deepEqual([settled.saved, dropped.discarded, added.discarded], ["書きかけ", true, false]);
  assert.deepEqual(await t.request({ kind: "flush" }), { kind: "ok" });
  assert.equal(flushed, 1);
});

test("dirtyFile: 作業場所の、渡したファイル・フォルダの中の書きかけのあるファイルを返す", async () => {
  const t = setup();
  openDirtyDocument({ key: "1::src/b.ts", file: { root: "1:", path: "src/b.ts" } });
  assert.deepEqual(await t.request({ kind: "dirtyFile", root: "1:", paths: ["docs", "src"] }), { kind: "file", path: "src/b.ts" });
  assert.deepEqual(await t.request({ kind: "dirtyFile", root: "1:/wt", paths: ["src"] }), { kind: "file", path: null });
});

test("undiscard: 最後に捨てたものを 1 回だけ戻す", async () => {
  const t = setup();
  const doc = openDirtyDocument({ key: "a" });
  await t.request({ kind: "discard", items: [at("a", "書きかけ")] });
  assert.equal(doc.text, "");
  await t.request({ kind: "undiscard" });
  assert.equal(doc.text, "書きかけ");
  doc.text = "そのあと";
  await t.request({ kind: "undiscard" });
  assert.equal(doc.text, "そのあと");
});
