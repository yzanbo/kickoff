// API のテスト: 作業場所を移してから頼む予約が、送らずに外れたとき・待つ間にほかのことが変わったとき（前の担当の止まった作業・外したつながり・
// 予約の後ろに並んだほかのタスクの依頼）。ふつうの予約と取りやめは routes.reserved.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test, vi } from "vitest";
import { RESUME_PROMPT } from "@shared/chat/prompts";
import { untilIdle } from "@/features/chat/core/testing";
import { testFakes } from "@/app/core/testing/testEnv";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { move, prepareReserved, SLOW } from "./testing/reservedRequests";

test("予約したまま送らずに外れたら、通信を待っていた前の担当の作業は取り消し、あとで再開しない。取りやめて戻したなら、再開する", async () => {
  for (const undone of [false, true]) {
    const t = await prepareReserved();
    await t.waiting(1);
    await t.patch(1, { state: "implementing", via: "start" });
    const [before, next, other] = [t.chat("前の担当"), t.chat("次の担当"), t.chat("別の担当")];
    t.network.online = false;
    t.provider.networkFailures = 1;
    await t.startChat(1, { chat_id: before, text: "続けて", kind: "continue" });
    await until(() => t.runner.live(before).reconnect !== null);
    const release = await t.busy(next);
    const asked = await t.startChat(1, { chat_id: next, text: "こちらで続けて", kind: "continue", move: move("task/0001") });
    assert.equal(asked.body.result, "reserved", errorOf(asked));
    await t.stopped(next);
    release();
    if (undone) {
      assert.equal((await t.cancel(next)).status, 200);
      assert.equal((await t.detail()).task.worker_chat_id, before);
    } else {
      assert.equal((await t.patch(1, { state: "impl_waiting", via: "menu" })).status, 200);
      await until(() => t.row(next) === null);
      assert.equal(t.runner.stoppedWork(before), null);
      assert.equal((await t.startChat(1, { chat_id: other, text: "実装して", kind: "execute" })).status, 200);
      await untilIdle(t, other);
    }
    t.network.online = true;
    if (undone) await until(() => t.provider.prompts.at(-1)?.startsWith(RESUME_PROMPT) === true, SLOW);
    else assert.equal(t.runner.live(before).reconnect, null);
    await untilIdle(t, before, SLOW);
  }
});

test("予約が待つ間は、通信が切れて止まった前の担当の作業を、つながっても再開しない。予約を送るときに取り消す", async () => {
  const t = await prepareReserved();
  await t.waiting(1);
  await t.patch(1, { state: "implementing", via: "start" });
  const [before, next] = [t.chat("前の担当"), t.chat("次の担当")];
  t.network.online = false;
  t.provider.networkFailures = 1;
  await t.startChat(1, { chat_id: before, text: "続けて", kind: "continue" });
  await until(() => t.runner.live(before).reconnect !== null);
  const release = await t.busy(next);
  await t.startChat(1, { chat_id: next, text: "こちらで続けて", kind: "continue", move: move("task/0001") });
  await t.stopped(next);
  release();
  t.network.online = true;
  // つながったと何度か確かめても、続きを頼まない
  const { online } = t.network.checks;
  await until(() => t.network.checks.online > online + 3);
  assert.deepEqual([t.provider.prompts, t.runner.stoppedWork(before) !== null], [["続けて", "先の作業"], true]);
  await t.runner.startReservation(next, t.row(next)?.id ?? "");
  await t.done(next);
  assert.deepEqual([t.provider.prompts, t.runner.stoppedWork(before), t.runner.live(before).reconnect], [["続けて", "先の作業", "こちらで続けて"], null, null]);
});

test("1 つのチャットに 2 つのタスクの依頼が並んでいたら、先の依頼を送っても、まだ待っているタスクの担当は外さない（後ろが予約でも、ふつうの依頼でも）", async () => {
  for (const reservedFirst of [false, true]) {
    const t = await prepareReserved();
    await t.waiting(1);
    await t.waiting(2);
    const id = t.chat("相談");
    const release = await t.busy(id);
    const reserve = (number: number) => t.startChat(number, { chat_id: id, text: `${number} を実装して`, kind: "execute", move: move(`task/${number}`) });
    const queue = (number: number) => t.startChat(number, { chat_id: id, text: `${number} を実装して`, kind: "execute" });
    const asked = reservedFirst ? [await reserve(1), await queue(2)] : [await queue(1), await reserve(2)];
    for (const res of asked) assert.equal(res.status, 200, errorOf(res));
    const next = t.provider.hold();
    release();
    await until(() => t.provider.prompts.at(-1) === "1 を実装して", SLOW);
    assert.deepEqual([(await t.detail(1)).task.worker_chat_id, (await t.detail(2)).task.worker_chat_id], [id, id]);
    next();
    await until(() => t.provider.prompts.at(-1) === "2 を実装して", SLOW);
    await untilIdle(t, id, SLOW);
    assert.deepEqual([(await t.detail(1)).task.worker_chat_id, (await t.detail(2)).task.worker_chat_id], [null, id]);
  }
});

