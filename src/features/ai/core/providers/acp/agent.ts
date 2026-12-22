// ACP のエージェントの起動（実行・ログイン・実行の外の用事で同じ）。実行の外の用事（1 回だけ聞く・モデルの一覧の確かめ・会話を写す）は
// 包む砂場には入れず（ツールを動かさない）、ログインの仕方は設定のもの（API キーかサブスク）
import { StdioRpc, type StdioSpawn } from "@/features/ai/core/providers/stdioRpc";
import { CLIENT_INFO } from "@/features/ai/core/providers/shared/process";
import type { ProviderAuth } from "@/features/ai/core/providers/keys";
import type { ProviderTurnParams } from "@/features/ai/core/providers/types";
import { acpEnv } from "./config";
import { ACP_PROTOCOL_VERSION, type InitializeResponse } from "./protocol";
import type { AcpAgentSpec } from "./spec";

/** エージェントの起動（起動する関数と引数。砂場で包むときは sandbox-exec とその引数） */
export interface AgentLaunch {
  spawn: StdioSpawn;
  args: string[];
}

/** Kickoff はファイルの読み書き・端末をエージェントに貸さない（エージェントが自分のツールで行い、権限の頼みで守りを当てる） */
const CLIENT_CAPABILITIES = { fs: { readTextFile: false, writeTextFile: false }, terminal: false };

/** エージェントからの知らせ・頼み・終わりを受ける関数（省けば、知らせは捨て、頼みは断り、終わりは見ない） */
export interface AgentHandlers {
  onNotification?: (method: string, params: unknown) => void;
  onServerRequest?: (method: string, params: unknown) => Promise<unknown>;
  onClosed?: (reason: string) => void;
  /** 止める合図（起動・ログインの途中でもプロセスを止め、待っている頼みを失敗にする。省けば、起動の途中では止められない） */
  stop?: AbortSignal;
}

/** 起動して初期化を済ませたエージェント */
export interface OpenedAgent {
  rpc: StdioRpc;
  init: InitializeResponse;
}

/** エージェントを起動して initialize（と、要れば authenticate）まで済ませる */
export async function openAgent(
  deps: { launch: AgentLaunch; spec: AcpAgentSpec },
  opts: { env: Record<string, string | undefined>; cwd: string; params: Pick<ProviderTurnParams, "auth" | "onAgentSpawned"> } & AgentHandlers,
): Promise<OpenedAgent> {
  opts.stop?.throwIfAborted();
  const proc = deps.launch.spawn(deps.launch.args, { env: opts.env, cwd: opts.cwd });
  // 診断が今回の AI のプロセスを見分けるよう pid を知らせる（メインへの知らせは spawnStdio が済ませる）
  if (proc.pid !== undefined) opts.params.onAgentSpawned?.(proc.pid);
  const refuse = async (method: string) => {
    throw new Error(`Kickoff は ${method} に答えません`);
  };
  // 起動の途中の失敗で止めるのはこちら（止めた知らせを流すと、呼ぶ側が「止めました」を理由にして、投げた失敗の理由を隠す）
  let failedToOpen = false;
  const onClosed = (reason: string) => {
    if (!failedToOpen) opts.onClosed?.(reason);
  };
  const rpc = new StdioRpc(proc, opts.onNotification ?? (() => {}), opts.onServerRequest ?? refuse, onClosed, { label: deps.spec.label, provider: deps.spec.id, jsonrpc: true });
  opts.stop?.addEventListener("abort", () => rpc.close(), { once: true });
  try {
    const init = await rpc.request<InitializeResponse>("initialize", { protocolVersion: ACP_PROTOCOL_VERSION, clientCapabilities: CLIENT_CAPABILITIES, clientInfo: CLIENT_INFO });
    const method = deps.spec.authMethod(opts.params);
    if (method && (init.authMethods ?? []).some((m) => m.id === method)) await rpc.request("authenticate", { methodId: method });
    else if (opts.params.auth?.mode === "api_key" && deps.spec.apiKeyAuthRequired) throw new Error(`${deps.spec.label} が API キーでの認証${method ? `（${method}）` : ""}を受け付けないので、保存したログインに切り替わらないよう止めました`);
    return { rpc, init };
  } catch (e) {
    failedToOpen = true;
    rpc.close();
    throw e;
  }
}

/** 実行の外の用事で起こすのに要るもの（AcpProvider が持つもの） */
export interface AcpOutsideDeps {
  /** CLI の実体（なければ入っていない） */
  executable: string | null;
  spawnFor(command: string): StdioSpawn;
  spec: AcpAgentSpec & { installHint: string };
  baseEnv: Record<string, string | undefined>;
  /** ログインの仕方（設定の API キー。省けばサブスク） */
  authFor?: () => Promise<ProviderAuth>;
}

/**
 * 実行の外の用事で、cwd でエージェントを起動して initialize まで済ませ、使ったログインの仕方と一緒に返す。入っていない・動かせない理由（API キーがないなど）があれば投げる。
 * readFailure は起動の失敗の読み替え（ログインが要ると断られたら案内にするなど。省けばそのまま投げる）
 */
export async function openOutside(
  deps: AcpOutsideDeps,
  cwd: string,
  handlers: AgentHandlers,
  readFailure?: (error: unknown, params: Pick<ProviderTurnParams, "auth">) => unknown,
): Promise<OpenedAgent & { auth: Pick<ProviderTurnParams, "auth"> }> {
  const { spec } = deps;
  if (!deps.executable) throw new Error(spec.installHint);
  const auth: Pick<ProviderTurnParams, "auth"> = deps.authFor ? { auth: await deps.authFor() } : {};
  const problem = spec.authProblem?.(auth);
  if (problem) throw new Error(problem);
  const opened = await openAgent(
    { launch: { spawn: deps.spawnFor(deps.executable), args: spec.args(auth) }, spec },
    { env: acpEnv(deps.baseEnv, auth, spec.keys), cwd, params: auth, ...handlers },
  ).catch((e: unknown) => Promise.reject(readFailure ? readFailure(e, auth) : e));
  return { ...opened, auth };
}
