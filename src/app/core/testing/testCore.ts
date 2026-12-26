// コアのテストの組み立て: 本物と同じ assembleCore を偽物（testEnv.ts）で通す createTestCore（API のテスト）と、
// 実行の受付（Runner）だけを組む setupCore（実行のテスト）。どちらもメモリの DB とプロジェクト 1 つ。テストからだけ使う
import fs from "node:fs";
import path from "node:path";
import { vi } from "vitest";
import type { AgentEvent } from "@shared/ai/turnEvents";
import { makeEvent } from "@shared/chat/testing";
import { collectVisuals } from "@shared/visuals/aiVisual";
import type { ApprovalDecision } from "@shared/chat/approvalTypes";
import type { Project } from "@shared/projects/types";
import { systemClock, type Clock } from "@/foundation/core/clock";
import { BrowserLogin } from "@/foundation/core/http/auth";
import { createKernel, type Kernel } from "@/foundation/core/kernel";
import type { HostPlatform } from "@/foundation/core/platform/types";
import { appOf, stopFeatures } from "@/foundation/core/serve";
import { afterTest } from "@/foundation/core/testing/afterTest";
import { callTool, toolNames } from "@/foundation/core/testing/toolCalls";
import type { McpToolHost } from "@/foundation/core/aiTools/host";
import type { ToolServer } from "@/foundation/core/aiTools/tool";
import type { Bus } from "@/foundation/core/bus";
import type { FeatureName } from "@/foundation/core/feature";
import { tempDir } from "@/foundation/core/testing/tempDir";
import type { FolderMoveRun } from "@/features/folderMove/core/index";
import type { AgentProvider, GuardMaterials, ToolGateFactory } from "@/features/ai/core/providers/types";
import { ApprovalCenter } from "@/features/chat/core/approvals";
import { chatDeltaStage } from "@/features/chat/core/deltaStage";
import { createChatRunner } from "@/features/chat/core/run/runner";
import type { RunnerDeps } from "@/features/chat/core/run/runnerTypes";
import { chatAttachmentsOf } from "@/features/attachments/core/index";
import { UploadStore } from "@/features/attachments/core/uploads";
import type { SecretCipher } from "@/features/database/core/secrets";
import { assembleCore } from "@/app/core/assemble";
import { toolGateFactory } from "@/features/guard/core/gate";
import { diagnosticToolGroup, guardTurnParts, type GuardTurnDeps } from "@/features/guard/core/index";
import { chatDetachPort } from "@/features/childChats/core/index";
import { compactTurnParts } from "@/features/compact/core/index";
import { providerHandoffPortOf, providerHandoffTurnParts, providerSwitchPort } from "@/features/providerSwitch/core/index";
import { MIGRATIONS } from "@/app/core/migrations";
import { ALL_SETTINGS } from "@/app/shared/settings";
import { offlineUsage, sameProvider, testEnv, testFakes, testPlatform, type TestEnvOptions, type TestFakes } from "./testEnv";
import { openTestStores, withFeatureStores, type TestStores } from "./testStore";
import { MEMORY_DB } from "@/foundation/core/testing/memoryDb";
import { testClient } from "@/foundation/core/testing/testClient";
import { ALL_CONTRACTS } from "./contracts";

export { until } from "@/foundation/core/testing/until";

/** API のテストの本体のトークン */
export const TOKEN = "t".repeat(32);
export const AUTH = { authorization: `Bearer ${TOKEN}` };

/**
 * 組み立てる前に、前回の起動で残ったデータを入れる（起動したときの再開の確かめを試す）。
 * そのあとは本物の起動と同じく、作業中のまま残ったチャットを中断にして再開の確かめに渡す
 */
export type BeforeStart = (store: TestStores, project: Project) => unknown;

