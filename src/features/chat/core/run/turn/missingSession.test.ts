import assert from "node:assert/strict";
import { test } from "vitest";
import type { FakeProvider } from "@/features/ai/core/testing";
import { setup, until } from "@/app/core/testing/testServer";
import { eventsOf, noticesOf, sendAndWait, untilIdle } from "@/features/chat/core/testing";
import { CONTINUED_FROM_RECORD, missingSessionStep, SESSION_GONE_FOR_COMMAND } from "./missingSession";

type At = Parameters<typeof missingSessionStep>[0];
const GONE: At = { result: { status: "failed", sessionId: "s1", resumeSessionMissing: true }, resumed: "s1", exists: false, aborted: false, switching: false, kind: "message", prompt: "続けて" };

test("会話がなかったあとの決め方: 動かし直すのは、本体がないと分かったふつうの指示だけ", () => {
  const rows: [string, Partial<At>, ReturnType<typeof missingSessionStep>][] = [
    ["本体がない", {}, "restart"],
    ["確かめる手段を持たない AI（失敗の文で決まる）", { exists: undefined }, "restart"],
    ["再開・圧縮後の指示", { kind: "resume" }, "restart"],
    ["パスで始まる文", { prompt: "/Users/me/a.txt を読んで" }, "restart"],
    ["本体が残っている", { exists: true }, "keep"],
    ["本体があるか分からない", { exists: null }, "keep"],
    ["止められた", { aborted: true }, "keep"],
    ["AI の切り替えの引き継ぎが待っている", { switching: true }, "keep"],
    ["ほかの理由の失敗", { result: { status: "failed", sessionId: "s1" } }, "keep"],
    ["別の会話の失敗", { result: { status: "failed", sessionId: "s2", resumeSessionMissing: true } }, "keep"],
    ["新しい会話だった", { resumed: null }, "keep"],
    ["手で頼んだ圧縮", { kind: "compact" }, "explain"],
    ["圧縮前の指示", { kind: "pre_compact" }, "explain"],
    ["コマンド", { prompt: "/review 全部" }, "explain"],
    ["コマンドでも、本体が残っている", { prompt: "/review", exists: true }, "keep"],
  ];
  for (const [name, patch, want] of rows) assert.equal(missingSessionStep({ ...GONE, ...patch }), want, name);
});

test("続ける会話がなくなっていたら、いまの指示を除いた記録を添えて新しい会話で 1 回だけ動かし直し、次からは新しい会話を続ける", async () => {
  const ctx = setup({ features: ["chat"] });
  const { api, project, provider } = ctx;
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "合言葉はりんご" });
  provider.gone.add("s1");
  // 新しい会話で動かし直した回は、別の会話になる
  const contexts: (string | null)[] = [];
  const run = provider.run.bind(provider);
  provider.run = async (params, cb, signal) => {
    const result = await run(params, cb, signal);
    contexts.push(params.turnContext ?? null);
    return result.status === "completed" ? { ...result, sessionId: "s2" } : result;
  };
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "合言葉は何？" } });
  await untilIdle(ctx, chatId);
  assert.deepEqual(provider.resumes, [null, "s1", null]);
  assert.deepEqual(provider.prompts.slice(1), ["合言葉は何？", "合言葉は何？"]);
  assert.match(contexts[1] ?? "", /合言葉はりんご/);
  assert.doesNotMatch(contexts[1] ?? "", /合言葉は何/, "いまの指示は、引き継ぐ文に入れない");
  assert.ok((await noticesOf(ctx, chatId)).includes(CONTINUED_FROM_RECORD));
  const results = await eventsOf(ctx, chatId, { types: ["result"] });
  assert.equal(results.length, 2, "1 回目の失敗は記録に残さない");

  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "次" } });
  await until(() => provider.resumes.length === 4);
  await untilIdle(ctx, chatId);
  assert.equal(provider.resumes.at(-1), "s2");
  assert.equal(contexts.at(-1), null, "届いたら、もう添えない");
});

test("動かし直しも失敗したら、その失敗を残し、次の指示にも記録を添える（会話の本体が残っているなら動かし直さない）", async () => {
  const ctx = setup({ features: ["chat"] });
  const { api, project, provider, store } = ctx;
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "合言葉はりんご" });
  provider.gone.add("s1");
  const exists = provider.sessionExists.bind(provider);
  provider.sessionExists = async () => true;
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "2" } });
  await untilIdle(ctx, chatId);
  assert.deepEqual(provider.resumes, [null, "s1"]);
  assert.equal(store.chats.get(chatId)?.session_id, "s1");

  provider.sessionExists = exists;
  provider.usageLimits = [null];
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "3" } });
  await until(() => provider.resumes.length === 4);
  await untilIdle(ctx, chatId);
  assert.equal(store.events.pendingHandoff(chatId)?.context.includes("合言葉はりんご"), true);
});

