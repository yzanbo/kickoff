// 作業中でないと確かめてから用意して確定する形（idle.ts の withIdleChat）と、いくつかをまとめて数える形（withIdleChats）
import assert from "node:assert/strict";
import { test } from "vitest";
import { ScenarioProvider } from "./testing/scenarioProvider";
import { setupCore, until } from "@/app/core/testing/testCore";

function setup() {
  const core = setupCore(new ScenarioProvider());
  const add = (title: string) => core.store.chats.create({ project_id: core.project.id, provider: "claude", title, status: "completed" });
  const chat = add("c");
  return { ...core, add, chat };
}

test("withIdleChat: 用意している間は作業中に数え、済んだら作業していないに戻る。作業中なら 409 で断る", async () => {
  const { runner, chat } = setup();
  let busyInside = false;
  const result = await runner.withIdleChat(chat.id, "move_workplace", "作業場所の変更", async () => {
    busyInside = runner.isBusy(chat.id);
    await assert.rejects(runner.withIdleChat(chat.id, "move_workplace", "作業場所の変更", async () => 1), /作業中のチャットは作業場所の変更できません/);
    return "done";
  });
  assert.equal(result, "done");
  assert.equal(busyInside, true);
  assert.equal(runner.isBusy(chat.id), false);
});

test("withIdleChat: 失敗したら戻す手順を足した順の逆に流して投げ直す。release のあとはその場で送れる・still は断る", async () => {
  const { runner, chat } = setup();
  const undone: string[] = [];
  await assert.rejects(
    runner.withIdleChat(chat.id, "send", "巻き戻し", async ({ undo }) => {
      undo.add(() => void undone.push("a"));
      undo.add(() => void undone.push("b"));
      throw new Error("失敗");
    }),
    /失敗/,
  );
  assert.deepEqual(undone, ["b", "a"]);
  assert.equal(runner.isBusy(chat.id), false);
  await runner.withIdleChat(
    chat.id,
    "send",
    "巻き戻し",
    async ({ still, release }) => {
      still();
      release();
      assert.equal(runner.isBusy(chat.id), false);
      assert.throws(still, /変わったため/);
    },
    { conflict: "変わったため" },
  );
});

test("withIdleChat: watchQueue なら用意している間に送信待ちが変わると確定せず、失敗のあとは送信待ちを止める", async () => {
  const { runner, chat } = setup();
  await assert.rejects(
    runner.withIdleChat(
      chat.id,
      "switch_provider",
      "AI の切り替え",
      async ({ still }) => {
        await runner.message(chat.id, { text: "準備の間に足した", when: "later" });
        still();
      },
      { watchQueue: true, conflict: "送信待ちが変わった" },
    ),
    /送信待ちが変わった/,
  );
  assert.equal(runner.queueState(chat.id).paused, true);
  assert.equal(runner.isBusy(chat.id), false);
});

test("withIdleChats: 全員を数えてから行い、中で 1 件ずつ数えて終えても、全部が済むまで誰も作業していないに戻さない", async () => {
  const { runner, chat, add } = setup();
  const ids = [chat.id, add("d").id];
  const seen: boolean[][] = [];
  const look = () => void seen.push(ids.map((id) => runner.isBusy(id)));
  const result = await runner.withIdleChats(ids, "move_workplace", "移動", async () => {
    look();
    for (const id of ids) {
      await runner.withIdleChat(id, "move_workplace", "作業場所の変更", async ({ still }) => still(), { check: false });
      look();
    }
    return "done";
  });
  assert.equal(result, "done");
  assert.deepEqual(seen, [[true, true], [true, true], [true, true]]);
  look();
  assert.deepEqual(seen.at(-1), [false, false]);
});

test("withIdleChats: 1 件でも作業中なら、どれも数えずに 409。中で失敗したら、全員を作業していないに戻して投げ直す", async () => {
  const { runner, chat, add, provider } = setup();
  const busy = add("作業中").id;
  await runner.message(busy, { text: "始める" });
  await until(() => provider.runs.length === 1);
  let ran = false;
  await assert.rejects(runner.withIdleChats([chat.id, busy], "move_workplace", "移動", async () => void (ran = true)), /作業中のチャットは移動できません/);
  assert.deepEqual([ran, runner.isBusy(chat.id)], [false, false]);
  const other = add("d").id;
  await assert.rejects(runner.withIdleChats([chat.id, other], "move_workplace", "移動", () => Promise.reject(new Error("失敗"))), /失敗/);
  assert.deepEqual([chat.id, other].map((id) => runner.isBusy(id)), [false, false]);
});

test("withIdleChats: 数が多くても、呼び出しの深さの上限を超えない（プロジェクトのフォルダを変えるときは、全部のチャットを数える）", async () => {
  const { runner, chat } = setup();
  // 数える処理は 1 件ごとに同じなので、同じチャットを並べて数だけを増やす
  const many = Array<number>(5000).fill(chat.id);
  assert.equal(await runner.withIdleChats(many, "move_workplace", "移動", async () => runner.isBusy(chat.id)), true);
  assert.equal(runner.isBusy(chat.id), false);
});

test("withIdleChats: 数えている間に届いた「いま」は預かり、全部が済んでから送る。前から留めてある送信待ちは、それだけでは送らない", async () => {
  const { runner, chat, add, provider } = setup();
  const waiting = add("留めてある").id;
  let trusted = false;
  runner.provide({ trustGate: { checkOf: () => ({ hold: trusted ? null : { message: "信頼していない", awaits: false }, stopped: [] }) } });
  await runner.message(waiting, { text: "前からの送信待ち" });
  trusted = true;
  await runner.withIdleChats([chat.id, waiting], "move_workplace", "移動", async () => {
    assert.equal((await runner.message(chat.id, { text: "途中で送った", when: "now" })).result, "held");
    await runner.withIdleChat(chat.id, "move_workplace", "作業場所の変更", async () => {}, { check: false });
    assert.equal(provider.runs.length, 0);
  });
  await until(() => provider.runs.length === 1);
  assert.deepEqual(provider.runs.map((r) => r.params.prompt), ["途中で送った"]);
  assert.deepEqual([runner.isBusy(waiting), runner.queueState(waiting).messages.map((m) => m.text)], [false, ["前からの送信待ち"]]);
});
