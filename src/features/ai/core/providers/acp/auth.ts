import os from "node:os";
import { errorMessage } from "@shared/foundation/errors";
import { withTimeout } from "@shared/foundation/time";
import type { ProviderAuth } from "@/features/ai/core/providers/keys";
import { StdioRpcError } from "@/features/ai/core/providers/stdioRpc";
import type { TemporarySessions } from "@/features/ai/core/providers/sessionRemoval";
import type { ProviderLogin, ProviderTurnParams } from "@/features/ai/core/providers/types";
import { acpEnv } from "./config";
import { ACP_AUTH_REQUIRED, type SessionResponse } from "./protocol";
import { openAgent, type AgentLaunch } from "./agent";
import type { AcpAgentSpec, AcpLogin } from "./spec";
import { closeTemporary } from "./tempSession";

/**
 * サブスクのログイン（エージェント自身のログイン）: ブラウザでのログインと、ログインしているかの確かめ。
 * 資格情報はエージェントが自分の置き場（agy はキーチェーン）に置いて更新し、Kickoff は読まない・持たない。
 * どちらも Kickoff の砂場では包まない（エージェントがキーチェーンに書き、ブラウザを開くため）。API キーの環境変数は外して起動する
 */

/** ブラウザでのログインの終わりを待つ長さ（ブラウザでの操作の分。Codex と同じ） */
const LOGIN_TIMEOUT_MS = 10 * 60_000;
/** ログインの確かめの答えを待つ長さ（起動・初期化・会話を開くまで） */
const PROBE_TIMEOUT_MS = 30_000;

/** ログインが要ると断られた失敗か（ACP の auth_required） */
export const authRequired = (error: unknown): boolean => error instanceof StdioRpcError && error.code === ACP_AUTH_REQUIRED;

/** 会話を開いた・断られたことから分かるサブスクのログインの様子を、覚え（acp/loginState.ts）に渡す（実行と実行の外で同じ。API キーで動かすときは見ない） */
export interface AcpLoginWatch {
  /** 会話を開けた: サブスクならログインしている（答えたプランも覚える） */
  opened(session: SessionResponse, params: Pick<ProviderTurnParams, "auth">): void;
  /** ログインが要る（auth_required）と断られた失敗なら、覚えを直してログインの案内の文を返す（ほかの失敗・API キーのときは null） */
  refused(error: unknown, params: Pick<ProviderTurnParams, "auth">): string | null;
}

export function acpLoginWatch(login: AcpLogin, state: { note(loggedIn: boolean, plan?: string | null): void }): AcpLoginWatch {
  const subscription = (params: Pick<ProviderTurnParams, "auth">) => params.auth?.mode !== "api_key";
  return {
    opened: (session, params) => {
      if (subscription(params)) state.note(true, login.planOf?.(session) ?? null);
    },
    refused: (error, params) => {
      if (!subscription(params) || !authRequired(error)) return null;
      state.note(false);
      return login.notLoggedIn;
    },
  };
}

export interface AcpAuthDeps {
  spawn: AgentLaunch["spawn"];
  spec: AcpAgentSpec & { login: AcpLogin };
  baseEnv: Record<string, string | undefined>;
  /** ログインの確かめで会話を開けたときの答え（設定の選択肢をモデルの一覧に使う） */
  seen?(session: SessionResponse): void;
  /** ログインの確かめで開いた会話の控え */
  temporary?: TemporarySessions;
}

const SUBSCRIPTION: { auth: ProviderAuth } = { auth: { mode: "subscription", apiKey: null } };

/** ログインの起動（一時フォルダで。作業場所の決まりのファイルを読ませない） */
function openForLogin(deps: AcpAuthDeps, onClosed?: (reason: string) => void) {
  return openAgent(
    { launch: { spawn: deps.spawn, args: deps.spec.login.args }, spec: deps.spec },
    { env: acpEnv(deps.baseEnv, SUBSCRIPTION, deps.spec.keys), cwd: os.tmpdir(), params: SUBSCRIPTION, onClosed },
  );
}

/**
 * ブラウザでのログインを始める: initialize のあと、ACP の authenticate（ログインの方法）を送る。エージェントが自分でブラウザを開き、
 * ログインが終わると authenticate に答える（agy 1.5.24 の本体の文字列で、この方法は自分でブラウザを開き、開けなければ失敗で答える作り）。
 * 開く URL は返さない（authUrl: null）。やめる・時間切れはエージェントごと止める
 */
export async function startAcpLogin(deps: AcpAuthDeps): Promise<ProviderLogin> {
  let settle!: { resolve: (v: true) => void; reject: (e: Error) => void };
  const completed = new Promise<true>((resolve, reject) => (settle = { resolve, reject }));
  // 始める前に止まったとき（初期化の失敗）も、待つ相手のいない失敗として残さない
  completed.catch(() => {});
  const { rpc, init } = await openForLogin(deps, (reason) => settle.reject(new Error(reason)));
  const methodId = deps.spec.login.methodId;
  if (!(init.authMethods ?? []).some((m) => m.id === methodId)) {
    rpc.close();
    throw new Error(`${deps.spec.label} がブラウザでのログイン（${methodId}）を出しませんでした`);
  }
  const timer = setTimeout(() => settle.reject(new Error("ログインが時間内に終わりませんでした")), LOGIN_TIMEOUT_MS);
  timer.unref?.();
  void completed
    .finally(() => {
      clearTimeout(timer);
      rpc.close();
    })
    .catch(() => {});
  rpc.request("authenticate", { methodId }).then(
    () => settle.resolve(true),
    (e: unknown) => settle.reject(e instanceof Error ? e : new Error(errorMessage(e))),
  );
  return { authUrl: null, completed, cancel: () => settle.reject(new Error("ログインをやめました")) };
}

/** ログインの確かめの答え（plan はエージェントが答えたプランの名前・分からなければ null） */
export type AcpLoginProbe = { loggedIn: true; plan: string | null } | { loggedIn: false };

/**
 * ログインしているかをエージェントに聞く: 一時フォルダで会話を開き（session/new）、ログインが要る（auth_required）と断られたらログインしていない。
 * 開けたら閉じ、できた空の会話を消す（聞き直しを減らすのは acp/loginState.ts）
 */
export async function probeAcpLogin(deps: AcpAuthDeps): Promise<AcpLoginProbe> {
  const { rpc, init } = await openForLogin(deps);
  let sessionId: string | null = null;
  try {
    const cwd = os.tmpdir();
    const session = await withTimeout(rpc.request<SessionResponse>("session/new", { cwd, mcpServers: [] }), PROBE_TIMEOUT_MS, `${deps.spec.label} がログインの様子を時間内に答えませんでした`);
    sessionId = session.sessionId ?? null;
    if (sessionId) deps.temporary?.begin(sessionId);
    deps.seen?.(session);
    if (sessionId && init.agentCapabilities?.sessionCapabilities?.close) await rpc.request("session/close", { sessionId }).catch(() => {});
    return { loggedIn: true, plan: deps.spec.login.planOf?.(session) ?? null };
  } catch (e) {
    if (authRequired(e)) return { loggedIn: false };
    throw e;
  } finally {
    closeTemporary(rpc, sessionId, deps.temporary);
  }
}
