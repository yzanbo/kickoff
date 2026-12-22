// ウィンドウをまたぐ確かめの順番: 答えを全部集めてから保存し、入力を止めて見直し、捨てるのは呼ぶ側の仕事のあと
import assert from "node:assert/strict";
import { test } from "vitest";
import type { LeaveRequest, LeaveResult } from "@shared/foundation/ipc";
import { mustAskOnExit, type LeaveItem } from "@shared/foundation/leave";
import type { LeaveOutcome } from "./leaveCalls";
import { runLeaveSession, type LeaveSessionOptions } from "./leaveSession";

type Doc = Omit<LeaveItem, "window">;
const doc = (key: string, stamp = "1", more: Partial<Doc> = {}): Doc => ({ key, step: "body", title: key, stamp, exit: "ask", kept: false, ...more });

/** 書きかけを持つ偽のウィンドウたち。頼みを順に覚え、answer で聞かれたときの答え、on で頼みの途中の出来事を差し込む */
function fakeWindows(
  docs: Record<number, Doc[]>,
  {
    answer = () => "save",
    on,
  }: { answer?: (key: string) => "save" | "discard" | "cancel"; on?: (window: number, request: LeaveRequest) => LeaveOutcome | LeaveResult | undefined } = {},
) {
  const log: string[] = [];
  const held = new Set<number>();
  const done = (result: LeaveResult): LeaveOutcome => ({ kind: "done", result });
  const remove = (window: number, at: { key: string; step: string; stamp: string }) => {
    docs[window] = docs[window].filter((d) => !(d.key === at.key && d.step === at.step && d.stamp === at.stamp));
  };
  const handle = (window: number, request: LeaveRequest): LeaveOutcome => {
    if (request.kind !== "list") log.push(`${window}:${request.kind}${"at" in request ? `:${request.at.key}/${request.at.step}` : request.kind === "ask" ? `:${request.question.key}` : ""}`);
    const special = on?.(window, request);
    if (special) return ["done", "lost", "skip", "cancel"].includes(special.kind) ? (special as LeaveOutcome) : done(special as LeaveResult);
    switch (request.kind) {
      case "list":
        return done({ kind: "items", items: docs[window].filter((d) => !request.under || request.under.some((u) => d.key.startsWith(u))).map((d) => ({ ...d, window })) });
      case "hold":
        held.add(window);
        return done({ kind: "ok" });
      case "release":
        held.delete(window);
        return done({ kind: "ok" });
      case "ask": {
        const how = answer(request.question.key);
        return done({ kind: "answer", answer: how === "cancel" ? null : how === "discard" ? { kind: "discard" } : { kind: "save", pick: request.question.variants[0] } });
      }
      case "save":
        remove(window, request.at);
        return done({ kind: "saved", ok: true, hash: "h2" });
      case "settle":
        remove(window, request.at);
        return done({ kind: "ok" });
      case "discard":
        for (const at of request.items) remove(window, at);
        return done({ kind: "ok" });
      case "undiscard":
      case "flush":
        return done({ kind: "ok" });
      case "dirtyFile":
        return done({ kind: "file", path: null });
    }
  };
  const run = (o: Partial<LeaveSessionOptions> = {}) =>
    runLeaveSession(
      {
        windows: () => Object.keys(docs).map(Number),
        call: async (w, r) => handle(w, r),
        tell: (w, r) => void handle(w, r),
        front: () => {},
        asker: ([first]) => first,
      },
      { under: () => null, needs: mustAskOnExit, ...o },
    );
  return { docs, log, held, run };
}

test("書きかけがなければ聞かず、入力を止めて返す。release で戻す", async () => {
  const w = fakeWindows({ 1: [], 2: [doc("note", "1", { exit: "keep", kept: true })] });
  const end = await w.run();
  assert.ok(end.ok);
  assert.deepEqual(w.log, ["1:hold", "2:hold"]);
  assert.deepEqual([...w.held], [1, 2]);
  end.release();
  assert.deepEqual([...w.held], []);
});

test("全部の答えを集めてから、確かめの出るもの → 本文 → 題名の順に保存し、捨てるのは discard を呼んだとき", async () => {
  const w = fakeWindows(
    { 1: [doc("n", "1", { step: "name" }), doc("n"), doc("drop")], 2: [doc("table", "1", { step: "confirm" })] },
    { answer: (key) => (key === "drop" ? "discard" : "save") },
  );
  const end = await w.run();
  assert.ok(end.ok);
  assert.deepEqual(w.log, ["1:ask:n", "1:ask:drop", "2:ask:table", "2:save:table/confirm", "1:save:n/body", "1:save:n/name", "1:hold", "2:hold"]);
  assert.deepEqual(w.docs[1].map((d) => d.key), ["drop"]);
  await end.discard();
  assert.deepEqual(w.docs[1], []);
});

test("途中でキャンセルしたら、何も保存せず・捨てず、入力も止めたままにしない", async () => {
  const w = fakeWindows({ 1: [doc("a"), doc("b")] }, { answer: (key) => (key === "a" ? "discard" : "cancel") });
  assert.deepEqual(await w.run(), { ok: false });
  assert.deepEqual(w.docs[1].map((d) => d.key), ["a", "b"]);
  assert.deepEqual([...w.held], []);
});

