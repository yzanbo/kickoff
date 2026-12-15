// プローブ結果の秘密伏せ字・環境要因判定・終了コード分類・整形出力
import { isUsageLimitError } from "@/features/ai/core/providers/shared/usageLimit";
import {
  EXIT_ENV,
  EXIT_FAIL,
  EXIT_OK,
  ProbeEnvError,
  type ProbeCaseResult,
  type ProbeCaseStatus,
  type ProbeCheck,
  type ProviderProbeResult,
} from "./types";

const REDACTED = "[REDACTED]";
const SECRET_KEY_PATTERN = /^(?:authorization|.*(?:secret|password|cookie|api[-_]?key|auth[-_]?token|hook[-_]?token|access[-_]?token|refresh[-_]?token)|token)$/i;
const HEADER_NAME_PATTERN = /^(?:authorization|cookie|x-api-key|x-auth-token)$/i;

/** 文字列に含まれる既知の秘密値と Bearer トークンを伏せる（接頭辞関係に備え長い秘密値から置換する） */
function redactText(text: string, secrets: readonly string[]): string {
  let out = text.replace(/Bearer\s+[A-Za-z0-9._~+/-]{8,}=*/gi, `Bearer ${REDACTED}`);
  const ordered = [...secrets].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const secret of ordered) {
    if (out.includes(secret)) out = out.split(secret).join(REDACTED);
  }
  return out;
}

/** オブジェクト・配列・文字列を再帰的に走査し、秘密値を非破壊で伏せ字にする */
export function redactSecrets<T>(value: T, secrets: readonly string[] = []): T {
  if (typeof value === "string") return redactText(value, secrets) as T;
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item, secrets)) as T;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const headerEntry = typeof record.name === "string" && typeof record.value === "string" && HEADER_NAME_PATTERN.test(record.name);
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(record)) {
      if ((SECRET_KEY_PATTERN.test(key) && typeof val === "string") || (headerEntry && key === "value")) {
        out[key] = REDACTED;
      } else {
        out[key] = redactSecrets(val, secrets);
      }
    }
    return out as T;
  }
  return value;
}

/** 複数の状態から総合状態を決定する（fail が最優先、次に env、すべて ok なら ok） */
export function combineStatuses(statuses: readonly ProbeCaseStatus[]): ProbeCaseStatus {
  if (statuses.includes("fail")) return "fail";
  if (statuses.length === 0 || statuses.includes("env")) return "env";
  return "ok";
}

/** 複数プロバイダーの結果からプロセス終了コード（0 / 1 / 2）を返す */
export function exitCodeFor(results: readonly ProviderProbeResult[]): 0 | 1 | 2 {
  const status = combineStatuses(results.map((r) => r.status));
  if (status === "ok") return EXIT_OK;
  return status === "fail" ? EXIT_FAIL : EXIT_ENV;
}

/** 失敗メッセージが環境要因（未導入・未ログイン・利用枠切れ・タイムアウト・中断・砂場制限等）かを判定し理由文を返す */
export function classifyEnvError(message: string): string | null {
  if (!message.trim()) return null;
  if (
    isUsageLimitError(message) ||
    /usage.?limit|hit your (?:\w+\s+)*limit|weekly limit|rate.?limit|usageLimitExceeded|\b429\b|quota.?exceeded|insufficient_quota|利用枠(?:の上限|上限|に達しました)|レート制限/i.test(
      message,
    )
  ) {
    return `利用枠またはレート制限に達しました: ${message}`;
  }
  if (/\bENOENT\b|見つかりません|command not found|not installed/i.test(message)) {
    return `CLI が見つかりません: ${message}`;
  }
  if (/auth_required|未ログイン|ログインしていません|unauthorized|not logged in|authentication required|re-?authenticate|sign in/i.test(message)) {
    return `未ログインまたは認証が必要です: ${message}`;
  }
  if (/聞かずに動かす規則|savedRulesProblem/i.test(message)) {
    return `CLI に保存済みの許可規則があるため開始できません: ${message}`;
  }
  if (/タイムアウト|timed out|\btimeout\b/i.test(message)) {
    return `CLI の応答がタイムアウトしました: ${message}`;
  }
  if (/中断されました|aborted by user|\bAbortError\b/i.test(message)) {
    return `CLI の実行が中断されました: ${message}`;
  }
  if (/Operation not permitted|\bEPERM\b|sandbox(?:ed|ing)?\s+(?:denied|restricted|blocked|error|violation)|seatbelt/i.test(message)) {
    return `サンドボックス・環境制限により実行できませんでした: ${message}`;
  }
  return null;
}

/** 例外や中断シグナルから環境要因の理由文を抽出する（プロトコル・判定 NG なら null） */
export function envReasonOf(error: unknown, signal?: AbortSignal): string | null {
  if (error instanceof ProbeEnvError) return error.message;
  const msg = error instanceof Error ? error.message : String(error);
  if (signal?.aborted) {
    return msg.trim() ? `中断またはタイムアウトにより実行を打ち切りました: ${msg}` : "中断またはタイムアウトにより実行を打ち切りました";
  }
  return classifyEnvError(msg);
}

/** 検査項目一覧からケース結果を組み立てる */
export function finalizeCase(
  id: string,
  title: string,
  checks: ProbeCheck[],
  rawSummary: Record<string, unknown>,
  rawEvents?: unknown[],
): ProbeCaseResult {
  return {
    id,
    title,
    status: combineStatuses(checks.map((c) => c.status)),
    checks,
    rawSummary,
    ...(rawEvents ? { rawEvents } : {}),
  };
}

/** 全結果に伏せ字を掛けて整形済み JSON 文字列を生成する */
export function buildJsonReport(results: readonly ProviderProbeResult[], secrets: readonly string[]): string {
  const payload = {
    generatedAt: new Date().toISOString(),
    exitCode: exitCodeFor(results),
    results: redactSecrets(results, secrets),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

const statusMark = (status: ProbeCaseStatus): string => (status === "ok" ? "OK" : status === "fail" ? "NG" : "ENV");

/** 標準出力向けの日本語サマリー文字列を生成する（必ず伏せ字適用後に呼ぶ） */
export function formatReport(results: readonly ProviderProbeResult[], secrets: readonly string[] = []): string {
  const safe = redactSecrets(results, secrets);
  const lines: string[] = ["=== MCP 実機疎通プローブ結果 ==="];
  for (const r of safe) {
    lines.push(
      `\n[${statusMark(r.status)}] ${r.provider} (TESTED_VERSION=${r.testedVersion}, CLI=${r.cliVersion ?? "不明"}, model=${r.model ?? "既定"}, ${r.durationMs}ms)`,
    );
    if (r.envReason) lines.push(`  環境要因: ${r.envReason}`);
    for (const c of r.cases) {
      lines.push(`  - [${statusMark(c.status)}] ${c.id} (${c.title})`);
      for (const chk of c.checks) {
        lines.push(`      ${statusMark(chk.status)} ${chk.name}: ${chk.detail}`);
      }
      lines.push(`      rawSummary: ${JSON.stringify(c.rawSummary)}`);
    }
  }
  const code = exitCodeFor(safe);
  const summary = code === EXIT_OK ? "すべて合格 (0)" : code === EXIT_FAIL ? "判定 NG を検出 (1)" : "環境要因により未完了またはスキップあり (2)";
  lines.push(`\n総合判定: ${summary}`);
  return `${lines.join("\n")}\n`;
}
