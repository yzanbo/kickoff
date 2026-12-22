// AI の会話を消す係: 残り物の控え・一時の会話の消し直し・1 回の片付けの上限・同じ AI への命令は 1 つずつ
import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import type { ProviderId } from "@shared/settings/types";
import { deferred } from "@shared/foundation/testing/async";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { until } from "@/foundation/core/testing/until";
import { memoryDb } from "@/foundation/core/testing/memoryDb";
import { createSessionDisposalStore } from "./db/sessionDisposals";
import { oneAtATime, type SessionRemoval, type SessionRemoveResult } from "./providers/sessionRemoval";
import type { AgentProvider } from "./providers/types";
import { AI_SCHEMA_V41 } from "./schema";
import { SessionDisposer } from "./sessionDisposer";

const HOUR = 60 * 60 * 1000;
const guards = { stillUnused: () => true, relativesInUse: () => false };

function prepare(removals: Partial<Record<ProviderId, SessionRemoval>>) {
  const db = memoryDb();
  db.exec(AI_SCHEMA_V41);
  onTestFinished(() => db.close());
  const clock = { now: Date.parse("2026-12-23T00:00:00Z") };
  const providers = Object.fromEntries(Object.entries(removals).map(([id, sessionRemoval]) => [id, { sessionRemoval }])) as unknown as Record<ProviderId, AgentProvider>;
  const warned: string[] = [];
  const timers = createFakeScheduler();
  const disposer = new SessionDisposer({ providers, store: createSessionDisposalStore(db), now: () => clock.now, warn: (m) => void warned.push(m), timers });
  const rows = () => db.prepare("SELECT session_id FROM session_disposals ORDER BY session_id").all().map((r) => r.session_id);
  return { disposer, clock, rows, warned, timers, dropTable: () => db.exec("DROP TABLE session_disposals") };
}

test("消える会話の残り物を先に控え、消えたら残り物も消して控えを外す。残り物が消せなければ、あとで消し直す", async () => {
  let leftover: SessionRemoveResult = { kind: "kept", reason: "timeout" };
  const asked: string[][] = [];
  const t = prepare({
    gemini: {
      remove: async (_id, { saveLeftovers }) => (saveLeftovers(["sub"]), { kind: "gone" }),
      removeLeftover: async (id, parent) => (asked.push([id, parent]), leftover),
    },
  });
  assert.deepEqual(await t.disposer.remove("gemini", "main", guards), { kind: "gone" });
  assert.deepEqual([asked, t.rows()], [[["sub", "main"]], ["sub"]]);
  await t.disposer.sweep();
  assert.equal(asked.length, 1, "控えてすぐのものは触らない");
  leftover = { kind: "gone" };
  t.clock.now += HOUR + 1;
  await t.disposer.sweep();
  assert.deepEqual([asked.length, t.rows()], [2, []]);
});

test("会話が消えたか決められなければ、残り物の控えを残す。あとで本体が残っていると分かるか、使われていたら外す。投げても、消えたことにしない", async () => {
  let main: SessionRemoveResult = { kind: "kept", reason: "unknown_answer" };
  let leftover: SessionRemoveResult = { kind: "gone" };
  const t = prepare({
    gemini: { remove: async (_id, { saveLeftovers }) => (saveLeftovers(["sub"]), main), removeLeftover: async () => leftover },
    codex: { remove: () => Promise.reject(new Error("壊れた")) },
  });
  for (leftover of [{ kind: "gone" }, { kind: "in_use" }] satisfies SessionRemoveResult[]) {
    assert.deepEqual(await t.disposer.remove("gemini", "main", guards), { kind: "kept", reason: "unknown_answer" });
    assert.deepEqual(t.rows(), ["sub"]);
    t.clock.now += HOUR + 1;
    await t.disposer.sweep();
    assert.deepEqual(t.rows(), []);
  }
  main = { kind: "in_use" };
  await t.disposer.remove("gemini", "main", guards);
  assert.deepEqual(t.rows(), []);
  assert.deepEqual(await t.disposer.remove("codex", "c", guards), { kind: "kept", reason: "unknown_answer" });
  assert.match(t.warned[0], /壊れた/);
  assert.deepEqual(await t.disposer.remove("cursor", "x", guards), { kind: "kept", reason: "cleanup_off" });
});

test("行に出す名前: AI がいつまでも答えなくても、名前なしで先へ進む", async () => {
  const removal = { remove: async (): Promise<SessionRemoveResult> => ({ kind: "gone" }) };
  const t = prepare({ gemini: { ...removal, labels: () => new Promise(() => {}) }, codex: { ...removal, labels: async () => new Map([["c", "題名"]]) } });
  const waiting = t.disposer.labels("gemini", ["a"]);
  t.timers.advance(60_000);
  assert.equal((await waiting).size, 0);
  assert.equal(t.warned.length, 1);
  assert.equal((await t.disposer.labels("codex", ["c"])).get("c"), "題名");
});

