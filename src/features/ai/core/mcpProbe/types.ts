// AI CLI 更新時に MCP ツールの実機疎通を確かめるプローブの共通型・定数

/** プローブ対象の AI プロバイダー */
export const PROBE_TARGETS = ["agy", "codex", "claude"] as const;
export type ProbeTarget = (typeof PROBE_TARGETS)[number];

/** プローブ項目の合否状態（env は未ログイン・枠切れ・未導入・未呼び出し等の環境要因） */
export type ProbeCaseStatus = "ok" | "fail" | "env";

/** プロセスの終了コード（全 OK = 0 / プロトコル・判定 NG = 1 / 環境要因 = 2） */
export const EXIT_OK = 0;
export const EXIT_FAIL = 1;
export const EXIT_ENV = 2;

/** 未ログイン・利用枠上限・中断・タイムアウトなど環境要因による停止を表す例外 */
export class ProbeEnvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProbeEnvError";
  }
}

/** 1 つの検査項目の結果 */
export interface ProbeCheck {
  name: string;
  status: ProbeCaseStatus;
  detail: string;
}

/** 1 ケース（コア自動許可・コア承認あり・外部通常・外部計画）の結果 */
export interface ProbeCaseResult {
  id: string;
  title: string;
  status: ProbeCaseStatus;
  checks: ProbeCheck[];
  rawSummary: Record<string, unknown>;
  rawEvents?: unknown[];
}

/** 1 プロバイダー全体の結果 */
export interface ProviderProbeResult {
  provider: ProbeTarget;
  testedVersion: string;
  cliVersion: string | null;
  model: string | null;
  status: ProbeCaseStatus;
  envReason?: string;
  cases: ProbeCaseResult[];
  durationMs: number;
}

/** プローブ実行の指定 */
export interface ProbeRunOptions {
  cwd: string;
  model: string | null;
  timeoutMs: number;
  signal: AbortSignal;
}

/** 仮サーバーに届いたツール呼び出し記録 */
export interface RecordedToolCall {
  server: string;
  tool: string;
  args: Record<string, unknown>;
  visualId?: string;
  at: string;
}

/** onInvalidInput で捕捉した入力検証エラーの記録 */
export interface RecordedInvalidInput {
  server: string;
  tool: string;
  rawArgs: Record<string, unknown>;
  message: string;
  at: string;
}

/** コア役・外部役のサーバー名とツール名（本番と同名構成） */
export const CORE_SERVER_NAME = "kickoff_chat";
export const EXTERNAL_SERVER_NAME = "probe_ext";
export const PROBE_SHOW_VISUAL = "show_visual";
export const PROBE_OPEN_NOTE = "open_note";
export const PROBE_MANUAL_TOOL = "probe_manual";
export const PROBE_EXT_PING = "ext_ping";

/**
 * show_visual 成功応答の文面印（ai 層は chat / visuals 層に依存できないため同等の印をここに持つ）。
 * 本番の位置照合・parent 事後確定が壊れないよう tool_result に欠けず残るかを検査する
 */
export const SHOW_VISUAL_MARK = "を返答のこの位置に描きました。";
export const VISUAL_ID_PATTERN = /visual_id: (v-[a-z0-9]{8})/;

/** tool_result の内容が show_visual 成功応答の印と発行済み visual_id を保っているか検証する */
export function checkVisualToolResult(
  content: string,
  isError: boolean,
  expectedVisualId?: string,
): { ok: boolean; visualId: string | null; detail: string } {
  if (isError) {
    return { ok: false, visualId: null, detail: `tool_result が is_error: true になっています（${content}）` };
  }
  if (!content.includes(SHOW_VISUAL_MARK)) {
    return { ok: false, visualId: null, detail: `show_visual の結果文面印「${SHOW_VISUAL_MARK}」が欠落しています` };
  }
  const match = VISUAL_ID_PATTERN.exec(content);
  if (!match) {
    return { ok: false, visualId: null, detail: "show_visual の結果文面から visual_id: v-xxxxxxxx を読み取れません" };
  }
  if (expectedVisualId && match[1] !== expectedVisualId) {
    return { ok: false, visualId: match[1], detail: `visual_id がサーバー発行値（${expectedVisualId}）と一致しません: ${match[1]}` };
  }
  return { ok: true, visualId: match[1], detail: `visual_id=${match[1]} と結果文面印を確認` };
}