test("/ のコマンドのときは動かし直さず、ふつうの指示で続けられることを知らせる", async () => {
  const ctx = setup({ features: ["chat"] });
  const { api, project, provider } = ctx;
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "1" });
  provider.gone.add("s1");
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "/review 全部" } });
  await untilIdle(ctx, chatId);
  assert.deepEqual(provider.resumes, [null, "s1"]);
  assert.ok((await noticesOf(ctx, chatId)).includes(SESSION_GONE_FOR_COMMAND));
});

/** 新しく始めた会話を s2 にする（s1 はなくなった会話）。初めの times 回は、会話の ID を受け取る前に失敗する */
function openNewSessions(provider: FakeProvider, times = 0) {
  const run = provider.run.bind(provider);
  let left = times;
  provider.run = async (params, cb, signal) => {
    const result = await run(params, cb, signal);
    if (result.resumeSessionMissing) return result;
    return params.resumeSessionId === null && left-- > 0 ? { status: "failed", sessionId: null, error: "開けません" } : { ...result, sessionId: "s2" };
  };
}

test("会話がないと分かる前に足した発言も、動かし直した会話に 1 回だけ渡す", async () => {
  const ctx = setup({ features: ["chat"] });
  const { api, project, provider } = ctx;
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "合言葉はりんご" });
  // 起動の途中（会話を開けるか分かる前）から足せる AI。足してから「会話がない」と分かる
  provider.gone.add("s1");
  openNewSessions(provider);
  const run = provider.run.bind(provider);
  const answer = Promise.withResolvers<void>();
  provider.run = async (params, cb, signal) => {
    if (params.resumeSessionId === null) return run(params, cb, signal);
    cb.control?.({ tell: () => true, stopTask: async () => {}, startMcps: () => {}, reconnectMcp: () => {} });
    await answer.promise;
    cb.control?.(null);
    return run(params, cb, signal);
  };
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "指示 A" } });
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "指示 B", when: "now" } });
  await until(async () => (await eventsOf(ctx, chatId, { types: ["user"] })).length === 3);
  answer.resolve();
  await untilIdle(ctx, chatId);
  assert.deepEqual(provider.resumes, [null, "s1", null]);
  assert.equal(provider.prompts.at(-1), "指示 A");
  const given = provider.lastTurnContext ?? "";
  assert.equal(given.split("指示 B").length - 1, 1);
  assert.match(given, /合言葉はりんご/);
  assert.doesNotMatch(given, /指示 A/);

  // 次の指示には、もう渡した発言を添えない
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "指示 C" } });
  await until(() => provider.prompts.at(-1) === "指示 C");
  await untilIdle(ctx, chatId);
  assert.equal(provider.lastTurnContext, null);
});

test("動かし直した会話を開けないまま終わったら、次の指示に、そのとき送った発言も添える（会話を開けていたら足さない）", async () => {
  const ctx = setup({ features: ["chat"] });
  const { api, project, provider, store } = ctx;
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "合言葉はりんご" });
  provider.gone.add("s1");
  openNewSessions(provider, 2);
  const send = async (text: string) => {
    await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text } });
    await until(() => provider.prompts.at(-1) === text);
    await untilIdle(ctx, chatId);
  };
  await send("指示 A");
  assert.equal(store.chats.get(chatId)?.session_id, null);
  // 2 回続けて開けなくても、それまでの発言を順に渡す
  await send("指示 B");
  assert.match(provider.lastTurnContext ?? "", /合言葉はりんご[^]*指示 A/);
  provider.usageLimits = [null];
  await send("指示 C");
  const given = provider.lastTurnContext ?? "";
  assert.match(given, /合言葉はりんご[^]*指示 A[^]*指示 B/);
  assert.equal(given.split("指示 A").length - 1, 1);
  assert.doesNotMatch(given, /指示 C/, "いまの指示は、引き継ぐ文に入れない");
  // 会話は開けた（使用枠で失敗した）ので、指示 C は AI の会話にある。残した文だけを添える
  const marks = () => eventsOf(ctx, chatId, { types: ["transcript_handoff"] });
  const before = (await marks()).length;
  await send("指示 D");
  assert.doesNotMatch(provider.lastTurnContext ?? "", /指示 C/);
  assert.equal((await marks()).length, before);

  // 引き継ぎが最後まで済まないうちに、その会話もなくなった: 作り直した文だけを渡す
  provider.usageLimits = [null];
  await send("指示 E");
  provider.gone.add("s2");
  await send("指示 F");
  assert.equal((provider.lastTurnContext ?? "").split("合言葉はりんご").length - 1, 1);
});
