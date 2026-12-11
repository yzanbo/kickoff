// MCP の様子のテスト（本物と同じ組み立てのコアを API で動かす）: AI が知らせた様子をチャットごとに覚えて知らせ（chat_mcps）、チャットの信頼のルートで返す。
// 作業を始めるたびに知らせを待つ形に戻す。つなぎ直しは作業中のチャットの AI に頼み、作業していなければ 409
import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import type { McpServerStatus } from "@shared/ai/mcpStatus";
import type { ChatMcps } from "@shared/projectTrust/contract";
import type { Chat } from "@shared/chat/types";
import { until } from "@/foundation/core/testing/until";
import { setup } from "@/app/core/testing/testServer";
import { chatOf, isBusy } from "@/features/chat/core/testing";

const failed: McpServerStatus = { name: "db", scope: "project", state: "failed", error: "spawn node ENOENT" };

test("AI が知らせた MCP の様子を覚えて知らせ、チャットの信頼のルートで返す。つなぎ直しは作業中だけ AI に頼み、次の作業は知らせを待つ形から始める", async () => {
  const ctx = setup({ features: ["projectTrust"] });
  const { api, call, project, provider, bus } = ctx;
  const told: ChatMcps[] = [];
  onTestFinished(bus.subscribe((e) => void (e.type === "chat_mcps" && told.push({ stopped: e.stopped, servers: e.servers }))));

  // 作業場所に AI の設定の置き場がないので、信頼を聞かずに始まる
  const release = provider.hold();
  const res = await call("POST", `/api/projects/${project.id}/chats`, { text: "MCP を使う" });
  const chat = res.body as Chat;
  await until(() => provider.mcpStatus !== null);
  provider.mcpStatus!([failed]);
  assert.deepEqual(told, [{ stopped: [], servers: [failed] }]);
  assert.deepEqual((await api("GET /api/chats/:chatId/trust", { params: { chatId: chat.id } })).body.servers, [failed]);
  // 同じ様子をもう一度知らせても、知らせ直さない
  provider.mcpStatus!([failed]);
  assert.equal(told.length, 1);

  await api("POST /api/chats/:chatId/trust/mcps/reconnect", { params: { chatId: chat.id }, body: { name: "db" } });
  assert.deepEqual(provider.reconnectedMcps, ["db"]);
  release();
  await until(async () => !(await isBusy(ctx, chat.id)) && (await chatOf(ctx, chat.id)).status === "completed");

  // 作業していなければ、つなぎ直せない（次に送ったときに、もう一度つなぐ）。最後の作業の様子は残す
  assert.equal((await call("POST", `/api/chats/${chat.id}/trust/mcps/reconnect`, { name: "db" })).status, 409);
  assert.deepEqual((await api("GET /api/chats/:chatId/trust", { params: { chatId: chat.id } })).body.servers, [failed]);

  // 次の作業を始めたら、前の作業の様子を消して知らせを待つ
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "次", when: "now" } });
  await until(() => told.length === 2);
  assert.deepEqual(told.at(-1), { stopped: [], servers: null });
  await until(async () => !(await isBusy(ctx, chat.id)) && (await chatOf(ctx, chat.id)).status === "completed");
});
