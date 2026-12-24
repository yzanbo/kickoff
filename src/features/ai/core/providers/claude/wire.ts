// Claude Agent SDK の API を閉じ込める 1 ファイル（SDK の型・関数の再輸出と、型に出ていない欄を読む関数・同梱のパッケージの場所）。
// SDK（@anthropic-ai/claude-agent-sdk）を直接読むのはここだけ。版を上げたら、ここに書いた欄がまだあるかを確かめて TESTED_VERSION を直す
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { EffortLevel as SdkEffortLevel, Options, Query, SDKMessage, SDKRateLimitInfo } from "@anthropic-ai/claude-agent-sdk";
import type { EffortLevel } from "@shared/settings/types";
import { effortWithin } from "@shared/ai/effort";

export type {
  CanUseTool,
  HookCallbackMatcher,
  HookEvent,
  HookInput,
  McpHttpServerConfig,
  McpServerConfig,
  Options,
  PermissionResult,
  PermissionUpdate,
  Query,
  SDKControlGetUsageResponse,
  SDKMessage,
  SDKRateLimitInfo,
  SDKResultMessage,
  SDKUserMessage,
  SyncHookJSONOutput,
} from "@anthropic-ai/claude-agent-sdk";
export { forkSession, getSubagentMessages, query } from "@anthropic-ai/claude-agent-sdk";

/**
 * 確かめた Agent SDK の版（package.json の @anthropic-ai/claude-agent-sdk。同梱の Claude Code はその claudeCodeVersion）。
 * 対応する Claude Code の版はこの 1 行で決め、それより古い版のための分かれ道は持たない
 */
export const TESTED_VERSION = "0.3.355";