test("一時の会話: 用事が終われば消えて控えも外れる。途中で落ちて残った分は、1 時間たってから消し直す", async () => {
  const removed: string[] = [];
  const t = prepare({ gemini: { remove: async (id) => (removed.push(id), { kind: "gone" }) } });
  t.disposer.beginTemporary("gemini", "a");
  t.disposer.beginTemporary("gemini", "b");
  await t.disposer.finishTemporary("gemini", "a");
  assert.deepEqual([removed, t.rows()], [["a"], ["b"]]);
  await t.disposer.sweep();
  assert.deepEqual(removed, ["a"]);
  t.clock.now += HOUR + 1;
  await t.disposer.sweep();
  assert.deepEqual([removed, t.rows()], [["a", "b"], []]);
});

test("消せていない数: 前に控えて、試しても残っているものだけを AI ごとに数える", async () => {
  const t = prepare({ gemini: { remove: async () => ({ kind: "kept", reason: "unknown_answer" }) } });
  t.disposer.beginTemporary("gemini", "a");
  t.disposer.beginTemporary("gemini", "b");
  const at = () => new Date(t.clock.now).toISOString();
  t.clock.now += HOUR + 1;
  assert.deepEqual(t.disposer.stuck(at()), [], "まだ試していない");
  await t.disposer.sweep();
  t.disposer.beginTemporary("gemini", "new");
  assert.deepEqual(t.disposer.stuck(at()), [{ provider: "gemini", count: 2 }]);
});

test("プロバイダーに渡す控え: 消す方法のない AI は控えない。控えに書けなくても投げず、記録に残す", async () => {
  const t = prepare({ gemini: { remove: async () => ({ kind: "gone" }) }, cursor: undefined });
  t.disposer.temporaryOf("cursor").begin("c");
  t.disposer.temporaryOf("gemini").begin("a");
  assert.deepEqual(t.rows(), ["a"]);
  t.disposer.temporaryOf("gemini").finish("a");
  await until(() => t.rows().length === 0);
  t.dropTable();
  t.disposer.temporaryOf("gemini").begin("b");
  t.disposer.temporaryOf("gemini").finish("b");
  await until(() => t.warned.length === 2);
  assert.match(t.warned[0], /一時の会話 b を片付けられませんでした/);
});

test("上限: CLI 全体の失敗が 3 回続いたらその AI だけ打ち切る。知らない答えは数えず、後ろへ進む。次は試していないものから", async () => {
  const tried: string[] = [];
  const answer = (reason: "cli_missing" | "unknown_answer"): SessionRemoval => ({ remove: async (id) => (tried.push(id), { kind: "kept", reason }) });
  const t = prepare({ gemini: answer("cli_missing"), codex: answer("unknown_answer") });
  for (const n of [1, 2, 3, 4, 5]) for (const provider of ["gemini", "codex"] as const) t.disposer.beginTemporary(provider, `${provider}${n}`);
  t.clock.now += HOUR + 1;
  await t.disposer.sweep();
  assert.deepEqual(tried.filter((x) => x.startsWith("gemini")), ["gemini1", "gemini2", "gemini3"]);
  assert.equal(tried.filter((x) => x.startsWith("codex")).length, 5);
  tried.length = 0;
  t.clock.now += HOUR;
  await t.disposer.sweep();
  assert.deepEqual(tried.filter((x) => x.startsWith("gemini")), ["gemini4", "gemini5", "gemini1"]);
});

test("上限: 1 つの AI に 2 分使ったら、残りは次に回す", async () => {
  const tried: string[] = [];
  const t = prepare({ gemini: { remove: async (id) => (tried.push(id), (t.clock.now += 70_000), { kind: "gone" }) } });
  for (const id of ["a", "b", "c"]) t.disposer.beginTemporary("gemini", id);
  t.clock.now += HOUR + 1;
  await t.disposer.sweep();
  assert.deepEqual([tried, t.rows()], [["a", "b"], ["c"]]);
});

test("同じ AI への消す命令は 1 つずつ流し、前の失敗で後ろを止めない", async () => {
  const first = deferred<SessionRemoveResult>();
  const started: string[] = [];
  const removal = oneAtATime({ remove: (id) => (started.push(id), id === "a" ? first.promise : Promise.resolve({ kind: "gone" })) });
  const opts = { ...guards, saveLeftovers: () => {} };
  const a = removal.remove("a", opts);
  const b = removal.remove("b", opts);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(started, ["a"]);
  first.reject(new Error("失敗"));
  await assert.rejects(a);
  assert.deepEqual(await b, { kind: "gone" });
  assert.deepEqual(started, ["a", "b"]);
});

test("会話がまだあるかは、消す仕組みだけが答えを持つ AI（Codex）にも聞く。答えられない・失敗したなら null", async () => {
  const removal = (exists: SessionRemoval["exists"]): SessionRemoval => ({ remove: async () => ({ kind: "gone" }), exists });
  const t = prepare({ codex: removal(async (id) => id === "a"), gemini: removal(() => Promise.reject(new Error("答えない"))), copilot: removal(undefined) });
  assert.deepEqual(await Promise.all([t.disposer.exists("codex", "a"), t.disposer.exists("codex", "b"), t.disposer.exists("gemini", "a"), t.disposer.exists("copilot", "a"), t.disposer.exists("cursor", "a")]), [true, false, null, null, null]);
});