/** メモリの DB（dbFile を渡せばそのファイル）の土台と、一時フォルダの中のプロジェクト（隣に作るワークツリーの <repo>-worktrees/ も、テストのあとに一緒に消える） */
function testKernel(dataDir: string, platform: HostPlatform, dirs: { staticDir?: string; drawioEditorDir?: string }, dbFile = MEMORY_DB, clock?: Clock): { k: Kernel; store: TestStores; project: Project } {
  const k = createKernel({ dataDir, port: 0, platform, ...dirs, dbFile, migrations: MIGRATIONS, settings: ALL_SETTINGS, clock });
  // 組み立てる前（前回のデータを入れる・実行だけのテスト）の店。土台の設定・秘密の値は Kernel のもの
  const store = openTestStores(k.db, (e) => k.bus.publish(e), { databaseId: k.paths.databaseId, settings: k.settings, secrets: k.secrets });
  const repo = path.join(tempDir(), "repo");
  fs.mkdirSync(repo);
  return { k, store, project: store.projects.create({ name: "p", repo_path: repo, provider: "claude" }) };
}

/** 組み立てた機能の API を値で、組み立てていない機能の API は読むと何を足すかを言って落ちる getter で並べる（広げても読まない） */
function featureParts<T extends Record<string, unknown>>(built: (name: FeatureName) => boolean, table: { [K in keyof T]: [FeatureName, () => T[K]] }): T {
  const out = {} as T;
  for (const key of Object.keys(table) as (keyof T & string)[]) {
    const [name, get] = table[key];
    if (built(name)) out[key] = get();
    else
      Object.defineProperty(out, key, {
        enumerable: false,
        get: () => {
          throw new Error(`${key} は機能 ${name} の API（createTestCore の features に "${name}" を足す）`);
        },
      });
  }
  return out;
}

/**
 * 偽物で機能を組み立てた API のアプリ（待ち受けない。見張りは ports だけ動かし、テストが終わったら機能を止める）。
 * features を渡すと、その機能と作るのに要る下の機能だけを組み立てる（省けば全部。機能をまたぐ筋書きと網だけ）。
 * 起動し直しを試すときは、同じ dbFile（保存先のファイルも見るなら dataDir も）と fakes を渡してもう一度組み立てる（プロジェクトは組み立てるたびに 1 つ足す）
 */
