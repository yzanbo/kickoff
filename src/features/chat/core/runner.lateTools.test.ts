// ツールの答えを待つ時間に上限のある AI（Gemini）で、利用者を待つツールを上限より前に先に答え、決まったら次の指示で伝える（Claude はいまのまま待つ）
import assert from "node:assert/strict";
import { test } from "vitest";
import { ScriptedProvider } from "@/features/ai/core/testing";
import { setupCore, until } from "@/app/core/testing/testCore";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { defineAiTool, type AiToolGroup, type ToolServer } from "@/foundation/core/aiTools/tool";
import type { ProviderId } from "@shared/settings/types";

/** 利用者に聞くツール ask_user を渡し、「頼む」の指示でそれを呼ぶ偽の AI のコア（ツールの接続先は渡したツールを覚えるだけ） */
function setup() {
  const clock = manualClock();
  let servers: ToolServer[] = [];
  const toolHost = { open: (given: ToolServer[]) => ((servers = given), { endpoints: [], close: () => {} }) };
  const asking: AiToolGroup = {
    server: "kickoff_chat",
    order: 1,
    instructions: [],
    open: () => [
      defineAiTool({
        server: "kickoff_chat",
        name: "ask_user",
        description: "利用者に聞く",
        input: {},
        run: async (_args, turn) => ((await turn.ask({ toolName: "mcp__kickoff_chat__ask_user", input: {}, title: "作りますか", canRemember: false })).action === "deny" ? "断られました" : "作りました"),
      }),
    ],
  };
  const provider = new ScriptedProvider(async (params) => {
    if (params.prompt !== "頼む") return { status: "completed", sessionId: "s1", result: "了解" };
    const answer = await servers[0].tools.find((t) => t.name === "ask_user")!.handler({});
    return { status: "completed", sessionId: "s1", result: answer.content.map((c) => (c.type === "text" ? c.text : "")).join("") };
  });
  const core = setupCore(provider, { clock, toolHost, aiTools: () => [asking] });
  const start = async (ai: ProviderId) => {
    const chat = await core.runner.start({ projectId: core.project.id, prompt: "頼む", provider: ai });
    await until(() => core.approvals.list({ chatId: chat.id }).length === 1);
    return chat.id;
  };
  const idle = (chatId: number) => until(() => !core.runner.isBusy(chatId) && core.store.chats.get(chatId)?.status === "completed");
  return { ...core, clock, start, idle };
}

test("Gemini: 利用者を待つツールは 2 分で「まだ終わっていません」と答えて作業を終え、決まったら結果を次の指示で送る", async () => {
  const { approvals, provider, clock, start, idle } = setup();
  const chatId = await start("gemini");
  await clock.advance(120_000);
  await idle(chatId);
  assert.equal(provider.calls.length, 1);
  // 作業が終わっても、聞いているカードは残る
  const [card] = approvals.list({ chatId });
  assert.ok(card);
  approvals.resolve(card.id, { action: "allow" });
  await until(() => provider.calls.length === 2);
  assert.match(provider.calls[1].prompt, /^Kickoff からの知らせ（利用者の発言ではありません）:\n先ほど「まだ終わっていません」と答えた ask_user が終わりました。結果:\n作りました$/);
  await idle(chatId);
});

test("Gemini: 待っている間にチャットを止めたら、聞いているカードを取り下げて結果を伝えない", async () => {
  const { approvals, provider, clock, runner, start, idle } = setup();
  const chatId = await start("gemini");
  await clock.advance(120_000);
  await idle(chatId);
  runner.cancel(chatId);
  await until(() => approvals.list({ chatId }).length === 0);
  // 取り下げた結果（断り）が伝わる道を流し切ってから、送っていないことを見る
  await clock.advance(0);
  assert.equal(provider.calls.length, 1);
  assert.equal(runner.isBusy(chatId), false);
});

test("Claude: ツールの待ち時間に上限がないので先に答えず、いまのまま決まるまで待つ", async () => {
  const { approvals, provider, clock, start, idle, runner } = setup();
  const chatId = await start("claude");
  await clock.advance(600_000);
  assert.equal(runner.isBusy(chatId), true);
  approvals.resolve(approvals.list({ chatId })[0].id, { action: "allow" });
  await idle(chatId);
  assert.equal(provider.calls.length, 1);
});
