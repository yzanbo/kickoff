import assert from "node:assert/strict";
import { test } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { BusEvent } from "@shared/foundation/contract";
import { AI_SHOW_VISUAL_TOOL, VISUAL_ERROR_CODE_MAX } from "@shared/visuals/aiVisual";
import { ScriptedProvider } from "@/features/ai/core/testing";
import type { TurnContributor } from "@/features/chat/core/index";
import { McpToolHost } from "@/foundation/core/aiTools/host";
import { AiToolRegistry } from "@/foundation/core/aiTools/registry";
import { setupCore, until } from "@/app/core/testing/testCore";
import { setup as setupServer } from "@/app/core/testing/testServer";
import { VISUAL_SECTION, visualToolGroup, visualTurnParts } from "./tools";

test("図と数式: 図はツールで描き、初めに書き方を読むこと・数式の書き方を伝える（細かい書き方はツールの説明に任せて短く）", () => {
  const prompt = [VISUAL_SECTION.heading, ...VISUAL_SECTION.lines].join("\n");
  assert.ok(prompt.includes("## 図と数式"));
  assert.ok(prompt.includes("show_visual"));
  assert.ok(prompt.includes("visual_guide"));
  assert.ok(prompt.includes("$$ … $$"));
  assert.ok(prompt.includes("\\( … \\)"));
});

test("サブエージェントからの図呼び出しは tool_result 到着時に parent を事後確定し、索引キャッシュ破棄と SSE 再配信を行う", async () => {
  const host = new McpToolHost(() => "http://127.0.0.1:1");
  let seenCall = false;
  const provider = new ScriptedProvider(async (params, cb) => {
    const endpoint = params.tools?.find((t) => t.name === "kickoff_chat");
    assert.ok(endpoint);
    const transport = new StreamableHTTPClientTransport(new URL(endpoint.url), {
      requestInit: { headers: endpoint.headers },
      fetch: async (url, init) => {
        const res = await host.handle(endpoint.name, new Request(String(url), init));
        return res;
      },
    });
    const client = new Client({ name: "test", version: "0" });
    await client.connect(transport);
    try {
      // 1. 既知ツール名でのサブエージェント呼び出し（tool_use・tool_result とも parent あり）
      cb.emit({ type: "tool_use", id: "sub-known", name: AI_SHOW_VISUAL_TOOL, input: {}, parent: "agent-1" });
      const r1 = await client.callTool({ name: "show_visual", arguments: { lead: "サブ図1", kind: "svg", code: "<svg>1</svg>", title: "S1" } });
      const text1 = (r1.content as { text: string }[])[0].text;
      cb.emit({ type: "tool_result", tool_use_id: "sub-known", content: text1, is_error: false, parent: "agent-1" });

      // 2. 未知ラッパーでのサブエージェント呼び出し（tool_use のみ parent あり・tool_result は parent 省略）
      cb.emit({ type: "tool_use", id: "sub-wrap", name: "call_mcp_tool", input: { name: "update_visual" }, parent: "agent-2" });
      const r2 = await client.callTool({ name: "update_visual", arguments: { visual_id: /v-[a-z0-9]{8}/.exec(text1)![0], code: "<svg>2</svg>" } });
      const text2 = (r2.content as { text: string }[])[0].text;
      cb.emit({ type: "tool_result", tool_use_id: "sub-wrap", content: text2, is_error: false });

      // 3. サブエージェント内での入力検証失敗
      cb.emit({ type: "tool_use", id: "sub-err", name: "call_mcp_tool", input: { name: "show_visual" }, parent: "agent-2" });
      const r3 = await client.callTool({ name: "show_visual", arguments: { lead: " ", kind: "svg", code: "<svg/>" } });
      const text3 = (r3.content as { text: string }[])[0].text;
      cb.emit({ type: "tool_result", tool_use_id: "sub-err", content: text3, is_error: true, parent: "agent-2" });

      // 4. メインエージェントの呼び出し（parent なし → setParent は呼ばれない）
      cb.emit({ type: "tool_use", id: "main-call", name: AI_SHOW_VISUAL_TOOL, input: {} });
      const r4 = await client.callTool({ name: "show_visual", arguments: { lead: "メイン図", kind: "mermaid", code: "flowchart TD\nA-->B" } });
      cb.emit({ type: "tool_result", tool_use_id: "main-call", content: (r4.content as { text: string }[])[0].text, is_error: false });

      seenCall = true;
    } finally {
      await client.close();
    }
    return { status: "completed", sessionId: "s", turns: 1 };
  });

  let core!: ReturnType<typeof setupCore>;
  const lazyTurnParts: TurnContributor = {
    name: "visuals",
    order: 40,
    contribute: (ctx) => visualTurnParts(core.store).contribute(ctx),
    afterTurn: async (end) => {
      await visualTurnParts(core.store).afterTurn?.(end);
    },
  };
  core = setupCore(provider, {
    toolHost: host,
    contributors: [lazyTurnParts],
    aiTools: () => [visualToolGroup(core.store)],
  });

  const busEvents: BusEvent[] = [];
  core.bus.subscribe((e) => busEvents.push(e));
  let revisionCalls = 0;
  core.store.logRevisions.subscribe(() => revisionCalls++);

  const chat = await core.runner.start({ projectId: core.project.id, prompt: "図を描いて" });

  await until(() => seenCall && core.store.chats.get(chat.id)?.status === "completed");

  const visuals = core.store.events.list(chat.id).filter((e) => e.type === "visual");
  assert.equal(visuals.length, 4);
  assert.equal(visuals[0].data.parent, "agent-1");
  assert.equal(visuals[1].data.parent, "agent-2");
  assert.equal(visuals[2].data.parent, "agent-2");
  assert.equal(visuals[3].data.parent, undefined);

  // setParent により logRevisions が 3 回呼ばれ、SSE（bus）にも parent 付きの同一 ID イベントが再配信された
  assert.equal(revisionCalls, 3);
  const patchedIds = busEvents
    .filter((e): e is Extract<BusEvent, { type: "chat_event" }> => e.type === "chat_event" && e.event.type === "visual" && e.event.data.parent !== undefined)
    .map((e) => e.event.id);
  assert.deepEqual(patchedIds, [visuals[0].id, visuals[1].id, visuals[2].id]);
});

