// ノートの準備を待って留めたチャットの見直し（rechecks.ts の recheckNote と、idle.ts の準備の終わり）
import assert from "node:assert/strict";
import { test } from "vitest";
import { ScenarioProvider } from "./testing/scenarioProvider";
import { setupCore, until } from "@/app/core/testing/testCore";

const NOTE = "録音/a/a.md";
const WAIT = "話者の分析が終わったら";

/** ノートのチャット 1 つと、ふつうのチャット 1 つ。gate.wait を変えて、待つかを切り替える */
function setup() {
  const core = setupCore(new ScenarioProvider());
  const gate: { wait: string | null; asked: string[] } = { wait: WAIT, asked: [] };
  core.runner.provide({
    noteGate: {
      waitOf: ({ note_path }) => {
        gate.asked.push(note_path);
        return note_path === NOTE ? gate.wait : null;
      },
    },
  });
  const make = (note_path: string | null) => core.store.chats.create({ project_id: core.project.id, provider: "claude", title: "c", status: "completed", ...(note_path ? { note_path } : {}) });
  const chat = make(NOTE);
  const lives: (string | null)[] = [];
  core.bus.subscribe((e) => {
    if (e.type === "chat_live" && e.chat_id === chat.id) lives.push(e.live.queue.note_wait);
  });
  const send = (chatId: number, text: string) => core.runner.message(chatId, { text }, { fromUser: true });
  const prompts = () => core.provider.runs.map((r) => r.params.prompt);
  const end = () => core.provider.end(core.provider.runs.at(-1)!, "completed", { session: "s1", at: (ms) => new Date(ms).toISOString() });
  return { ...core, gate, chat, lives, make, send, prompts, end, recheck: () => core.runner.recheckNote(core.project.id, NOTE) };
}

test("待っている間に送った指示は送信待ちに留めて理由を配り、待ち終わったら見直しで送る。ほかのチャットは待たず、登録先にも聞かない", async () => {
  const { runner, gate, chat, make, send, prompts, end, recheck, project } = setup();
  assert.equal((await send(chat.id, "まとめて")).result, "queued");
  const held = runner.queueState(chat.id);
  assert.deepEqual([held.waiting, held.note_wait, held.messages.map((m) => m.text)], ["note", WAIT, ["まとめて"]]);
  // まだ待つなら、見直しても送らない
  recheck();
  assert.deepEqual(prompts(), []);
  gate.wait = null;
  // ほかのノートの見直しでは動かない
  runner.recheckNote(project.id, "別.md");
  assert.equal(runner.queueState(chat.id).messages.length, 1);
  recheck();
  await until(() => prompts().length === 1);
  end();
  await until(() => !runner.isBusy(chat.id));
  gate.wait = WAIT;
  gate.asked.length = 0;
  const plain = make(null);
  assert.equal((await send(plain.id, "ふつう")).result, "sent");
  assert.ok(!gate.asked.includes("null") && gate.asked.every((path) => path === NOTE));
  await until(() => prompts().length === 2);
  end();
  await until(() => !runner.isBusy(plain.id));
});

test("様子の配り直し: 待つ文だけが変わったときに 1 回配り、変わらなければ配らない。まだ 1 度も配っていなければ必ず配る", () => {
  const { runner, gate, chat, lives, recheck } = setup();
  // 画面がチャットの詳細を読んだ（配ってはいない）あとに、待ち終わった
  assert.equal(runner.live(chat.id).queue.note_wait, WAIT);
  gate.wait = null;
  recheck();
  recheck();
  assert.deepEqual(lives, [null]);
  gate.wait = "文字の起こし直しが終わったら";
  recheck();
  recheck();
  assert.deepEqual(lives, [null, "文字の起こし直しが終わったら"]);
});

test("ほかの理由で止まっている送信待ち・アーカイブしたチャットは、待ち終わっても始めない", async () => {
  const { runner, store, gate, chat, make, send, recheck, prompts } = setup();
  await send(chat.id, "1");
  await runner.queue(chat.id, [{ op: "set_paused", paused: true }]);
  const archived = make(NOTE);
  await send(archived.id, "2");
  store.chats.archive(archived.id, true);
  // 送ろうとして留めたのではない送信待ち（作業していないときに足しただけ）
  const added = make(NOTE);
  await runner.message(added.id, { text: "3", when: "later", hold: true });
  gate.wait = null;
  recheck();
  assert.deepEqual(prompts(), []);
  for (const id of [chat.id, archived.id, added.id]) assert.deepEqual([runner.queueState(id).messages.length, runner.isBusy(id)], [1, false]);
  assert.equal(runner.queueState(archived.id).waiting, null);
});

test("AI の切り替えなどの準備の間に待ち終わったら、準備が失敗しても終わりに見直して送る。準備の間に止めるよう頼まれていたら送らない", async () => {
  const { runner, gate, chat, send, recheck, prompts, end } = setup();
  await send(chat.id, "1");
  const failing = () =>
    assert.rejects(
      runner.withIdleChat(chat.id, "switch_provider", "AI の切り替え", async () => {
        gate.wait = null;
        recheck();
        assert.deepEqual(prompts(), []);
        throw new Error("切り替えられません");
      }),
      /切り替えられません/,
    );
  await failing();
  await until(() => prompts().length === 1);
  end();
  await until(() => !runner.isBusy(chat.id));

  gate.wait = WAIT;
  await send(chat.id, "2");
  await runner.withIdleChat(chat.id, "move_workplace", "作業場所の変更", async () => {
    gate.wait = null;
    runner.cancel(chat.id);
  });
  assert.deepEqual([prompts().length, runner.queueState(chat.id).messages.length, runner.queueState(chat.id).waiting], [1, 1, null]);
});

test("ノートのチャットの最初の指示も、待つ間はチャットだけを作って送信待ちに置く", async () => {
  const { runner, gate, project, recheck, prompts, end } = setup();
  const made = await runner.start({ projectId: project.id, prompt: "最初", notePath: NOTE });
  assert.deepEqual([runner.isBusy(made.id), runner.queueState(made.id).waiting, runner.queueState(made.id).messages.map((m) => m.text)], [false, "note", ["最初"]]);
  gate.wait = null;
  recheck();
  await until(() => prompts().length === 1);
  end();
  await until(() => !runner.isBusy(made.id));
});