test("保存できなければ進まない。先に「保存しない」と答えたものも残る", async () => {
  const w = fakeWindows(
    { 1: [doc("a"), doc("b")] },
    { answer: (key) => (key === "a" ? "discard" : "save"), on: (_w, r) => (r.kind === "save" ? { kind: "saved", ok: false, hash: null } : undefined) },
  );
  assert.deepEqual(await w.run(), { ok: false });
  assert.deepEqual(w.docs[1].map((d) => d.key), ["a", "b"]);
});

test("同じ文を 2 つのウィンドウで開いていたら、1 回だけ聞いて 1 つを保存し、もう片方は保存済みにそろえる", async () => {
  const w = fakeWindows({ 1: [doc("a")], 2: [doc("a")] });
  assert.ok((await w.run()).ok);
  assert.deepEqual(w.log, ["1:ask:a", "1:save:a/body", "2:settle:a/body", "1:hold", "2:hold"]);
});

test("違う文なら、選んだほうを保存し、選ばなかったほうは discard で捨てる", async () => {
  const w = fakeWindows({ 1: [doc("a", "1")], 2: [doc("a", "2")] });
  const end = await w.run();
  assert.ok(end.ok);
  assert.deepEqual([w.docs[1].length, w.docs[2].length], [0, 1]);
  await end.discard();
  assert.equal(w.docs[2].length, 0);
});

test("入力を止める前に書き足されていたら、入力を戻して聞き直す", async () => {
  let typed = false;
  const w = fakeWindows(
    { 1: [doc("a")] },
    {
      on: (window, r) => {
        if (r.kind === "hold" && !typed) {
          typed = true;
          w.docs[window].push(doc("a", "2"));
        }
        return undefined;
      },
    },
  );
  assert.ok((await w.run()).ok);
  assert.deepEqual(w.log, ["1:ask:a", "1:save:a/body", "1:hold", "1:release", "1:ask:a", "1:save:a/body", "1:hold"]);
});

test("聞いている間にウィンドウが読み込み直されたら、前の答えを捨てて並べ直す", async () => {
  let lost = false;
  const w = fakeWindows(
    { 1: [doc("a"), doc("b")] },
    {
      on: (_window, r) => {
        if (r.kind !== "ask" || r.question.key !== "b" || lost) return undefined;
        lost = true;
        return { kind: "lost" };
      },
    },
  );
  assert.ok((await w.run()).ok);
  assert.deepEqual(w.log.filter((l) => l.includes("ask")), ["1:ask:a", "1:ask:b", "1:ask:a", "1:ask:b"]);
});

test("「保存せずに進む」を選んだウィンドウは、以後は頼まずに進む", async () => {
  const w = fakeWindows({ 1: [doc("a")], 2: [doc("b")] }, { on: (window, r) => (window === 1 && r.kind === "save" ? { kind: "skip" } : undefined) });
  assert.ok((await w.run()).ok);
  assert.deepEqual(w.docs[1].map((d) => d.key), ["a"]);
  assert.deepEqual(w.docs[2], []);
  assert.deepEqual([...w.held], [2]);
});

test("under は、ウィンドウごとに文書の見分けの頭で絞る（null のウィンドウは全部）", async () => {
  const w = fakeWindows({ 1: [doc("x/a"), doc("y/a")], 2: [doc("y/b")] });
  assert.ok((await w.run({ under: (window) => (window === 2 ? null : ["x/"]) })).ok);
  assert.deepEqual(w.docs[1].map((d) => d.key), ["y/a"]);
  assert.deepEqual(w.docs[2], []);
});

test("discard を呼ばずに release したら（頼んだ仕事が失敗した）、「保存しない」と答えたものも残る", async () => {
  const w = fakeWindows({ 1: [doc("a")] }, { answer: () => "discard" });
  const end = await w.run();
  assert.ok(end.ok);
  end.release();
  assert.deepEqual(w.docs[1].map((d) => d.key), ["a"]);
  assert.deepEqual([...w.held], []);
});

test("quiet: 聞くものがあれば、聞かずに・入力を止めずに断る", async () => {
  const w = fakeWindows({ 1: [doc("a")] });
  assert.deepEqual(await w.run({ quiet: true }), { ok: false });
  assert.deepEqual(w.log, []);
});

test("undo は、捨てたものを持っていたウィンドウだけに戻すよう頼む。続けて呼んでも 1 回だけ", async () => {
  const w = fakeWindows({ 1: [doc("a")], 2: [] }, { answer: () => "discard" });
  const end = await w.run();
  assert.ok(end.ok);
  await end.discard();
  await end.undo();
  await end.undo();
  assert.deepEqual(w.log.filter((l) => l.endsWith("discard")), ["1:discard", "1:undiscard"]);
});

test("応答しないので飛ばしたウィンドウにも release を送る（遅れて止めたままにしない）", async () => {
  const w = fakeWindows({ 1: [], 2: [] }, { on: (window, r) => (window === 2 && r.kind === "hold" ? { kind: "skip" } : undefined) });
  const end = await w.run();
  assert.ok(end.ok);
  end.release();
  assert.ok(w.log.includes("2:release"));
});
