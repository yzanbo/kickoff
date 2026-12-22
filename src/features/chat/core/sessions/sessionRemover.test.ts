// 使われなくなった会話を本当に消すときの、サブエージェントを共に持つ会話どうしの扱いと、消えたあとの覚え
import assert from "node:assert/strict";
import { test } from "vitest";
import { EXPIRED, HOUR, prepare } from "./testing/cleanupCore";

/** サブエージェントを持つ会話だけを消す AI（つながる会話が使われていれば断る） */
function prepareShared() {
  const t = prepare();
  const remove = t.provider.sessionRemoval!.remove;
  t.provider.sessionRemoval!.remove = async (id, guards) => (guards.relativesInUse() ? { kind: "kept", reason: "referenced" } : remove(id, guards));
  const idsOf = (...sessions: string[]) => t.store.trash.ofKind("session").filter((r) => sessions.some((id) => r.label === `会話記録「${id} の話」`)).map((r) => r.id);
  return { ...t, idsOf, purge: (...sessions: string[]) => t.api("POST /api/trash/purge", { body: { ids: idsOf(...sessions) } }) };
}

test("サブエージェントを共に持つ会話（写した元・写した先・同じ元を写したもの）が使われているかを、消す側に答える", async () => {
  const t = prepare();
  const answers: Record<string, boolean> = {};
  const remove = t.provider.sessionRemoval!.remove;
  t.provider.sessionRemoval!.remove = (id, guards) => ((answers[id] = guards.relativesInUse()), remove(id, guards));
  t.newChat(["copy1", "alone", "source", "copy2"]);
  t.copied("copy1", "source");
  t.copied("copy2", "source");
  await t.sweepAfter(HOUR);
  await t.sweepAfter(EXPIRED);
  assert.deepEqual(answers, { copy1: true, alone: false });
});

test("サブエージェントを共に持つ会話どうしは、使われているもの・まだ戻せるものがあれば残し、一緒に消すものどうしは互いを待たない", async () => {
  const t = prepare();
  const remove = t.provider.sessionRemoval!.remove;
  t.provider.sessionRemoval!.remove = async (id, guards) => (guards.relativesInUse() ? { kind: "kept", reason: "referenced" } : remove(id, guards));
  const purge = (...labels: string[]) => t.api("POST /api/trash/purge", { body: { ids: t.store.trash.ofKind("session").filter((r) => labels.includes(r.label)).map((r) => r.id) } });
  t.newChat(["source", "copy1", "last1"]);
  const other = t.newChat(["copy2"]);
  t.copied("copy1", "source");
  t.copied("copy2", "source");
  await t.sweepAfter(HOUR);
  await t.sweepAfter(EXPIRED);
  assert.deepEqual([t.rows(), t.provider.asked], [["会話記録「copy1 の話」"], []], "copy2 のチャットが、同じサブエージェントを使っている");
  t.store.chats.update(other.id, { session_id: "last2" });
  await t.sweepAfter(HOUR);
  await purge("会話記録「copy1 の話」");
  assert.deepEqual([t.rows().length, t.provider.asked], [2, []], "copy2 は、まだ戻せる");
  await purge("会話記録「copy1 の話」", "会話記録「copy2 の話」");
  assert.deepEqual([t.rows(), [...t.provider.asked].sort()], [[], ["copy1", "copy2"]]);
  await t.sweepAfter(HOUR);
  await t.sweepAfter(EXPIRED);
  assert.deepEqual([...t.provider.alive.keys()], ["last1"]);

  // 写した会話と写し元の行が、一緒に消す時刻を過ぎたとき
  t.newChat(["source", "copy", "last3"]);
  t.copied("copy", "source");
  await t.sweepAfter(HOUR);
  assert.equal(t.rows().length, 2);
  await t.sweepAfter(EXPIRED);
  assert.deepEqual([t.rows(), [...t.provider.alive.keys()]], [[], ["last1", "last3"]]);
});

test("一緒に消すうちの 1 件が残ると決まったら、サブエージェントを共に持つ残りも消さない（残った会話は、まだ「元に戻す」ができる）", async () => {
  for (const reason of ["unknown_answer", "timeout"] as const) {
    const t = prepareShared();
    t.newChat(["source", "copy1", "copy2", "last"]);
    t.copied("copy1", "source");
    t.copied("copy2", "source");
    await t.sweepAfter(HOUR);
    t.provider.answer = (id) => (id === t.provider.asked[0] ? reason : null);
    await t.sweepAfter(EXPIRED);
    assert.equal(t.provider.asked.length, 1, reason);
    assert.equal(t.rows().length, 3);
    // 次の片付けでは、また一緒に消せる
    t.provider.answer = () => null;
    await t.sweepAfter(HOUR);
    assert.deepEqual(t.rows(), []);
  }
});

