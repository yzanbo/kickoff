// AI に見せるツールの記録: 実行に渡す MCP サーバーごとの名前・使い方・聞かずに使わせる一覧と、ツールの名前・説明・入力の形・注釈。
// ツールを足す・変えるときは、記録（__snapshots__/mcp-tools.<場合>.json）の更新をコミットに含める
import { test } from "vitest";
import type { BrowserControl } from "@shared/browser/control";
import type { ChatRemover } from "@/features/chat/core/tools/aiChatRemove";
import type { DatabaseService } from "@/features/database/core/service";
import type { ProviderTurnParams } from "@/features/ai/core/providers/types";
import { browserToolGroup } from "@/features/browser/core/index";
import { dbToolGroup, openSqlToolGroup } from "@/features/database/core/tools";
import { createAiConnections } from "@/features/database/core/aiConnections";
import { terminalToolGroup } from "@/features/terminal/core/tools";
import { notifyToolGroup } from "@/features/notifications/core/tools";
import { diagnosticToolGroup } from "@/features/guard/core/index";
import { moveNoteToolGroup, openNoteToolGroup, projectNoteDirToolGroup } from "@/features/notes/core/tools";
import { writeProjectNoteToolGroup } from "@/features/notes/core/projectNoteWrite";
import { openFileToolGroup } from "@/features/files/core/tools";
import { openAiConfigToolGroup } from "@/features/aiConfig/core/tools";
import { gitOpenToolGroup } from "@/features/git/core/tools";
import { snippetToolGroup } from "@/features/snippets/core/tools";
import { taskToolGroup } from "@/features/tasks/core/tools";
import type { BusEvent } from "@shared/foundation/contract";
import type { Project } from "@shared/projects/types";
import { usageToolGroup } from "@/features/ai/core/tools";
import { createChatToolGroup } from "@/features/childChats/core/tools";
import { worktreeToolGroup } from "@/features/worktrees/core/tools";
import { workplaceToolGroup } from "@/features/workplaceMove/core/tools";
import type { AiToolGroup } from "@/foundation/core/aiTools/tool";
import type { TerminalControl } from "@/features/terminal/core/control";
import { UserViewRegistry } from "@/features/userView/core/registry";
import { userViewToolGroup } from "@/features/userView/core/tools";
import { visualToolGroup } from "@/features/visuals/core/tools";
import { createPalette } from "@/features/palette/core/index";
import { paletteChats } from "@/features/chat/core/tools/paletteChats";
import { trashAiItems } from "@/features/projects/core/paletteItems";
import { branchAiItems } from "@/features/git/core/paletteItems";
import { dockerAiItems } from "@/features/docker/core/paletteItems";
import { ciRunAiItems, githubItemAiItems } from "@/features/github/core/paletteItems";
import { taskAiItems } from "@/features/tasks/core/paletteItems";
import { dbAiItems } from "@/features/database/core/paletteItems";
import { PALETTE_NAMES } from "@/app/shared/paletteNames";
import type { AiWorktreeFinish } from "@/features/worktrees/core/index";
import { ScriptedProvider } from "@/features/ai/core/testing";
import { connectToolHost } from "@/foundation/core/testing/mcpClient";
import { maskVolatile, matchRecord } from "@/foundation/core/testing/record";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { setupCore, until } from "@/app/core/testing/testCore";
import { McpToolHost } from "@/foundation/core/aiTools/host";

/** 1 つの MCP サーバーで AI に見せるもの */
interface ListedServer {
  server: string;
  autoAllow: string[];
  instructions: string | null;
  tools: unknown[];
}

type Core = ReturnType<typeof setupCore<ScriptedProvider>>;
type RunnerOptions = Parameters<typeof setupCore>[1];

/** 一覧を取るだけで中身は呼ばない偽物（呼ばれたら落とす） */
function unused<T extends object>(name: string): T {
  return new Proxy({} as T, {
    get: (_target, key) => () => {
      throw new Error(`${name}.${String(key)} は呼ばない`);
    },
  });
}

/** 内蔵ターミナル（タブなし） */
const terminals: TerminalControl = { list: () => [], tail: async () => null };