/** 同梱の Claude Code の実行ファイルのパッケージ（OS と CPU ごと）の package.json */
const platformPackage = (require: NodeJS.Require) => require.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/package.json`);

/**
 * Agent SDK に同梱される Claude Code のネイティブバイナリを解決する。
 * パッケージ後の Electron では asar の外（app.asar.unpacked）に展開されている必要がある。
 */
export function resolveClaudeExecutable(): string | undefined {
  try {
    const pkg = platformPackage(createRequire(import.meta.url));
    const bin = path.join(path.dirname(pkg), process.platform === "win32" ? "claude.exe" : "claude");
    return bin.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  } catch {
    return undefined;
  }
}

/**
 * Agent SDK に同梱される Claude Code の版（SDK の package.json の claudeCodeVersion。読めなければ null）。上げるのは Kickoff の開発の側（package.json の SDK）。
 * SDK は package.json を exports に出していないので、同梱の実行ファイルのパッケージの隣（同じ @anthropic-ai の下）にあるものを読む
 */
export function bundledClaudeVersion(): string | null {
  try {
    const sdkPkg = path.join(path.dirname(path.dirname(platformPackage(createRequire(import.meta.url)))), "claude-agent-sdk", "package.json");
    const version = (JSON.parse(fs.readFileSync(sdkPkg, "utf8")) as { claudeCodeVersion?: unknown }).claudeCodeVersion;
    return typeof version === "string" ? version : null;
  } catch {
    return null;
  }
}

/** プランの使用枠を聞く（制御の API。SDK で EXPERIMENTAL 扱い。形が変わったら usage.ts の normalizeUsage を直す） */
export const planUsageOf = (q: Query) => q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true });

/** SDK が Claude Code を起動したときに呼ぶコールバック（型に出ていない。なくなっても知らせが届かないだけで、実行は変わらない） */
export const spawnedOption = (onProcessSpawned: (pid: number) => void) => ({ onProcessSpawned });

/** MCP のサーバーを初期化の頼みで渡す指定（型に出ていない欄） */
export const MCP_SERVERS_DELIVERY = { mcpServersDelivery: "initialize" as const };

/**
 * インラインの settings と砂場の設定（sandbox）を、起動の引数でなく標準入力の initialize で渡す指定（同梱の Claude Code は 2.1.327 以上なので読める）。
 * 起動の引数はこの Mac のほかの利用者にも見え、決めずにおくと SDK がプロセスごとに廃止予定の警告を出す。
 * initialize では最初の指示と Query への頼み（setPermissionMode など）が、Claude Code が設定を受け取ったと答えるまで待ち、受け取れなければセッションが終わる。
 * 渡す設定がないときは何も送らない
 */
export const SETTINGS_DELIVERY = { settingsDelivery: "initialize" } as const satisfies Pick<Options, "settingsDelivery">;

/** Claude Code が受ける推論の深さ（SDK の EffortLevel。ほかの AI だけの深さ ultra・persistent はない） */
const CLAUDE_EFFORTS: readonly SdkEffortLevel[] = ["low", "medium", "high", "xhigh", "max"];

/** Kickoff の推論の深さを Claude Code に渡す値にする（ほかの AI の深さを受け継いだチャットでも、Claude Code の持つ中でいちばん深いものに寄せる） */
export const claudeEffort = (level: EffortLevel | null): SdkEffortLevel | undefined => (level === null ? undefined : (effortWithin(level, CLAUDE_EFFORTS) as SdkEffortLevel));

/** init の知らせの、実際に使う推論の深さ（型に出ていない欄。設定・モデルの既定を通したあとの値。CLI が知らせるときだけ） */
export const initEffort = (msg: SDKMessage): string | null | undefined => (msg as { effort?: string | null }).effort;

/** ultracode の様子（null = 分からない）。active: 実際に効いているか・available: 使えるか（ワークフローが有効で、モデルが対応している） */
export interface UltracodeState {
  active: boolean | null;
  available: boolean | null;
}

/** 設定の答え（getSettings の applied）から ultracode の様子を読む（関数も欄も型に出ていない。なくなっていれば分からないとみなす） */
export async function ultracodeStateOf(q: object): Promise<UltracodeState> {
  const answer = await (q as { getSettings?: () => Promise<{ applied?: Record<string, unknown> | null } | null> }).getSettings?.();
  const flag = (key: string): boolean | null => {
    const value = answer?.applied?.[key];
    return typeof value === "boolean" ? value : null;
  };
  return { active: flag("ultracode"), available: flag("ultracodeAvailable") };
}

/** ワークフローの途中経過の 1 件（段階か、中のサブエージェント。index はワークフローの中の番号。endedWithRun: 自分で終わったのでなく、ワークフローが止まったので一緒に止まった） */
export type WorkflowProgressItem =
  | { type: "phase"; index: number; title: string }
  | { type: "agent"; index: number; label: string; phaseIndex: number | null; phaseTitle: string | null; agentId: string | null; model: string | null; state: string | null; endedWithRun: boolean };

const textOf = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const numberOf = (v: unknown): number | null => (typeof v === "number" ? v : null);

/** 途中経過・終わりの知らせに載るワークフローの様子（型に出ていない欄 workflow_progress。付いていない・読めないものは除く） */
export function workflowProgressOf(msg: object): WorkflowProgressItem[] {
  const items = (msg as { workflow_progress?: unknown }).workflow_progress;
  if (!Array.isArray(items)) return [];
  return items.flatMap((raw: unknown): WorkflowProgressItem[] => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const index = numberOf(item.index);
    if (index === null) return [];
    if (item.type === "workflow_phase") return [{ type: "phase", index, title: textOf(item.title) ?? "" }];
    if (item.type !== "workflow_agent") return [];
    return [{ type: "agent", index, label: textOf(item.label) ?? "", phaseIndex: numberOf(item.phaseIndex), phaseTitle: textOf(item.phaseTitle), agentId: textOf(item.agentId), model: textOf(item.model), state: textOf(item.state), endedWithRun: textOf(item.endedWithRun) !== null }];
  });
}

/** Workflow ツールの結果（始めたワークフローの作業 ID・続きから再開するときの ID・スクリプトの場所。形は型に出ていない。ほかのツールの結果なら null） */
export function workflowLaunchOf(msg: { tool_use_result?: unknown }): { taskId: string; runId: string | null; scriptPath: string | null } | null {
  const result = msg.tool_use_result;
  if (typeof result !== "object" || result === null) return null;
  const r = result as Record<string, unknown>;
  const taskId = textOf(r.taskId);
  if (r.taskType !== "local_workflow" || taskId === null) return null;
  return { taskId, runId: textOf(r.runId), scriptPath: textOf(r.scriptPath) };
}

/** 裏の作業の一覧の 1 件が、動きでないもの（見張りなど。型に出ていない ambient の欄）か */
export const isAmbientTask = (task: object): boolean => Boolean((task as { ambient?: boolean }).ambient);

/**
 * 実行中の使用枠の知らせ（rate_limit_event）から、いま超過分（追加の使用枠。使った分の支払い）で動いているか（版で名前が 2 通り）。
 * 知らせに書いていなければ null（前の値のままにする）
 */
export function overageInUseOf(info: SDKRateLimitInfo): boolean | null {
  return info.isUsingOverage ?? info.overageInUse ?? null;
}