test("MCP: zod の入力検証失敗も onInvalidInput で捕捉し、show_visual のエラーを巨大 code 切り詰め付きで記録する", async () => {
  const { app, mcpTools, store, project } = setupServer({ features: ["chat", "visuals"] });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "MCP検証", status: "running" });
  const registry = new AiToolRegistry([visualToolGroup(store)]);
  const servers = registry.serversFor({
    chatId: chat.id,
    projectId: project.id,
    provider: "claude",
    workdir: project.repo_path,
    signal: new AbortController().signal,
    ask: async () => ({ action: "deny", message: null }),
    perTurn: <T>(_k: string, init: () => T) => init(),
  });
  const session = mcpTools.open(servers);
  const endpoint = session.endpoints[0];
  const transport = new StreamableHTTPClientTransport(new URL(endpoint.url), {
    requestInit: { headers: endpoint.headers },
    fetch: async (url, init) => app.request(String(url), init as RequestInit),
  });
  const client = new Client({ name: "test", version: "0" });
  await client.connect(transport);

  try {
    const emptyLead = await client.callTool({ name: "show_visual", arguments: { lead: "   ", kind: "svg", code: "<svg/>", title: "空前文" } });
    assert.equal(emptyLead.isError, true);
    assert.match((emptyLead.content as { text: string }[])[0].text, /lead が空です/);

    const oversized = await client.callTool({ name: "show_visual", arguments: { lead: "図です", kind: "png", code: "x".repeat(200_005) } });
    assert.equal(oversized.isError, true);

    const oversizedCode = await client.callTool({ name: "show_visual", arguments: { lead: "図です", kind: "svg", code: "y".repeat(200_005) } });
    assert.equal(oversizedCode.isError, true);
    assert.match((oversizedCode.content as { text: string }[])[0].text, /code が長すぎます/);

    const guide = await client.callTool({ name: "visual_guide", arguments: { topics: ["diagram"] } });
    assert.notEqual(guide.isError, true);

    const errors = store.events.list(chat.id).filter((e) => e.type === "visual" && e.data.action === "error");
    assert.equal(errors.length, 3);
    const savedLong = errors[2];
    assert.ok(savedLong.type === "visual" && savedLong.data.action === "error");
    assert.equal(savedLong.data.code?.length, VISUAL_ERROR_CODE_MAX);
    assert.equal(savedLong.data.code_truncated, true);
  } finally {
    await client.close();
    session.close();
  }
});

