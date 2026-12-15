// MCP 実機疎通プローブの CLI 入口（引数解析・一時作業フォルダ管理・シグナル処理・結果出力）
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runAgyProbe } from "./agy";
import { runCodexProbe } from "./codex";
import { buildJsonReport, classifyEnvError, exitCodeFor, formatReport } from "./report";
import { startProbeServer, type ProbeServer } from "./server";
import {
  EXIT_ENV,
  EXIT_OK,
  PROBE_TARGETS,
  type ProbeRunOptions,
  type ProbeTarget,
  type ProviderProbeResult,
} from "./types";

/** 1 プロバイダーあたりの実行関数型 */
export type ProbeRunner = (server: ProbeServer, opts: ProbeRunOptions) => Promise<ProviderProbeResult>;

/** 解析済みの CLI 引数 */
export interface ParsedProbeArgs {
  targets: ProbeTarget[];
  model: string | null;
  out: string | null;
  timeoutMs: number;
  help: boolean;
}

const DEFAULT_TIMEOUT_MS = 120_000;

/** 使い方ヘルプ文字列 */
export function probeUsageText(): string {
  return [
    "使い方: npm run probe:mcp -- [agy|codex|claude|all] [オプション]",
    "",
    "オプション:",
    "  --provider <target>  対象プロバイダー（agy / codex / claude / all。省略時は全 3 AI）",
    "  --model <name>       プローブで使うモデルを上書き（枠切れ回避など）",
    "  --out <path>         秘密伏せ字済みの詳細レポート JSON の出力先",
    `  --timeout <ms>       1 プロバイダーあたりのタイムアウト（既定 ${DEFAULT_TIMEOUT_MS}ms）`,
    "  -h, --help           この使い方を表示",
    "",
    "終了コード: 0 = 全 OK / 1 = プロトコル・判定 NG / 2 = 環境要因（未導入・未ログイン・枠切れ等）",
  ].join("\n");
}

function addTarget(targets: ProbeTarget[], raw: string): void {
  if (raw === "all") {
    for (const t of PROBE_TARGETS) {
      if (!targets.includes(t)) targets.push(t);
    }
    return;
  }
  if ((PROBE_TARGETS as readonly string[]).includes(raw)) {
    const t = raw as ProbeTarget;
    if (!targets.includes(t)) targets.push(t);
    return;
  }
  throw new Error(`不明なプロバイダー指定です: ${raw}（agy / codex / claude / all のいずれかを指定してください）`);
}

/** CLI 引数を解析する */
export function parseProbeArgs(argv: readonly string[]): ParsedProbeArgs {
  const targets: ProbeTarget[] = [];
  let model: string | null = null;
  let out: string | null = null;
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  let help = false;

  const takeValue = (flag: string, inline: string | undefined, next: string | undefined, advance: () => void): string => {
    if (inline !== undefined) return inline;
    if (next === undefined || next.startsWith("-")) throw new Error(`${flag} には値が必要です`);
    advance();
    return next;
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "-h" || arg === "--help") {
      help = true;
      continue;
    }
    const eq = arg.indexOf("=");
    const flag = eq >= 0 ? arg.slice(0, eq) : arg;
    const inline = eq >= 0 ? arg.slice(eq + 1) : undefined;

    if (flag === "--provider") {
      addTarget(targets, takeValue(flag, inline, argv[i + 1], () => { i++; }));
    } else if (flag === "--model") {
      const value = takeValue(flag, inline, argv[i + 1], () => { i++; });
      model = value.trim() || null;
    } else if (flag === "--out") {
      const value = takeValue(flag, inline, argv[i + 1], () => { i++; });
      out = value.trim() || null;
    } else if (flag === "--timeout") {
      const raw = takeValue(flag, inline, argv[i + 1], () => { i++; });
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`--timeout は正の整数（ミリ秒）で指定してください: ${raw}`);
      timeoutMs = parsed;
    } else if (arg.startsWith("-")) {
      throw new Error(`不明なオプションです: ${arg}`);
    } else {
      addTarget(targets, arg);
    }
  }

  return {
    targets: targets.length > 0 ? targets : [...PROBE_TARGETS],
    model,
    out,
    timeoutMs,
    help,
  };
}