test("待つ間に別のプロジェクトへ移した前の担当は、取りやめても担当に戻さない", async () => {
  const t = await prepareReserved();
  await t.waiting(1);
  await t.patch(1, { state: "implementing", via: "start" });
  const [before, next] = [t.chat("前の担当"), t.chat("次の担当")];
  await t.startChat(1, { chat_id: before, text: "続けて", kind: "continue" });
  await untilIdle(t, before);
  const release = await t.busy(next);
  await t.startChat(1, { chat_id: next, text: "こちらで続けて", kind: "continue", move: move("task/0001") });
  const elsewhere = t.store.projects.create({ name: "ほか", repo_path: tempDir(), provider: "claude" });
  const moved = await t.api("POST /api/chats/:chatId/move", { params: { chatId: before }, body: { project_id: elsewhere.id } });
  assert.equal(moved.status, 200, errorOf(moved));
  assert.equal((await t.cancel(next)).status, 200);
  assert.deepEqual([(await t.detail()).task.state, (await t.detail()).task.worker_chat_id], ["implementing", null]);
  release();
  await untilIdle(t, next);
});

test("つないだチャットの移す先が変わったら、タスクを取り直させる。起動する前に予約したものを取りやめたときも", async () => {
  const fakes = testFakes(tempDir());
  const dbFile = path.join(tempDir(), "kickoff.db");
  const first = await prepareReserved({ fakes, dbFile });
  await first.waiting(1);
  const id = first.chat("相談");
  await first.link(1, id);
  const release = await first.busy(id);
  const told = (t: typeof first) => {
    const numbers: (number | null)[] = [];
    onTestFinished(t.bus.subscribe((e) => void (e.type === "tasks" && numbers.push(e.number ?? null))));
    return numbers;
  };
  const changed = told(first);
  await first.runner.reserveMove(id, move("feat/x"), () => ({ text: "続けて" }));
  await until(() => changed.includes(1));
  first.runner.shutdown();
  release();
  await until(() => !first.runner.isBusy(id));

  const next = setup({ features: ["tasks", "worktrees", "queue"], fakes, dbFile });
  const numbers = told({ ...first, bus: next.bus });
  assert.notEqual(next.runner.reservationOf(id), null);
  await next.runner.cancelReservations([id]);
  await until(() => numbers.includes(1));
});

test("待つ間にタスクから外した前の担当は、取りやめても担当に戻さない。同じタスクの予約があるチャットへは、予約を残したまま頼み直せない", async () => {
  const t = await prepareReserved();
  await t.waiting(1);
  await t.patch(1, { state: "implementing", via: "start" });
  const [before, next] = [t.chat("前の担当"), t.chat("次の担当")];
  await t.link(1, before);
  await t.startChat(1, { chat_id: before, text: "続けて", kind: "continue" });
  await untilIdle(t, before);
  const release = await t.busy(next);
  await t.startChat(1, { chat_id: next, text: "こちらで続けて", kind: "continue", move: move("task/0001") });
  await t.stopped(next);
  release();
  assert.match(errorOf(await t.startChat(1, { chat_id: next, text: "続けて", kind: "continue" })), /予約を始めるか、やめてから/);
  assert.ok(t.row(next));
  assert.equal((await t.unlink(1, before)).status, 200);
  assert.equal((await t.cancel(next)).status, 200);
  assert.deepEqual([(await t.detail()).task.state, (await t.detail()).task.worker_chat_id], ["implementing", null]);
});