export function createTestCore(opts: { features?: readonly FeatureName[]; staticDir?: string; drawioEditorDir?: string; beforeStart?: BeforeStart; dbFile?: string; dataDir?: string; fakes?: TestFakes; clock?: Clock; folderMove?: FolderMoveRun } & Omit<TestEnvOptions, "secretCipher"> & { secretCipher?: SecretCipher } = {}) {
  const dataDir = opts.dataDir ?? tempDir();
  const fakes = opts.fakes ?? testFakes(dataDir);
  const { k, store, project } = testKernel(dataDir, testPlatform(fakes), { staticDir: opts.staticDir, drawioEditorDir: opts.drawioEditorDir }, opts.dbFile, opts.clock);
  opts.beforeStart?.(store, project);
  const assembled = assembleCore(k, testEnv(fakes, { secretCipher: opts.secretCipher, claudeSdk: opts.claudeSdk, provider: opts.provider, chat: opts.chat, recoveredReason: opts.recoveredReason }), { relay: null, folderMove: opts.folderMove }, opts.features);
  const browserLogin = new BrowserLogin();
  const { app, routes } = appOf(k, assembled, { token: TOKEN, browserLogin });
  // 止めるのは 1 回だけ（テストの途中で止めて確かめたあと、テストの終わりにもう一度呼ばれる）
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= stopFeatures(k, assembled.features));
  afterTest(close);
  // 見張りのうちポートを使っているプロセスだけは始める（実行が終わったときの見張りを確かめる。ほかは start しない）
  assembled.features.find((f) => f.name === "ports")?.start?.();
  /** トークン付きで API を呼び、JSON の応答を返す */
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(url, {
      method,
      headers: body === undefined ? AUTH : { ...AUTH, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined };
  };
  /** 取り決めどおりに呼ぶ関数（呼び出し(キー, { params, query, body })。取り決めにない・わざと形を違えた呼び出しは call） */
  const api = testClient({ call }, ALL_CONTRACTS);
  const built = (name: FeatureName) => assembled.features.some((f) => f.name === name);
  const { apis } = assembled;
  // 機能の API を、組み立てを分ける前と同じ名前で返す（API のテストを書き換えない）
  const parts = featureParts(built, {
    runner: ["chat", () => apis.chat.runner],
    approvals: ["chat", () => apis.chat.approvals],
    moveBases: ["chat", () => apis.chat.moveBases],
    requireTaskOf: ["chat", () => apis.chat.requireTaskOf],
    streamingText: ["chat", () => apis.chat.streamingText],
    mcpTools: ["chat", () => apis.chat.mcpTools],
    chatRemover: ["chat", () => apis.chat.chatRemover],
    fileSnapshots: ["chat", () => apis.chat.fileSnapshots],
    sessionsElsewhere: ["chat", () => apis.chat.sessionsElsewhere],
    providers: ["ai", () => apis.ai.providers],
    uploads: ["attachments", () => apis.uploads],
    userViews: ["userView", () => apis.userViews],
    docker: ["docker", () => apis.docker],
    worktreeEnvs: ["worktrees", () => apis.worktrees.envs],
    worktreeFinisher: ["worktrees", () => apis.worktrees.aiFinish],
    worktreeCleanups: ["worktrees", () => apis.worktrees.cleanups],
    worktreeRemoval: ["worktrees", () => apis.worktrees.removal],
    prWatch: ["github", () => apis.github.prWatch],
    notes: ["notes", () => apis.notes],
    workplaceMover: ["workplaceMove", () => apis.workplaceMove],
    tasksApi: ["tasks", () => apis.tasks],
    terminals: ["terminal", () => assembled.terminals],
    notifications: ["notifications", () => apis.notifications],
    trashBin: ["trash", () => apis.trash],
    pairing: ["devices", () => apis.devices.pairing],
  });
  // 組み立てたあとの店は chat の束（記録を変えた知らせ logRevisions を実行と同じものにする）。chat を組み立てないときは組み立てる前の店
  const featureStore = built("chat") ? withFeatureStores(apis.chat.store, { databaseId: k.paths.databaseId, secrets: k.secrets }, (e) => k.bus.publish(e)) : store;
  /** 機能の起動したときの仕事を流す（組み立てただけでは start しないので、起動したときの動きを確かめるテストが呼ぶ。止めるのはテストの終わりの close） */
  const startFeature = (name: FeatureName): void => assembled.features.find((f) => f.name === name)?.start?.();
  return Object.assign(parts, { ...fakes, store: featureStore, bus: k.bus, k, app, routes, project, call, api, browserLogin, close, startFeature, assembled, codexCalls: () => fakes.counts.codex });
}

/**
 * Runner に渡す値のうち、ここで組み立てないもの（添付の置き場所・再開の時計など）と、本物と同じく登録する守りの contributor に渡すもの
 * （Bash の砂場・砂場の診断・門の作り方）
 */
type RunnerOptions = Omit<RunnerDeps, "store" | "approvals" | "providers" | "usage" | "bus"> &
  Partial<Pick<GuardTurnDeps, "bashSandbox" | "toolGate">> & { sandboxDiagnostics?: GuardTurnDeps["diagnostics"]; uploads?: UploadStore };

/** テストの添付の置き場（一時フォルダ。dir を渡せばそこ） */
export const testUploads = (dir = tempDir()) => new UploadStore(dir);

