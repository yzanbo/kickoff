import assert from "node:assert/strict";
import { test } from "vitest";
import type { ChatEvent } from "@shared/chat/chatEvent";
import { eventSequence } from "@shared/chat/testing";
import { setup, until } from "@/app/core/testing/testServer";
import { sendAndWait, untilIdle } from "@/features/chat/core/testing";
import { hasUnheardMessage } from "./pendingHandoff";

test("AI に届いていない発言の見分け: AI が動いた・使用枠で止まったなら届いている。手元のコマンドと圧縮の返事は、前の発言が届いた印にしない", () => {
  type Add = ReturnType<typeof eventSequence>;
  const rows: [string, (ev: Add) => ChatEvent[], boolean][] = [
    ["発言がない", () => [], false],
    ["会話を開けただけで終わった", (ev) => [ev("user", { text: "A" }), ev("init", { session_id: "s2" }), ev("result", { status: "failed" })], true],
    ["返事があった", (ev) => [ev("user", { text: "A" }), ev("text", { text: "はい" }), ev("result", { status: "failed" })], false],
    ["使用枠で止まった", (ev) => [ev("user", { text: "A" }), ev("result", { status: "failed", usage_limit: { resets_at: null } })], false],
    ["サブエージェントの中だけが動いた", (ev) => [ev("user", { text: "A" }), ev("text", { text: "中", parent: "p" })], true],
    ["届いていない発言のあとに手元のコマンド", (ev) => [ev("user", { text: "A" }), ev("result", { status: "cancelled" }), ev("user", { text: "/usage" }), ev("text", { text: "残り" }), ev("result", { status: "completed", local_command: true })], true],
    ["届いた発言のあとに圧縮", (ev) => [ev("user", { text: "A" }), ev("text", { text: "はい" }), ev("user", { text: "/compact" }), ev("result", { status: "completed", compact: true })], false],
  ];
  for (const [name, build, want] of rows) assert.equal(hasUnheardMessage(build(eventSequence()), { after: 0, through: 99 }), want, name);
});

test("新しい会話を開けたあと、指示を送る前に終わったら、次の指示に、そのとき送った発言も 1 回だけ添える", async () => {
  const ctx = setup({ features: ["chat"] });
  const { api, project, provider, store } = ctx;
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "合言葉はりんご" });
  provider.gone.add("s1");
  const run = provider.run.bind(provider);
  let opened = false;
  provider.run = async (params, cb, signal) => {
    const result = await run(params, cb, signal);
    if (result.resumeSessionMissing) return result;
    if (opened) return { ...result, sessionId: "s2" };
    // 会話の ID は受け取ったが、モードを変えられずに失敗した
    opened = true;
    cb.emit({ type: "init", session_id: "s2" });
    return { status: "failed", sessionId: "s2", error: "session/set_mode が失敗しました" };
  };
  const send = async (text: string) => {
    await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text } });
    await until(() => provider.prompts.at(-1) === text);
    await untilIdle(ctx, chatId);
  };
  await send("指示 A");
  assert.equal(store.chats.get(chatId)?.session_id, "s2");
  await send("指示 B");
  const given = provider.lastTurnContext ?? "";
  assert.match(given, /合言葉はりんご[^]*指示 A/);
  assert.equal(given.split("指示 A").length - 1, 1);
  assert.doesNotMatch(given, /指示 B/);
  await send("指示 C");
  assert.equal(provider.lastTurnContext, null, "届いたら、もう添えない");
});