/** 実行に渡された MCP サーバーごとにつなぎ、AI に見せるものを読む */
async function describeTools(host: McpToolHost, endpoints: NonNullable<ProviderTurnParams["tools"]>): Promise<ListedServer[]> {
  const servers: ListedServer[] = [];
  for (const endpoint of endpoints) {
    const client = await connectToolHost(host, endpoint);
    try {
      const { tools } = await client.listTools();
      servers.push({
        server: endpoint.name,
        autoAllow: endpoint.autoAllow,
        instructions: client.getInstructions() ?? null,
        tools: tools.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })),
      });
    } finally {
      await client.close();
    }
  }
  return servers;
}

/**
 * 本物の起動（startCore）と同じく、どのチャットにも出すツールの中身（ターミナル・利用者が見ているもの・砂場の診断（guard の組）・ワークツリーの後始末・
 * チャットの削除・使用枠・チャットを作る・作業場所を移す・図・通知・タスクの組）を渡して組み立て、send で送った実行で AI に見せたものを返す（ブラウザ・DB は場合ごとに options と groups で足す）
 */
async function toolsSeenBy(send: (core: Core) => Promise<number>, options: RunnerOptions = {}, groups: (core: Core) => AiToolGroup[] = () => []): Promise<ListedServer[]> {
  const host = new McpToolHost(() => "http://127.0.0.1:1");
  const seen: ListedServer[][] = [];
  const provider = new ScriptedProvider(async (params) => {
    seen.push(await describeTools(host, params.tools ?? []));
    return { status: "completed", sessionId: "s", turns: 1 };
  });
  const core = setupCore(provider, {
    toolHost: host,
    sandboxDiagnostics: { processes: async () => [], denials: async () => [] },
    ...options,
  });
  const finisher = unused<AiWorktreeFinish>("worktreeFinisher");
  const { store, runner } = core;
  const noteTools = { store, dirOf: unused<Parameters<typeof openNoteToolGroup>[0]["dirOf"]>("dirOf"), transfer: unused<Parameters<typeof openNoteToolGroup>[0]["transfer"]>("transfer"), common: { project: () => null, unavailable: () => null }, publish: (e: BusEvent) => core.bus.publish(e), hiddenDirs: () => [], relocation: unused<Parameters<typeof openNoteToolGroup>[0]["relocation"]>("relocation"), writeHold: () => null };
  core.runner.provide({
    chatRemover: unused<ChatRemover>("chatRemover"),
    aiTools: () => [
      diagnosticToolGroup,
      openNoteToolGroup(noteTools),
      projectNoteDirToolGroup(noteTools),
      moveNoteToolGroup(noteTools),
      writeProjectNoteToolGroup({ ...noteTools, notes: unused("notes") }),
      openFileToolGroup({ store, publish: (e) => core.bus.publish(e) }),
      openAiConfigToolGroup({ store, service: unused("aiConfig"), publish: (e) => core.bus.publish(e) }),
      gitOpenToolGroup({ store, publish: (e) => core.bus.publish(e) }),
      snippetToolGroup({ chatOf: (id) => store.chats.get(id), projects: () => store.projects.list(), projectGroups: () => [], publish: (e) => core.bus.publish(e) }),
      taskToolGroup({ store, service: unused("service"), structure: unused("structure"), edits: unused("edits"), proposals: unused("proposals"), chats: unused("chats"), views: unused("views"), github: unused("github"), turnNotes: unused("turnNotes"), implWorkplace: unused("implWorkplace"), heldReason: () => null }),
      openSqlToolGroup({ store, databases: createAiConnections((id) => store.dbConnections.list(id)), publish: (e) => core.bus.publish(e) }),
      terminalToolGroup({ store, terminals }),
      usageToolGroup(core.usage),
      createChatToolGroup({ store, startChat: unused("startChat"), workplace: unused("workplace"), chainOf: unused("chainOf") }),
      worktreeToolGroup(finisher),
      workplaceToolGroup({ store, reservations: unused("reservations"), isBusy: (id) => runner.isBusy(id), terminals: () => null, now: () => 0 }),
      visualToolGroup(store),
      userViewToolGroup({ store, userViews: new UserViewRegistry() }),
      notifyToolGroup({ store: () => core.store, publish: (e) => core.bus.publish(e) }),
      paletteGroup(core),
      ...groups(core),
    ],
  });
  const chatId = await send(core);
  await until(() => seen.length === 1 && core.store.chats.get(chatId)?.status === "completed");
  return seen[0];
}

