import type { ToolEndpoint } from "@/foundation/core/aiTools/host";
import { effortWithin, isEffortLevel } from "@shared/ai/effort";
import type { ProviderTurnParams } from "@/features/ai/core/providers/types";
import type { AgentCapabilities, ContentBlock, McpServerHttp, SessionConfigOption, SessionMode, SessionRequestBase } from "./protocol";
import { launchEnv } from "@/features/ai/core/providers/shared/process";
import { choicesOf, selectOf } from "./catalog";

/**
 * 実行の指定を ACP の形にする（純粋関数）。どの CLI でも同じ決まりで、違いはエージェントの初期化の答え（capabilities）で分ける
 */

/**
 * AI の操作ツール（コアの MCP サーバー）を ACP の mcpServers にする。エージェントが http の MCP を受けると言ったときだけ渡し
 * （鍵は見出しで JSON-RPC の中で渡す。起動の引数・環境変数には載せない）、言わなければ渡さない（stdio に直すと鍵を引数か環境変数に載せることになるため）
 */
export function mcpServersFor(tools: ToolEndpoint[], caps: AgentCapabilities | undefined): McpServerHttp[] {
  if (!caps?.mcpCapabilities?.http) return [];
  return tools.map((t) => ({ type: "http", name: t.name, url: t.url, headers: Object.entries(t.headers).map(([name, value]) => ({ name, value })) }));
}

/**
 * セッションのモード。Kickoff の守りを当てるため、計画モードのほかは「毎回聞く」モード（ACP の既定。agy は default、Cursor は agent）にして
 * エージェントに聞かせ、権限モードの扱いは Kickoff が承認の頼みで決める。計画モードは plan。
 * Auto mode でもエージェントの auto にはしない（エージェントが聞かずに流すものには、Kickoff の守りが効かないため）
 */
const ASKING_MODES = ["default", "agent"];
export function modeFor(modes: SessionMode[], permissionMode: ProviderTurnParams["permissionMode"]): string | null {
  const wanted = permissionMode === "plan" ? ["plan"] : ASKING_MODES;
  return wanted.find((id) => modes.some((m) => m.id === id)) ?? null;
}

/**
 * 選びたい値（モデル・考える深さ）を、エージェントが出した設定の項目に当てる（その値を選べるときだけ。null は指定しない）。
 * 深さは、そのモデルが持たなければ持つ中で選んだものより浅いうちのいちばん深いものに寄せる（effortWithin。画面のバッジと同じ寄せ方。
 * agy の考える深さはモデルごとに low〜high・low〜xhigh など）。
 * モデルを切り替えると thought_level の選択肢や既定が変わるため、呼び出し側で model を先に適用した応答の options に対して thought_level を選ぶ
 */
export function configChoiceFor(
  options: SessionConfigOption[],
  category: "model" | "thought_level",
  value: string | null,
): { configId: string; value: string } | null {
  const option = value ? selectOf(options, category) : null;
  if (!value || !option) return null;
  const values = choicesOf(option).map((c) => c.value);
  const wanted = category === "thought_level" && isEffortLevel(value) ? effortWithin(value, values) : value;
  const chosen = values.includes(wanted) ? wanted : null;
  if (!chosen || option.currentValue === chosen) return null;
  return { configId: option.id, value: chosen };
}

/** エージェントが出した設定の項目のいまの値（項目がない・値が文字でなければ null） */
export function currentChoice(options: SessionConfigOption[], category: "model" | "thought_level"): string | null {
  const value = selectOf(options, category)?.currentValue;
  return typeof value === "string" ? value : null;
}

/**
 * 実際に使う深さ（configChoiceFor と同じ寄せ方）。指定しない・エージェントが深さの項目を出さない（深さのないモデル）なら null、
 * 寄せた値も選べなければエージェントのいまの値
 */