function unimplementedRunner(provider: ProbeTarget): ProbeRunner {
  return async () => ({
    provider,
    testedVersion: "unknown",
    cliVersion: null,
    model: null,
    status: "env",
    envReason: `${provider} プローブは未実装です`,
    cases: [],
    durationMs: 0,
  });
}

const DEFAULT_RUNNERS: Record<ProbeTarget, ProbeRunner> = {
  agy: runAgyProbe,
  codex: runCodexProbe,
  claude: unimplementedRunner("claude"),
};

/** 仮サーバーと空の一時作業フォルダを用意し、対象プロバイダーのプローブを実行して後片付けする */
export async function runProbeCli(
  args: ParsedProbeArgs,
  deps: {
    runners?: Partial<Record<ProbeTarget, ProbeRunner>>;
    startServer?: () => Promise<ProbeServer>;
    writeStdout?: (text: string) => void;
    registerSignals?: boolean;
  } = {},
): Promise<0 | 1 | 2> {
  const writeStdout = deps.writeStdout ?? ((text) => process.stdout.write(text));
  if (args.help) {
    writeStdout(`${probeUsageText()}\n`);
    return EXIT_OK;
  }

  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "kickoff-mcp-probe-"));
  const server = await (deps.startServer ?? startProbeServer)();
  const controller = new AbortController();
  const onSignal = () => controller.abort();
  const useSignals = deps.registerSignals ?? true;
  if (useSignals) {
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);
  }

  const runners = { ...DEFAULT_RUNNERS, ...deps.runners };
  const results: ProviderProbeResult[] = [];
  try {
    for (const target of args.targets) {
      if (controller.signal.aborted) {
        results.push({
          provider: target,
          testedVersion: "unknown",
          cliVersion: null,
          model: args.model,
          status: "env",
          envReason: "中断シグナルを受信したためスキップしました",
          cases: [],
          durationMs: 0,
        });
        continue;
      }
      server.clearRecords();
      const started = Date.now();
      const targetController = new AbortController();
      const abortFromParent = () => targetController.abort();
      controller.signal.addEventListener("abort", abortFromParent, { once: true });
      const timer = setTimeout(() => targetController.abort(), args.timeoutMs);
      try {
        const res = await runners[target](server, {
          cwd,
          model: args.model,
          timeoutMs: args.timeoutMs,
          signal: targetController.signal,
        });
        results.push(res);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const envReason = classifyEnvError(msg);
        results.push({
          provider: target,
          testedVersion: "unknown",
          cliVersion: null,
          model: args.model,
          status: envReason ? "env" : "fail",
          ...(envReason ? { envReason } : {}),
          cases: [
            {
              id: "runner_error",
              title: "プローブ実行",
              status: envReason ? "env" : "fail",
              checks: [{ name: "runner", status: envReason ? "env" : "fail", detail: msg }],
              rawSummary: { error: msg },
            },
          ],
          durationMs: Date.now() - started,
        });
      } finally {
        clearTimeout(timer);
        controller.signal.removeEventListener("abort", abortFromParent);
      }
    }

    if (args.out) {
      const outPath = path.resolve(args.out);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, buildJsonReport(results, server.secrets), "utf8");
    }
    writeStdout(formatReport(results, server.secrets));
    return exitCodeFor(results);
  } finally {
    if (useSignals) {
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
    }
    await server.close();
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  try {
    const parsed = parseProbeArgs(process.argv.slice(2));
    const code = await runProbeCli(parsed);
    process.exit(code);
  } catch (e) {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    process.stderr.write(`${probeUsageText()}\n`);
    process.exit(EXIT_ENV);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main();
}
