// ACP のプロバイダー（Cursor・Gemini）の確かめの共通の部品: 守りの門を付けた実行・偽の ACP のエージェントの台本・Gemini（agy）の実行の指定。テストからだけ使う
import { withGate, type TestGuardMaterials } from "@/app/core/testing/testGate";
import { fakeAcpAgent, type FakeAcpAgent } from "@/features/ai/core/testing/fakeStdioServer";
import type { AgentProvider, ProviderCallbacks, ProviderTurnParams } from "@/features/ai/core/providers/types";
import { ACP_AUTH_REQUIRED, type SessionConfigOption } from "@/features/ai/core/providers/acp/protocol";
import { chatToolEndpoint, turnParams } from "./contract";

/** 本物の守りの門を付けて動かす（門の承認カードも同じ cb で聞く） */
export const guardedRun = (provider: AgentProvider, p: ProviderTurnParams, cb: ProviderCallbacks, signal: AbortSignal, materials: TestGuardMaterials = {}) =>
  provider.run(withGate(p, cb.requestApproval, signal, materials), cb, signal);

/** ACP のプロバイダーの確かめの実行の指定（AI の操作ツールの接続先を渡す） */
export const acpParams = (extra: Partial<ProviderTurnParams> = {}) => turnParams({ tools: [chatToolEndpoint(["list_family_chats"])], ...extra });

/** エージェントから session/update を知らせる */
export const update = (s: FakeAcpAgent, u: Record<string, unknown>, sessionId = "ses-1") => s.notify("session/update", { sessionId, update: u });

/** 指示（session/prompt）を受けたら台本を流し、終わりの理由を返す（何回目の指示か n で分けられる） */
export function onPrompt(agent: FakeAcpAgent, script: (s: FakeAcpAgent, n: number, p: any) => Promise<string | void> | string | void) {
  let n = 0;
  agent.handle("session/prompt", async (p, s) => ({ stopReason: (await script(s, n++, p)) ?? "end_turn" }));
}

/** 届いた指示（session/prompt）の一覧 */
export const promptsOf = (agent: FakeAcpAgent) => agent.requests.filter((r) => r.method === "session/prompt");

/** n 番目（0 から）に届いた指示の文（文の塊を改行でつないだもの） */
export const promptText = (agent: FakeAcpAgent, n: number): string => promptsOf(agent)[n].params.prompt.map((b: { text?: string }) => b.text).join("\n");

/** 偽のエージェントが答える JSON-RPC の失敗（code は ACP・JSON-RPC の番号） */
export const rpcError = (message: string, code: number) => Object.assign(new Error(message), { code });

/** ログインしていないエージェントの答え（ACP の auth_required） */
export const authRequired = (): never => {
  throw rpcError("Authentication required", ACP_AUTH_REQUIRED);
};

/** 偽のエージェントが送った知らせ・答えが届くまで 1 回ゆずる（偽物は setImmediate で送る） */
export const tick = () => new Promise((r) => setImmediate(r));

/** Gemini（agy）の確かめの実行の指定（API キーで動かす。砂場の一覧は作業フォルダ /w・ノート・読むだけの添付・見せない場所） */
export const agyParams = (extra: Partial<ProviderTurnParams> = {}) =>
  acpParams({
    auth: { mode: "api_key", apiKey: "AIza-1" },
    sandbox: { writableDirs: ["/w", "/notes"], readOnlyDirs: ["/kickoff/uploads"], unsandboxedCommands: [], proxyPort: null, deniedReadDirs: ["/secret"] },
    ...extra,
  });

/** agy 1.5.24 の session/new の答えの、考える深さの設定の選択肢（low〜xhigh。確かめの記録の形） */
export const AGY_THOUGHT_LEVEL: SessionConfigOption = { id: "thought_level", name: "Thinking Level", category: "thought_level", type: "select", currentValue: "high", options: ["low", "medium", "high", "xhigh"].map((v) => ({ value: v, name: v })) };

/** サブスクで動かす偽の agy（会話を閉じられる。authMethods は初期化の答えに出すログインの方法） */
export const agySubscriptionAgent = (authMethods: { id: string; name: string }[] = []) => fakeAcpAgent({ sessionCapabilities: { close: {} } }, authMethods);

/** 偽の agy（http の MCP を受け、API キーで認証する） */
export const agyAgent = (capabilities: Record<string, unknown> = {}) => fakeAcpAgent({ mcpCapabilities: { http: true }, ...capabilities }, [{ id: "gemini-api-key", name: "Gemini API key" }]);

/**
 * 最初の指示の中で、toolCalls の権限の頼みを ask で順に送り、答えた選択肢の ID を集める（あとの指示では何もしない）。
 * 返す配列は、実行が終わるまでに埋まる
 */
export function permissionAnswers(agent: FakeAcpAgent, ask: (s: FakeAcpAgent, toolCall: Record<string, unknown>) => Promise<any>, toolCalls: Record<string, unknown>[]): string[] {
  const answers: string[] = [];
  onPrompt(agent, async (s, n) => {
    if (n > 0) return;
    for (const toolCall of toolCalls) answers.push((await ask(s, toolCall)).outcome.optionId);
  });
  return answers;
}

/** agy の権限の頼み（agy は allow_once と reject_once だけを出す） */
export const agyPermission = (s: FakeAcpAgent, toolCall: Record<string, unknown>) =>
  s.request("session/request_permission", {
    sessionId: "ses-1",
    toolCall,
    options: [
      { optionId: "allow-once", name: "Allow", kind: "allow_once" },
      { optionId: "reject-once", name: "Reject", kind: "reject_once" },
    ],
  });

/** agy の Lazy MCP 呼び出し（更新と権限の頼みで同じ中身が届く） */
export const agyMcpCall = (toolCallId: string, server: string, tool: string, args: Record<string, unknown> = {}) => ({
  toolCallId,
  name: "call_mcp_tool",
  kind: "execute",
  title: `MCP Tool ${tool}`,
  rawInput: { ServerName: server, ToolName: tool, Arguments: args },
});
