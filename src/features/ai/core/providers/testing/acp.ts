// ACP のプロバイダー（Cursor・Gemini）の確かめの共通の部品: 守りの門を付けた実行・偽の ACP のエージェントの台本・Gemini（agy）の実行の指定。テストからだけ使う
import { withGate, type TestGuardMaterials } from "@/app/core/testing/testGate";
import { fakeAcpAgent, type FakeAcpAgent } from "@/features/ai/core/testing/fakeStdioServer";
import type { AgentProvider, ProviderCallbacks, ProviderTurnParams } from "@/features/ai/core/providers/types";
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

/** 偽のエージェントが送った知らせ・答えが届くまで 1 回ゆずる（偽物は setImmediate で送る） */
export const tick = () => new Promise((r) => setImmediate(r));

/** Gemini（agy）の確かめの実行の指定（API キーで動かす。砂場の一覧は作業フォルダ /w・ノート・読むだけの添付・見せない場所） */
export const agyParams = (extra: Partial<ProviderTurnParams> = {}) =>
  acpParams({
    auth: { mode: "api_key", apiKey: "AIza-1" },
    sandbox: { writableDirs: ["/w", "/notes"], readOnlyDirs: ["/kickoff/uploads"], unsandboxedCommands: [], proxyPort: null, deniedReadDirs: ["/secret"] },
    ...extra,
  });

/** 偽の agy（http の MCP を受け、API キーで認証する） */
export const agyAgent = (capabilities: Record<string, unknown> = {}) => fakeAcpAgent({ mcpCapabilities: { http: true }, ...capabilities }, [{ id: "gemini-api-key", name: "Gemini API key" }]);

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