export function effortSent(options: SessionConfigOption[], effort: string | null): string | null {
  const option = effort ? selectOf(options, "thought_level") : null;
  if (!effort || !option) return null;
  const values = choicesOf(option).map((c) => c.value);
  const wanted = isEffortLevel(effort) ? effortWithin(effort, values) : effort;
  return values.includes(wanted) ? wanted : currentChoice(options, "thought_level");
}

const text = (value: string): ContentBlock => ({ type: "text", text: value });

/**
 * 文の塊の並び（指示・文脈・断った理由など）。agy は塊を区切りなしでそのままつなげて 1 つの依頼にする（文脈の最後の行に指示の頭がくっつき、
 * 指示を文脈の続きと読まれる）ので、後ろに塊が続く塊は終わりを空行にして、つなげても区切りが残るようにする（塊を分けて受けるエージェントには、終わりの空白が増えるだけ）
 */
export function textBlocks(values: string[]): ContentBlock[] {
  return values.map((value, i) => text(i < values.length - 1 ? value.replace(/\n*$/, "\n\n") : value));
}

/**
 * 新しいセッション・続きの頼みの共通の形。システムプロンプトに足す文は、CLI 独自の _meta で受けるならそれで（metaPrompt。続きでも渡すので、
 * 送るたびに作り直す文が届く）、エージェントが systemPrompt を受けるなら append で渡し、どちらもなければ新しいセッションの最初の指示の前に別の塊で添える（promptBlocks）
 */
export function sessionRequest(params: ProviderTurnParams, caps: AgentCapabilities | undefined, metaPrompt?: (text: string) => Record<string, unknown>): SessionRequestBase {
  const sessionCaps = caps?.sessionCapabilities;
  const systemPrompt = params.systemPrompt
    ? metaPrompt
      ? { _meta: metaPrompt(params.systemPrompt) }
      : sessionCaps?.systemPrompt
        ? { systemPrompt: { mode: "append" as const, content: [text(params.systemPrompt)] } }
        : {}
    : {};
  return {
    cwd: params.cwd,
    mcpServers: mcpServersFor(params.tools ?? [], caps),
    ...(sessionCaps?.additionalDirectories && params.additionalDirectories.length > 0 ? { additionalDirectories: params.additionalDirectories } : {}),
    ...systemPrompt,
  };
}

/** 指示（新しいセッションでシステムプロンプトを受けないエージェントなら頭にそれを、指示に添える文脈があれば次に別の塊で。塊の区切りは textBlocks。画像の中身は最後に） */
export function promptBlocks(params: Pick<ProviderTurnParams, "prompt" | "turnContext" | "systemPrompt">, opts: { withSystemPrompt: boolean; images?: { data: string; mimeType: string }[] }): ContentBlock[] {
  return [
    ...textBlocks([
      ...(opts.withSystemPrompt && params.systemPrompt ? [`<kickoff_context>\n${params.systemPrompt}\n</kickoff_context>`] : []),
      ...(params.turnContext ? [params.turnContext] : []),
      params.prompt,
    ]),
    // 添えた画像の中身（受け取れるエージェントだけ。パスは指示の文にも書き添えてある）
    ...(opts.images ?? []).map((image): ContentBlock => ({ type: "image", data: image.data, mimeType: image.mimeType })),
  ];
}

/**
 * 起動の環境変数: Kickoff の決めた変数（params.env）を重ね、鍵の環境変数（keyVars）は外してから、API キーのときだけ apiKeyVar に入れる
 * （サブスクで動かすときに、手元の鍵の環境変数で使った分の支払いにしない）
 */
export function acpEnv(
  base: Record<string, string | undefined>,
  params: Pick<ProviderTurnParams, "env" | "auth">,
  keys: { keyVars: string[]; apiKeyVar: string | null },
): Record<string, string | undefined> {
  const apiKey = keys.apiKeyVar && params.auth?.mode === "api_key" && params.auth.apiKey ? { [keys.apiKeyVar]: params.auth.apiKey } : {};
  return launchEnv(base, params.env, { drop: keys.keyVars, set: apiKey });
}