test("並列の同一エラー交差時に先着 tool_result で誤った parent を確定せず、非図ツールの tool_result では照合読込を走らせない", async () => {
  const host = new McpToolHost(() => "http://127.0.0.1:1");
  let bindingQueries = 0;
  let seen = false;
  let core!: ReturnType<typeof setupCore>;
  const provider = new ScriptedProvider(async (params, cb) => {
    const endpoint = params.tools?.find((t) => t.name === "kickoff_chat");
    assert.ok(endpoint);
    const transport = new StreamableHTTPClientTransport(new URL(endpoint.url), {
      requestInit: { headers: endpoint.headers },
      fetch: async (url, init) => host.handle(endpoint.name, new Request(String(url), init)),
    });
    const client = new Client({ name: "test", version: "0" });
    await client.connect(transport);
    try {
      const chatId = core.store.chats.list({ projectId: core.project.id })[0].id;
      // 未紐づけ（位置不明）のエラーを 1 件残した状態で、非図ツール（Bash）を連続実行しても軽量照合クエリを走らせない
      await client.callTool({ name: "show_visual", arguments: { lead: " ", kind: "svg", code: "<svg/>" } });
      const queriesBeforeBash = bindingQueries;
      cb.emit({ type: "tool_use", id: "bash-1", name: "Bash", input: { command: "echo hi" } });
      cb.emit({ type: "tool_result", tool_use_id: "bash-1", content: "hi", is_error: false });
      assert.equal(bindingQueries, queriesBeforeBash);

      // 引数なしの未知ラッパー（call_mcp_tool）同士で同一エラー並列中: 先着 result 時点で他方が未完了なら確定を保留する
      cb.emit({ type: "tool_use", id: "wrap-sub", name: "call_mcp_tool", input: {}, parent: "agent-8" });
      cb.emit({ type: "tool_use", id: "wrap-main", name: "call_mcp_tool", input: {} });
      const rWrapMain = await client.callTool({ name: "show_visual", arguments: { lead: " ", kind: "svg", code: "<svg>WM</svg>" } });
      const errWrapMain = core.store.events.list(chatId).filter((e) => e.type === "visual" && e.data.action === "error").at(-1)!;
      const rWrapSub = await client.callTool({ name: "show_visual", arguments: { lead: " ", kind: "svg", code: "<svg>WS</svg>" } });
      const errWrapSub = core.store.events.list(chatId).filter((e) => e.type === "visual" && e.data.action === "error").at(-1)!;
      cb.emit({ type: "tool_result", tool_use_id: "wrap-sub", content: (rWrapSub.content as { text: string }[])[0].text, is_error: true, parent: "agent-8" });
      assert.equal((core.store.events.get(errWrapMain.id) as { data: { parent?: string } }).data.parent, undefined);
      cb.emit({ type: "tool_result", tool_use_id: "wrap-main", content: (rWrapMain.content as { text: string }[])[0].text, is_error: true });
      assert.ok(errWrapSub.id > errWrapMain.id);

      // サブエージェントとメインが同一エラー文言・異なる title で並列失敗し、メイン側が先に保存されサブ側 tool_result が先着する
      cb.emit({ type: "tool_use", id: "sub-p", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", title: "サブ題", lead: " " }, parent: "agent-9" });
      cb.emit({ type: "tool_use", id: "main-p", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", title: "メイン題", lead: " " } });
      const resMain = await client.callTool({ name: "show_visual", arguments: { lead: " ", kind: "svg", code: "<svg>M</svg>", title: "メイン題" } });
      const errMain = core.store.events.list(chatId).filter((e) => e.type === "visual" && e.data.action === "error").at(-1)!;
      const resSub = await client.callTool({ name: "show_visual", arguments: { lead: " ", kind: "svg", code: "<svg>S</svg>", title: "サブ題" } });
      const errSub = core.store.events.list(chatId).filter((e) => e.type === "visual" && e.data.action === "error").at(-1)!;

      cb.emit({ type: "tool_result", tool_use_id: "sub-p", content: (resSub.content as { text: string }[])[0].text, is_error: true, parent: "agent-9" });
      cb.emit({ type: "tool_result", tool_use_id: "main-p", content: (resMain.content as { text: string }[])[0].text, is_error: true });

      assert.equal((core.store.events.get(errMain.id) as { data: { parent?: string } }).data.parent, undefined);
      assert.equal((core.store.events.get(errSub.id) as { data: { parent?: string } }).data.parent, "agent-9");
      seen = true;
    } finally {
      await client.close();
    }
    return { status: "completed", sessionId: "s", turns: 1 };
  });

  const lazyTurnParts: TurnContributor = {
    name: "visuals",
    order: 40,
    contribute: (ctx) => visualTurnParts(core.store).contribute(ctx),
    afterTurn: async (end) => {
      await visualTurnParts(core.store).afterTurn?.(end);
    },
  };
  core = setupCore(provider, {
    toolHost: host,
    contributors: [lazyTurnParts],
    aiTools: () => [visualToolGroup(core.store)],
  });
  const origBinding = core.store.events.turnVisualBindingEvents.bind(core.store.events);
  core.store.events.turnVisualBindingEvents = (chatId, afterId) => {
    bindingQueries++;
    return origBinding(chatId, afterId);
  };

  const chat = await core.runner.start({ projectId: core.project.id, prompt: "並列テスト" });
  await until(() => seen && core.store.chats.get(chat.id)?.status === "completed");
});