test("一緒に消すまとまりの順番を待っている行は、「元に戻す」を断る。まとまりが終わったら戻せる", async () => {
  const t = prepareShared();
  t.newChat(["source", "copy1", "copy2", "last"]);
  t.copied("copy1", "source");
  t.copied("copy2", "source");
  await t.sweepAfter(HOUR);
  const answer = Promise.withResolvers<void>();
  const started = Promise.withResolvers<string>();
  const remove = t.provider.sessionRemoval!.remove;
  t.provider.sessionRemoval!.remove = async (id) => (started.resolve(id), await answer.promise, { kind: "kept", reason: "unknown_answer" });
  const purging = t.purge("copy1", "copy2");
  const first = await started.promise;
  const [waiting] = t.idsOf(first === "copy1" ? "copy2" : "copy1");
  const restore = () => t.api("POST /api/trash/:itemId/restore", { params: { itemId: waiting }, body: {} });
  assert.equal((await restore()).status, 409);
  answer.resolve();
  await purging;
  t.provider.sessionRemoval!.remove = remove;
  assert.equal((await restore()).status, 200);
});

test("サブエージェントを共に持つ会話がまだ覚えにだけあるときは、行になって一緒に消せるまで残す", async () => {
  const t = prepareShared();
  const parent = t.newChat(["source"]);
  t.newChat(["copy1", "last1"]);
  t.copied("copy1", "source");
  await t.sweepAfter(HOUR);
  t.newChat(["copy2", "last2"]);
  t.copied("copy2", "source");
  t.store.chats.update(parent.id, { session_id: "last0" });
  await t.purge("copy1");
  assert.deepEqual([t.provider.asked, t.rows()], [[], ["会話記録「copy1 の話」"]], "copy2 は、これからゴミ箱の行になって「元に戻す」ができる");
  await t.sweepAfter(HOUR);
  await t.sweepAfter(EXPIRED);
  assert.deepEqual([t.rows(), [...t.provider.asked].sort()], [[], ["copy1", "copy2"]]);
});

test("写し元だけがまだ覚えにあるなら、待たずに消す（写した会話の行が写し元を守っている間、写し元は行にならず、互いを待つため）", async () => {
  const t = prepareShared();
  const parent = t.newChat(["source"]);
  t.newChat(["copy", "last1"]);
  t.copied("copy", "source");
  await t.sweepAfter(HOUR);
  t.store.chats.update(parent.id, { session_id: "last2" });
  await t.sweepAfter(HOUR);
  assert.deepEqual([t.rows(), t.remembered().includes("source")], [["会話記録「copy の話」"], true]);
  await t.purge("copy");
  assert.deepEqual([t.rows(), t.provider.asked], [[], ["copy"]]);
});

test("同じまとまりで先に消えた写し元は、覚えに戻さない（中身のない行がゴミ箱に出ない）", async () => {
  const t = prepare();
  const chat = t.newChat(["a", "b"]);
  t.store.events.add(chat.id, { type: "init", session_id: "a" });
  t.store.sessionSources.add("b", { source_id: "a", source_provider: "codex", source_cwd: t.project.repo_path });
  await t.api("DELETE /api/chats/:chatId", { params: { chatId: chat.id } });
  await t.api("DELETE /api/trash/:itemId", { params: { itemId: t.store.trash.ofChat(chat.id)!.id } });
  assert.deepEqual([t.provider.asked.length, [...t.provider.alive.keys()], t.remembered()], [2, [], []]);
  await t.sweepAfter(HOUR);
  assert.deepEqual(t.rows(), []);
});

test("戻した会話の確かめは、CLI が続けて答えなければ打ち切る。聞かなかったものは次の片付けで聞く", async () => {
  const t = prepare();
  const ids = ["1", "2", "3", "4", "5"];
  t.newChat([...ids, "last"]);
  await t.sweepAfter(HOUR);
  for (const { id } of t.store.trash.ofKind("session")) await t.api("POST /api/trash/:itemId/restore", { params: { itemId: id }, body: {} });
  const asked: string[] = [];
  t.provider.sessionExists = async (id) => (asked.push(id), Promise.reject(new Error("答えない")));
  await t.sweepAfter(25 * HOUR);
  assert.equal(asked.length, 3);
  await t.sweepAfter(HOUR);
  assert.deepEqual([...new Set(asked)].sort(), ids);
  assert.ok(ids.every((id) => t.store.sessionUse.isHeld(id)), "分からないものは守る");
});
