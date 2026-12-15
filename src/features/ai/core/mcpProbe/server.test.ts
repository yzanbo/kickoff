// 仮 HTTP MCP サーバー（server.ts）の単体テスト
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { onTestFinished, test } from "vitest";
import { startProbeServer } from "./server";
import {
  CORE_SERVER_NAME,
  EXTERNAL_SERVER_NAME,
  PROBE_EXT_PING,
  PROBE_MANUAL_TOOL,
  PROBE_OPEN_NOTE,
  PROBE_SHOW_VISUAL,
  checkVisualToolResult,
} from "./types";

async function connectHttpMcp(url: string, headers: Record<string, string>): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } });
  const client = new Client({ name: "probe-test", version: "0" });
  await client.connect(transport);
  onTestFinished(async () => {
    await client.close();
  });
  return client;
}

function firstText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  const textBlock = content.find((c) => typeof c === "object" && c !== null && "text" in c) as { text?: unknown } | undefined;
  return typeof textBlock?.text === "string" ? textBlock.text : "";
}

test("仮サーバーは本番と同じ show_visual 印・visual_id を返し、onInvalidInput で不正入力も捕捉する", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());

  assert.equal(server.coreEndpoint.name, CORE_SERVER_NAME);
  assert.deepEqual(server.coreEndpoint.autoAllow, [PROBE_SHOW_VISUAL, PROBE_OPEN_NOTE]);
  assert.equal(server.externalEndpoint.name, EXTERNAL_SERVER_NAME);
  assert.deepEqual(server.externalEndpoint.autoAllow, []);
  assert.notEqual(server.coreEndpoint.headers.Authorization, server.externalEndpoint.headers.Authorization);

  const coreClient = await connectHttpMcp(server.coreEndpoint.url, server.coreEndpoint.headers);
  const tools = (await coreClient.listTools()).tools.map((t) => t.name);
  assert.deepEqual(tools, [PROBE_SHOW_VISUAL, PROBE_OPEN_NOTE, PROBE_MANUAL_TOOL]);

  const visualRes = await coreClient.callTool({
    name: PROBE_SHOW_VISUAL,
    arguments: { kind: "mermaid", title: "テスト図", lead: "疎通確認", code: "graph LR\n  A-->B" },
  });
  assert.notEqual(visualRes.isError, true);
  const visualText = firstText(visualRes.content);
  const visualCheck = checkVisualToolResult(visualText, Boolean(visualRes.isError), "v-prb00001");
  assert.equal(visualCheck.ok, true, visualCheck.detail);
  assert.equal(visualCheck.visualId, "v-prb00001");

  // onInvalidInput が CallToolRequestSchema 差し替え経路で呼ばれる（空や空白のみも捕捉する）
  const invalidRes = await coreClient.callTool({
    name: PROBE_SHOW_VISUAL,
    arguments: { kind: "mermaid", lead: "", code: "" },
  });
  assert.equal(invalidRes.isError, true);
  assert.match(firstText(invalidRes.content), /^show_visual の入力エラー:/);

  const blankRes = await coreClient.callTool({
    name: PROBE_SHOW_VISUAL,
    arguments: { kind: "mermaid", lead: "   ", code: " \n " },
  });
  assert.equal(blankRes.isError, true);
  assert.match(firstText(blankRes.content), /^show_visual の入力エラー:/);
  assert.equal(server.invalidInputs.length, 2);
  assert.equal(server.invalidInputs[0].tool, PROBE_SHOW_VISUAL);

  const noteRes = await coreClient.callTool({ name: PROBE_OPEN_NOTE, arguments: { path: "probe/a.md" } });
  assert.notEqual(noteRes.isError, true);
  const manualRes = await coreClient.callTool({ name: PROBE_MANUAL_TOOL, arguments: { reason: "check" } });
  assert.notEqual(manualRes.isError, true);
  assert.equal(server.calls.length, 3);
  assert.deepEqual(
    server.calls.map((c) => `${c.server}:${c.tool}`),
    [`${CORE_SERVER_NAME}:${PROBE_SHOW_VISUAL}`, `${CORE_SERVER_NAME}:${PROBE_OPEN_NOTE}`, `${CORE_SERVER_NAME}:${PROBE_MANUAL_TOOL}`],
  );
});

test("外部役サーバーの同名 open_note を分けて受けられ、不正な Bearer 鍵や終了後は 401 になる", async () => {
  const server = await startProbeServer();
  let closed = false;
  onTestFinished(async () => {
    if (!closed) await server.close();
  });

  const extClient = await connectHttpMcp(server.externalEndpoint.url, server.externalEndpoint.headers);
  const extTools = (await extClient.listTools()).tools.map((t) => t.name);
  assert.deepEqual(extTools, [PROBE_OPEN_NOTE, PROBE_EXT_PING]);

  const extRes = await extClient.callTool({ name: PROBE_OPEN_NOTE, arguments: { path: "external/x.md" } });
  assert.notEqual(extRes.isError, true);
  assert.match(firstText(extRes.content), /外部ノートを開きました/);
  assert.equal(server.calls[0].server, EXTERNAL_SERVER_NAME);

  const pingRes = await extClient.callTool({ name: PROBE_EXT_PING, arguments: { label: "ok" } });
  assert.equal(firstText(pingRes.content), "pong: ok");

  const wrongRes = await fetch(server.coreEndpoint.url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...server.externalEndpoint.headers,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert.equal(wrongRes.status, 401);

  const wrongReverseRes = await fetch(server.externalEndpoint.url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...server.coreEndpoint.headers,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert.equal(wrongReverseRes.status, 401);

  const noAuthRes = await fetch(server.coreEndpoint.url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert.equal(noAuthRes.status, 401);

  server.clearRecords();
  assert.equal(server.calls.length, 0);
  assert.equal(server.invalidInputs.length, 0);

  await server.close();
  closed = true;

  const afterClose = await fetch(server.coreEndpoint.url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...server.coreEndpoint.headers,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  }).catch(() => null);
  assert.equal(afterClose, null);
});