test("止まって待つ予約は、別の指示の作業中なら「終わったら移る」、その後ろの依頼は「自動で始まる」と出し、順に始まる。送信待ちを止めていれば、どちらも言わない", async () => {
  const t = await prepareReserved();
  await t.waiting(1);
  await t.waiting(2);
  const id = t.chat("相談");
  (await t.busy(id))();
  await untilIdle(t, id);
  const first = await t.busy(id, "前の作業");
  await t.startChat(1, { chat_id: id, text: "1 を実装して", kind: "execute", move: move("task/0001") });
  await t.stopped(id);
  first();
  await t.startChat(2, { chat_id: id, text: "2 を実装して", kind: "execute" });
  const release = await t.busy(id, "別の指示");
  const shown = async () => {
    const [one, two] = [await t.detail(1), await t.detail(2)];
    return [one.task.lock, one.stall?.kind === "reservation" && /作業が終わったら/.test(one.stall.text), two.task.lock?.kind, two.task.lock?.has_queue, two.task.lock?.stuck ?? null];
  };
  assert.deepEqual(await shown(), [null, true, "queued", false, null], "作業を止めれば、予約も後ろの依頼も送られない");
  const pause = (paused: boolean) => t.runner.queue(id, [{ op: "set_paused", paused }]);
  await pause(true);
  assert.deepEqual(await shown(), [null, false, "queued", false, "reservation"]);
  await pause(false);
  release();
  await until(() => t.provider.prompts.at(-1) === "2 を実装して", SLOW);
  assert.deepEqual(t.provider.prompts.slice(-2), ["1 を実装して", "2 を実装して"]);
  await untilIdle(t, id, SLOW);
});

test("予約の用意に入っても、後ろに並んだほかのタスクは「順番待ち」でロックしたままにする。並んでいないタスクはロックしない", async () => {
  const t = await prepareReserved();
  await t.waiting(1);
  await t.waiting(2);
  const id = t.chat("相談");
  const release = await t.busy(id);
  await t.startChat(1, { chat_id: id, text: "1 を実装して", kind: "execute", move: move("task/0001") });
  await t.startChat(2, { chat_id: id, text: "2 を実装して", kind: "execute" });
  // 取り出したところで、確かめ終えるまで用意を待たせる
  const git = path.join(t.project.repo_path, ".git");
  const go = path.join(git, "go");
  fs.mkdirSync(path.join(git, "hooks"), { recursive: true });
  fs.writeFileSync(path.join(git, "hooks", "post-checkout"), `#!/bin/sh\nuntil [ -e '${go}' ]; do sleep 0.05; done\n`, { mode: 0o755 });
  release();
  await until(() => t.row(id)?.move.stage === "making", SLOW);
  const kinds = [(await t.detail(1)).task.lock?.kind, (await t.detail(2)).task.lock?.kind];
  fs.writeFileSync(go, "");
  assert.deepEqual(kinds, ["reserved", "queued"]);
  await until(() => t.provider.prompts.at(-1) === "2 を実装して", SLOW);
  await untilIdle(t, id, SLOW);
});

test("まだ送っていない予約から別のチャットへ頼み直し、それもやめたら、一度も作業していない前の担当には戻さず空にする", async () => {
  const t = await prepareReserved();
  await t.waiting(1);
  await t.patch(1, { state: "implementing", via: "start" });
  const [b, c] = [t.chat("B"), t.chat("C")];
  const releases = [await t.busy(b, "B の作業"), await t.busy(c, "C の作業")];
  await t.startChat(1, { chat_id: b, text: "続けて", kind: "continue", move: move("task/b") });
  // 予約を待つ間はロックされるので、止まって待つようにしてから頼み直す
  await t.stopped(b);
  await t.startChat(1, { chat_id: c, text: "続けて", kind: "continue", move: move("task/c") });
  await until(() => t.row(b) === null);
  await t.stopped(c);
  assert.equal((await t.cancel(c)).status, 200);
  assert.deepEqual([(await t.detail()).task.state, (await t.detail()).task.worker_chat_id], ["implementing", null]);
  for (const release of releases) release();
  await Promise.all([untilIdle(t, b), untilIdle(t, c)]);
});

test("予約が待っているタスクを別のチャットへ頼み直して送れなければ、前の担当に戻し、待っていた予約も残す", async () => {
  const t = await prepareReserved();
  await t.waiting(1);
  await t.patch(1, { state: "implementing", via: "start" });
  const [b, c] = [t.chat("B"), t.chat("C")];
  const release = await t.busy(b);
  await t.startChat(1, { chat_id: b, text: "続けて", kind: "continue", move: move("task/b") });
  await t.stopped(b);
  release();
  await untilIdle(t, b);
  const send = vi.spyOn(t.runner, "message").mockImplementation(async () => {
    t.bus.publish({ type: "tasks", project_id: t.projectId, number: null });
    await Promise.resolve();
    throw new Error("送れません");
  });
  onTestFinished(() => send.mockRestore());
  assert.notEqual((await t.startChat(1, { chat_id: c, text: "続けて", kind: "continue" })).status, 200);
  assert.deepEqual([(await t.detail()).task.worker_chat_id, t.row(b)?.move.wait], [b, "stopped"]);
  send.mockRestore();
  // 送れたら、前の予約は古くなって外れる
  assert.equal((await t.startChat(1, { chat_id: c, text: "続けて", kind: "continue" })).status, 200);
  await until(() => t.row(b) === null);
  await untilIdle(t, c);
});