/** 偽のプロバイダー（どのプロバイダーとして呼ばれても同じもの）で、実行の受付だけを組み立てる */
export function setupCore<P extends AgentProvider>(provider: P, runnerOptions: RunnerOptions = {}, beforeStart?: (store: TestStores, project: Project) => number[]) {
  const { k, store, project } = testKernel(tempDir(), { appDataRoot: tempDir() } as HostPlatform, {});
  const { bus } = k;
  const deltas = chatDeltaStage(systemClock);
  bus.use(deltas);
  const approvals = new ApprovalCenter(bus);
  const providers = sameProvider(provider);
  const interrupted = beforeStart?.(store, project);
  // 足す関数のない偽のプロバイダーで「いま」を送るテストを待たせない
  const usage = offlineUsage();
  // 守りの門は本物と同じく guard が作る（自分を守る守りはテストでは付けない）。門の材料は実行ごとに覚える（gateMaterials）
  const gateMaterials: GuardMaterials[] = [];
  const { bashSandbox, sandboxDiagnostics: diagnostics, toolGate: givenGate, contributors: given = [], aiTools: givenTools, uploads, ...rest } = runnerOptions;
  const factory = givenGate ?? toolGateFactory(undefined, []);
  const toolGate: ToolGateFactory = (m, cb, signal) => (gateMaterials.push(m), factory(m, cb, signal));
  // 本物の組み立てと同じく、守り・圧縮・AI の切り替えが実行に足すものと、砂場の診断のツールを登録する（ほかの上の機能はテストごとに contributors・aiTools で足す）
  const contributors = [
    guardTurnParts({ toolGate, bashSandbox, diagnostics, deleteGuard: rest.trashCommand !== undefined, providers, projects: () => store.projects.list(), pendingRestrictionChange: (chatId) => store.events.pendingRestrictionChange(chatId) }),
    compactTurnParts(store),
    providerHandoffTurnParts({ store, uploads }),
    ...given,
  ];
  // 添付の置き場を渡したら、本物と同じく送る文に添付のパスを書き添える関数も作る
  const attachments = uploads ? chatAttachmentsOf(uploads) : undefined;
  const runner = createChatRunner({ store, approvals, providers, usage, bus, providerHandoff: providerHandoffPortOf(store), ...(interrupted ? { interrupted } : {}), ...(attachments ? { attachments } : {}), ...rest, contributors, aiTools: () => [diagnosticToolGroup, ...(givenTools?.() ?? [])] });
  // 子チャットを親から外す関数と、AI の切り替えの準備（添付の置き場があるとき）も本物と同じく登録する
  const detach = chatDetachPort(store, (chatId) => runner.occupiedBy(chatId));
  runner.provide({ detach, ...(uploads ? { providerSwitch: providerSwitchPort(store, uploads) } : {}) });
  return { bus, deltas, store, approvals, providers, usage, runner, provider, project, gateMaterials, detach };
}

/** 実行の承認に返す答え（聞いたカードの入力から決める） */
type Decide = (input: Record<string, unknown>) => ApprovalDecision | Promise<ApprovalDecision>;

/** 見張っている host ごとの見張り（同じテストで 2 回呼んでも 1 つ） */
const watches = new WeakMap<object, ReturnType<typeof startWatch>>();

function startWatch(core: { bus: Bus; approvals: ApprovalCenter }, host: Pick<McpToolHost, "open">) {
  const open = vi.spyOn(host, "open");
  const asked: Record<string, unknown>[] = [];
  let decide: Decide = () => ({ action: "allow" });
  afterTest(
    core.bus.subscribe((event) => {
      if (event.type !== "approval") return;
      asked.push(event.approval.input);
      void Promise.resolve(decide(event.approval.input)).then((decision) => core.approvals.resolve(event.approval.id, decision));
    }),
  );
  const lastTools = (): ToolServer[] => open.mock.calls.at(-1)?.[0] ?? [];
  return {
    /** ツールが聞いたカードの入力（順に） */
    asked,
    /** これからの承認の答え（既定は許可） */
    answer: (fn: Decide) => void (decide = fn),
    /** 最後の実行に渡したツール */
    lastTools,
    names: (servers = lastTools()) => toolNames(servers),
    /** ツールを名前で呼ぶ（servers を省けば最後の実行のツール。失敗の結果は理由の文で投げる） */
    call: (name: string, args: Record<string, unknown> = {}, servers = lastTools()) => callTool(servers, name, args),
  };
}

/** 実行に渡した AI の操作ツールを覚えて名前で呼ぶ（host.open を見張る）。ツールが利用者に聞くカードには answer の答えを返す */
export function watchTools(core: { bus: Bus; approvals: ApprovalCenter }, host: Pick<McpToolHost, "open">) {
  const watch = watches.get(host) ?? startWatch(core, host);
  watches.set(host, watch);
  return watch;
}

/** プロバイダーのツール記録を、図を組み立てる側と同じ形で読む */
export function collectAgentVisuals(events: readonly AgentEvent[]) {
  return collectVisuals(events
    .filter((event) => event.type === "tool_use" || event.type === "tool_result")
    .map(({ type, ...data }, index) => makeEvent(index + 1, type, data)));
}