/** Kickoff の中を探して開くツールの組（組み立てと同じ持ち主を登録する。一覧を出すだけなので、持ち主の中身は呼ばない） */
function paletteGroup(core: Core): AiToolGroup {
  const palette = createPalette<Project>({ names: PALETTE_NAMES });
  palette.api.provideChats(paletteChats(core.store, (e) => core.bus.publish(e)));
  const items = [trashAiItems(unused("trash")), branchAiItems(), dockerAiItems(unused("docker")), githubItemAiItems(unused("github")), ciRunAiItems(unused("ci")), taskAiItems(unused("tasks")), dbAiItems(unused("database"))];
  for (const i of items) palette.api.addAiItems(i);
  const [group] = palette.aiTools ?? [];
  if (!group) throw new Error("palette がツールの組を出していない");
  return group;
}

/** ふつうのチャットを始める */
const startPlain = async ({ runner, project }: Core) => (await runner.start({ projectId: project.id, prompt: "x" })).id;

/** 終わったチャットを店に作る（aiGeneration は AI が作った世代） */
function storedChat({ store, project }: Core, input: { title: string; parent?: number; aiGeneration?: number; notePath?: string }) {
  return store.chats.create({
    project_id: project.id,
    provider: "claude",
    title: input.title,
    status: "completed",
    parent_chat_id: input.parent ?? null,
    ai_generation: input.aiGeneration,
    note_path: input.notePath ?? null,
  }).id;
}

/** 店に作ったチャットに続きを送る */
async function sendTo(core: Core, input: Parameters<typeof storedChat>[1]) {
  const id = storedChat(core, input);
  await core.runner.message(id, { text: "x" });
  return id;
}

/** 記録の場合と、その実行の作り方 */
const CASES: Record<string, () => Promise<ListedServer[]>> = {
  plain: () => toolsSeenBy(startPlain),
  // AI が作った子（1 世代目。まだチャットを作れる）
  child: () => toolsSeenBy((core) => sendTo(core, { title: "子", parent: storedChat(core, { title: "親" }), aiGeneration: 1 })),
  // AI が作った孫（世代の上限。チャットを作るツールがなくなる）
  grandchild: () =>
    toolsSeenBy((core) => {
      const child = storedChat(core, { title: "子", parent: storedChat(core, { title: "親" }), aiGeneration: 1 });
      return sendTo(core, { title: "孫", parent: child, aiGeneration: 2 });
    }),
  note: () => toolsSeenBy((core) => sendTo(core, { title: "ノート", notePath: "a.md" })),
  // 共通のチャット（ほかのプロジェクトを読む使い方と、ノートの場所のツールが出る）
  common: () =>
    toolsSeenBy(async ({ store, runner }) => {
      const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
      return (await runner.start({ projectId: common.id, prompt: "x" })).id;
    }),
  createOff: () =>
    toolsSeenBy(async (core) => {
      core.store.settings.update({ ai_create_chat: "off" });
      return startPlain(core);
    }),
  browser: () => {
    const browser = unused<BrowserControl>("browser");
    return toolsSeenBy(startPlain, {}, () => [browserToolGroup(browser)]);
  },
  // AI に見せる SQLite の接続が 1 つあるプロジェクト
  database: () =>
    toolsSeenBy(
      async (core) => {
        core.store.dbConnections.create(core.project.id, {
          name: "ローカルの DB",
          engine: "sqlite",
          environment: "local",
          host: null,
          port: null,
          database: null,
          username: null,
          file_path: "app.db",
          ssl: null,
          read_only: false,
          ai_access: "allow",
        });
        return startPlain(core);
      },
      {},
      // DB のツールを出すかは database の店の接続で決める（ツールの中身は呼ばない）
      (core) => {
        const databases = createAiConnections((id) => core.store.dbConnections.list(id)) as unknown as DatabaseService;
        return [dbToolGroup(databases, core.store)];
      },
    ),
};

for (const [name, seen] of Object.entries(CASES)) {
  test(`AI に見せるツールの記録: ${name}`, async () => {
    await matchRecord(`__snapshots__/mcp-tools.${name}.json`, maskVolatile(await seen()));
  });
}
