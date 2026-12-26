// AI のつなぎ込みの機能のコアの入口（ほかの機能はここだけを読む）
export { askSummary, askTitle, canAsk } from "./ask";
export type { AgentProvider, ApprovalRequest, AskOptions, CommandsScope, GateAsk, GateCall, GateOutcome, GuardMaterials, PreCompactRequest, ProjectMcpRef, ProviderCallbacks, ProviderTurnParams, ProviderTurnResult, SandboxPlan, StoreGuard, ToolGate, ToolGateFactory, TurnImage } from "./providers/types";
export { askApproval, declinedNote, isAllowed, modeVerdict, permissionOnlyGate, wordsOf } from "./permissionMode";
export { SessionMissingError } from "./providers/sessionMissing";
export type { SessionDisposer } from "./sessionDisposer";
export { removalBudget, type RemovalBudget, type SessionRemoveResult } from "./providers/sessionRemoval";
export type { UsageMonitor } from "./usage/monitor";
export type { ProviderKeyVault } from "./providers/keys";
export { knownModel, providerModels } from "./providers/modelCatalog";
export { autoCompactTokensSchema } from "./optionsSchemas";
export { readBlocked } from "./providers/shared/storeGuard";
export type { ProjectAiDefaultsStore } from "./db/projectAiDefaults";
import type { ProviderId } from "@shared/settings/types";
import type { Project } from "@shared/projects/types";
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { SecretCipher } from "@/foundation/core/system/sealedSecret";
import type { ProjectsApi } from "@/features/projects/core/index";
import type { StorageApi } from "@/features/storage/core/index";
import type { TemporarySessions } from "./providers/sessionRemoval";
import type { AgentProvider, CommandsScope } from "./providers/types";
import { ProviderKeyVault, type ProviderAuth } from "./providers/keys";
import { UsageMonitor, type UsageFetchers } from "./usage/monitor";
import { realUsageFetchers } from "./providers/usageFetchers";
import { providerRoutes } from "./routes/providers";
import { askRoutes } from "./routes/ask";
import { aiDefaultsRoutes } from "./routes/aiDefaults";
import { createProjectAiDefaultsStore, type ProjectAiDefaultsStore } from "./db/projectAiDefaults";
import { createSessionDisposalStore } from "./db/sessionDisposals";
import { SessionDisposer } from "./sessionDisposer";
import { usageRoutes } from "./routes/usage";
import { aiStorageSource } from "./storageSource";
import { usageToolGroup } from "./tools";

export interface AiEnv {
  /** AI のツールが会話・設定を置くホームのフォルダ（使用容量を測る。省けば本物） */
  homeDir?: string;
  /** AI のつなぎ込み（本物は自分の情報と API キーを渡した各 AI。テストは偽のプロバイダー）。temporaryOf は裏で開いた一時の会話の控え */
  providers(authFor: (id: ProviderId) => Promise<ProviderAuth>, temporaryOf: (id: ProviderId) => TemporarySessions): Record<ProviderId, AgentProvider>;
  /** 使用状況の取り方（省けば本物。テストはネットワークに出ない偽物） */
  usage?: UsageFetchers;
  /** AI の API キーの暗号化（null なら暗号化せずに置く） */
  secretCipher: SecretCipher | null;
}

export interface AiApi {
  providers: Record<ProviderId, AgentProvider>;
  /** AI の API キー（暗号化して置く。置いたかだけを返す） */
  keys: ProviderKeyVault;
  /** 使用状況の見張り（AI ごとの使用状況・実行中の支払いの知らせ・使い切った枠の戻る時刻） */
  usage: UsageMonitor;
  /** プロジェクトの AI ごとのチャットの既定（新しいチャット・子チャット・AI の切り替えが選択を決めるときに読む） */
  defaults: ProjectAiDefaultsStore;
  /** AI の会話を消す係（chat の片付けが使う。Kickoff が裏で開いた一時の会話の片付けも） */
  sessions: SessionDisposer;
  /** / のコマンドを聞くときの作業場所の扱いを決める関数を受ける（projectTrust が createProjectTrust の中で登録する。なければ、いつも作業場所の設定を読む） */
  provideCommandsScope(fn: CommandsScopeOf): void;
}

/** / のコマンドを聞くときの作業場所の扱い（workdir はそのプロジェクトの作業場所のフォルダ・provider は聞く AI） */
export type CommandsScopeOf = (project: Project, workdir: string, provider: ProviderId) => CommandsScope;

/** AI のつなぎ込み（プロバイダー・API キー・使用状況。使用枠の見張りは待ち受けのあとに始める） */
export function createAi(k: Kernel, deps: { projects: ProjectsApi; storage: StorageApi }, env: AiEnv): CoreFeature<AiApi> {
  deps.storage.register(aiStorageSource(env.homeDir));
  const keys = new ProviderKeyVault(k, env.secretCipher);
  // 消す係はプロバイダーを使い、プロバイダーは控えを使う。控えを呼ぶのは会話を開いたあとなので、先に関数で渡す
  const temporaryOf = (id: ProviderId): TemporarySessions => ({ begin: (sessionId) => sessions.temporaryOf(id).begin(sessionId), finish: (sessionId) => sessions.temporaryOf(id).finish(sessionId) });
  const providers = env.providers((id) => keys.authFor(id), temporaryOf);
  const usage = new UsageMonitor(k.bus, env.usage ?? realUsageFetchers(providers));
  const defaults = createProjectAiDefaultsStore(k.db, (e) => k.bus.publish(e));
  const sessions: SessionDisposer = new SessionDisposer({ providers, store: createSessionDisposalStore(k.db), now: () => k.clock.now(), warn: (message) => k.log.warn(message) });
  let commandsScope: CommandsScopeOf = () => ({ workplace: true, stoppedMcps: [] });
  return {
    name: "ai",
    api: { providers, keys, usage, defaults, sessions, provideCommandsScope: (fn) => (commandsScope = fn) },
    aiTools: [usageToolGroup(usage)],
    routes: [aiDefaultsRoutes({ defaults, projectParam: deps.projects.param }), usageRoutes({ usage }), askRoutes({ providers }), { legacy: (app) => providerRoutes(app, { store: { settings: k.settings, projects: deps.projects.store }, providers, providerKeys: keys, bus: k.bus, loggedIn: (id) => void usage.refresh(id, true), commandsScope: (...args) => commandsScope(...args) }) }],
    start: () => usage.start(),
    stop: () => usage.stop(),
  };
}
export { CHILD_FORK_KEEP, type SessionFileInfo, type SubagentLogItem } from "./providers/types";
