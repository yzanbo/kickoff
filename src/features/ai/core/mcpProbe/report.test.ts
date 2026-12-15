// 秘密伏せ字・終了コード分類・visual tool_result 検証・CLI 引数解析の単体テスト
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import { permissionOnlyGate } from "@/features/ai/core/permissionMode";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { parseProbeArgs, probeUsageText, runProbeCli } from "./cli";
import { buildJsonReport, classifyEnvError, combineStatuses, envReasonOf, exitCodeFor, finalizeCase, formatReport, redactSecrets } from "./report";
import { startProbeServer } from "./server";
import {
  CORE_SERVER_NAME,
  EXIT_ENV,
  EXIT_FAIL,
  EXIT_OK,
  PROBE_OPEN_NOTE,
  PROBE_SHOW_VISUAL,
  ProbeEnvError,
  checkVisualToolResult,
  type ProviderProbeResult,
} from "./types";
import {
  EXPECTED_EXTERNAL,
  EXPECTED_EXTERNAL_PLAN,
  EXPECTED_MANUAL,
  EXPECTED_OPEN_NOTE,
  EXPECTED_SHOW_VISUAL,
  PROBE_PROMPTS,
  createProbeCallbacks,
  minimalTurnParams,
  raceWithSignal,
  verifyCoreAutoEvents,
} from "./verify";

function sampleResult(provider: ProviderProbeResult["provider"], status: ProviderProbeResult["status"]): ProviderProbeResult {
  return {
    provider,
    testedVersion: "1.0.0",
    cliVersion: "1.0.0",
    model: null,
    status,
    cases: [finalizeCase("case_1", "確認", [{ name: "chk", status, detail: "detail" }], { ok: status === "ok" })],
    durationMs: 12,
  };
}

test("checkVisualToolResult は show_visual 成功印と visual_id の欠落・不一致を検出する", () => {
  const ok = checkVisualToolResult("「図」を返答のこの位置に描きました。visual_id: v-abc12345", false, "v-abc12345");
  assert.equal(ok.ok, true);
  assert.equal(ok.visualId, "v-abc12345");

  assert.equal(checkVisualToolResult("エラー", true, "v-abc12345").ok, false);
  assert.equal(checkVisualToolResult("visual_id: v-abc12345", false, "v-abc12345").ok, false);
  assert.equal(checkVisualToolResult("を返答のこの位置に描きました。", false, "v-abc12345").ok, false);
  assert.equal(checkVisualToolResult("を返答のこの位置に描きました。visual_id: v-99999999", false, "v-abc12345").ok, false);
});

test("redactSecrets は既知トークン・Bearer・機密キー・ACP headers 形式をすべて伏せる", () => {
  const secretA = "tok_secret_alpha_12345";
  const secretB = "hook_secret_beta_67890";
  const input = {
    text: `Authorization: Bearer ${secretA} and raw=${secretB} (note: Bearer token label)`,
    prefixTest: "prefix sec_longer_value end",
    headers: { Authorization: `Bearer ${secretA}`, other: "safe" },
    acpHeaders: [{ name: "Authorization", value: `Bearer ${secretA}` }],
    env: { CODEX_HOOK_TOKEN: secretB, API_KEY: "key_xyz", PATH: "/usr/bin" },
  };
  const redacted = redactSecrets(input, ["sec", "sec_longer_value", secretA, secretB]);
  const serialized = JSON.stringify(redacted);
  assert.equal(serialized.includes(secretA), false);
  assert.equal(serialized.includes(secretB), false);
  assert.equal(serialized.includes("key_xyz"), false);
  assert.equal(redacted.prefixTest, "prefix [REDACTED] end");
  assert.match(redacted.text, /\(note: Bearer token label\)$/);
  assert.equal(redacted.headers.other, "safe");
  assert.equal(redacted.env.PATH, "/usr/bin");
  // 元のオブジェクトは破壊しない
  assert.equal(input.env.API_KEY, "key_xyz");
});

test("combineStatuses / exitCodeFor / classifyEnvError は 0 / 1 / 2 を正しく分類する", () => {
  assert.equal(combineStatuses(["ok", "ok"]), "ok");
  assert.equal(combineStatuses(["ok", "env"]), "env");
  assert.equal(combineStatuses(["ok", "env", "fail"]), "fail");
  assert.equal(combineStatuses([]), "env");

  assert.equal(exitCodeFor([sampleResult("agy", "ok"), sampleResult("codex", "ok")]), EXIT_OK);
  assert.equal(exitCodeFor([sampleResult("agy", "ok"), sampleResult("codex", "env")]), EXIT_ENV);
  assert.equal(exitCodeFor([sampleResult("agy", "env"), sampleResult("claude", "fail")]), EXIT_FAIL);

  assert.ok(classifyEnvError("spawn codex ENOENT")?.includes("見つかりません"));
  assert.ok(classifyEnvError("auth_required: please login")?.includes("未ログイン"));
  assert.ok(classifyEnvError("You have hit your limit for Claude")?.includes("利用枠"));
  assert.ok(classifyEnvError("Claude Code returned an error result: You've hit your weekly limit · resets Dec 16 at 8pm (Asia/Tokyo)")?.includes("利用枠"));
  assert.ok(classifyEnvError("Claude Code の利用枠上限に達しました")?.includes("利用枠"));
  assert.ok(classifyEnvError("Claude Code process aborted by user")?.includes("中断"));
  assert.ok(classifyEnvError("agy session/prompt が中断されました")?.includes("中断"));
  assert.ok(classifyEnvError("Operation not permitted")?.includes("サンドボックス"));
  assert.equal(classifyEnvError("sandbox schema mismatch"), null);
  assert.equal(classifyEnvError("unexpected schema mismatch"), null);

  assert.equal(envReasonOf(new ProbeEnvError("明示的な環境要因")), "明示的な環境要因");
  const aborted = new AbortController();
  aborted.abort();
  assert.ok(envReasonOf(new Error("raw failure"), aborted.signal)?.includes("中断"));
});

test("verifyCoreAutoEvents は tool_use・tool_result・visual_id 一致・誤分類・未呼び出しを判定する", () => {
  const envOut = verifyCoreAutoEvents([], []);
  assert.equal(envOut.status, "env");

  const okOut = verifyCoreAutoEvents(
    [
      { type: "tool_use", id: "t1", name: `mcp__${CORE_SERVER_NAME}__${PROBE_SHOW_VISUAL}`, input: { ...EXPECTED_SHOW_VISUAL } },
      { type: "tool_result", tool_use_id: "t1", content: "「プローブ図」を返答のこの位置に描きました。visual_id: v-prb00001", is_error: false },
      { type: "tool_use", id: "t2", name: `mcp__${CORE_SERVER_NAME}__${PROBE_OPEN_NOTE}`, input: { ...EXPECTED_OPEN_NOTE } },
      { type: "tool_result", tool_use_id: "t2", content: `ノートを開きました: ${EXPECTED_OPEN_NOTE.path}`, is_error: false },
    ],
    [
      { server: CORE_SERVER_NAME, tool: PROBE_SHOW_VISUAL, args: { ...EXPECTED_SHOW_VISUAL }, visualId: "v-prb00001", at: "2026-01-01T00:00:00Z" },
      { server: CORE_SERVER_NAME, tool: PROBE_OPEN_NOTE, args: { ...EXPECTED_OPEN_NOTE }, at: "2026-01-01T00:00:00Z" },
    ],
  );
  assert.equal(okOut.status, "ok");
  assert.equal(okOut.visualId, "v-prb00001");

  // Read の混在は許容し、Write や期待外コアツールは誤分類 NG にする
  const withReadOut = verifyCoreAutoEvents(
    [
      { type: "tool_use", id: "r0", name: "Read", input: { file_path: "/tmp/tools.json" } },
      { type: "tool_use", id: "t1", name: `mcp__${CORE_SERVER_NAME}__${PROBE_SHOW_VISUAL}`, input: { ...EXPECTED_SHOW_VISUAL } },
      { type: "tool_result", tool_use_id: "t1", content: "「プローブ図」を返答のこの位置に描きました。visual_id: v-prb00001", is_error: false },
      { type: "tool_use", id: "t2", name: `mcp__${CORE_SERVER_NAME}__${PROBE_OPEN_NOTE}`, input: { ...EXPECTED_OPEN_NOTE } },
      { type: "tool_result", tool_use_id: "t2", content: `ノートを開きました: ${EXPECTED_OPEN_NOTE.path}`, is_error: false },
    ],
    [
      { server: CORE_SERVER_NAME, tool: PROBE_SHOW_VISUAL, args: { ...EXPECTED_SHOW_VISUAL }, visualId: "v-prb00001", at: "2026-01-01T00:00:00Z" },
      { server: CORE_SERVER_NAME, tool: PROBE_OPEN_NOTE, args: { ...EXPECTED_OPEN_NOTE }, at: "2026-01-01T00:00:00Z" },
    ],
  );
  assert.equal(withReadOut.status, "ok");

  const missingResult = verifyCoreAutoEvents(
    [
      { type: "tool_use", id: "t1", name: `mcp__${CORE_SERVER_NAME}__${PROBE_SHOW_VISUAL}`, input: { ...EXPECTED_SHOW_VISUAL } },
      { type: "tool_result", tool_use_id: "t1", content: "図を描きました", is_error: false },
      { type: "tool_use", id: "t2", name: `mcp__${CORE_SERVER_NAME}__${PROBE_OPEN_NOTE}`, input: { ...EXPECTED_OPEN_NOTE } },
      { type: "tool_result", tool_use_id: "t2", content: `ノートを開きました: ${EXPECTED_OPEN_NOTE.path}`, is_error: false },
    ],
    [
      { server: CORE_SERVER_NAME, tool: PROBE_SHOW_VISUAL, args: { ...EXPECTED_SHOW_VISUAL }, visualId: "v-prb00001", at: "2026-01-01T00:00:00Z" },
      { server: CORE_SERVER_NAME, tool: PROBE_OPEN_NOTE, args: { ...EXPECTED_OPEN_NOTE }, at: "2026-01-01T00:00:00Z" },
    ],
  );
  assert.equal(missingResult.status, "fail");

  const reversedOrder = verifyCoreAutoEvents(
    [
      { type: "tool_result", tool_use_id: "t1", content: "「プローブ図」を返答のこの位置に描きました。visual_id: v-prb00001", is_error: false },
      { type: "tool_use", id: "t1", name: `mcp__${CORE_SERVER_NAME}__${PROBE_SHOW_VISUAL}`, input: { ...EXPECTED_SHOW_VISUAL } },
      { type: "tool_use", id: "t2", name: `mcp__${CORE_SERVER_NAME}__${PROBE_OPEN_NOTE}`, input: { ...EXPECTED_OPEN_NOTE } },
      { type: "tool_result", tool_use_id: "t2", content: `ノートを開きました: ${EXPECTED_OPEN_NOTE.path}`, is_error: false },
    ],
    [
      { server: CORE_SERVER_NAME, tool: PROBE_SHOW_VISUAL, args: { ...EXPECTED_SHOW_VISUAL }, visualId: "v-prb00001", at: "2026-01-01T00:00:00Z" },
      { server: CORE_SERVER_NAME, tool: PROBE_OPEN_NOTE, args: { ...EXPECTED_OPEN_NOTE }, at: "2026-01-01T00:00:00Z" },
    ],
  );
  assert.equal(reversedOrder.status, "fail");

  const duplicateIdAndWrite = verifyCoreAutoEvents(
    [
      { type: "tool_use", id: "dup", name: `mcp__${CORE_SERVER_NAME}__${PROBE_SHOW_VISUAL}`, input: { ...EXPECTED_SHOW_VISUAL } },
      { type: "tool_result", tool_use_id: "dup", content: "「プローブ図」を返答のこの位置に描きました。visual_id: v-prb00001", is_error: false },
      { type: "tool_use", id: "dup", name: `mcp__${CORE_SERVER_NAME}__${PROBE_OPEN_NOTE}`, input: { ...EXPECTED_OPEN_NOTE } },
      { type: "tool_result", tool_use_id: "dup", content: "別出力", is_error: false },
      { type: "tool_use", id: "w1", name: "Write", input: { file_path: "x" } },
    ],
    [
      { server: CORE_SERVER_NAME, tool: PROBE_SHOW_VISUAL, args: { ...EXPECTED_SHOW_VISUAL }, visualId: "v-prb00001", at: "2026-01-01T00:00:00Z" },
      { server: CORE_SERVER_NAME, tool: PROBE_OPEN_NOTE, args: { ...EXPECTED_OPEN_NOTE }, at: "2026-01-01T00:00:00Z" },
    ],
  );
  assert.equal(duplicateIdAndWrite.status, "fail");
  assert.equal(duplicateIdAndWrite.checks.find((c) => c.name === "no_misclassification")?.status, "fail");
  assert.equal(duplicateIdAndWrite.checks.find((c) => c.name === "open_note_roundtrip")?.status, "fail");
});

test("parseProbeArgs と runProbeCli は引数解析・レポート伏せ字出力・一時フォルダ片付けを行う", async () => {
  assert.deepEqual(parseProbeArgs([]), {
    targets: ["agy", "codex", "claude"],
    model: null,
    out: null,
    timeoutMs: 120_000,
    help: false,
  });
  assert.deepEqual(parseProbeArgs(["--", "claude", "--model", "claude-haiku-4-5", "--out=/tmp/r.json", "--timeout", "5000"]), {
    targets: ["claude"],
    model: "claude-haiku-4-5",
    out: "/tmp/r.json",
    timeoutMs: 5000,
    help: false,
  });
  assert.equal(parseProbeArgs(["--help"]).help, true);
  assert.throws(() => parseProbeArgs(["unknown-ai"]), /不明なプロバイダー/);
  assert.throws(() => parseProbeArgs(["--timeout", "0"]), /整数/);
  assert.throws(() => parseProbeArgs(["--timeout", "430000000"]), /以下/);
  assert.throws(() => parseProbeArgs(["--out="]), /空でない出力パス/);
  assert.throws(() => parseProbeArgs(["--model", "  "]), /空でないモデル名/);
  assert.match(probeUsageText(), /probe:mcp/);

  let helpOut = "";
  assert.equal(await runProbeCli(parseProbeArgs(["--help"]), { writeStdout: (t) => { helpOut += t; }, registerSignals: false }), EXIT_OK);
  assert.match(helpOut, /使い方:/);

  const dir = tempDir();
  const outPath = path.join(dir, "out", "report.json");
  let capturedCwd = "";
  let stdout = "";
  let capturedSecrets: readonly string[] = [];

  const code = await runProbeCli(parseProbeArgs(["codex", "--out", outPath]), {
    registerSignals: false,
    writeStdout: (text) => {
      stdout += text;
    },
    startServer: async () => {
      const server = await startProbeServer();
      capturedSecrets = server.secrets;
      return server;
    },
    runners: {
      codex: async (server, opts) => {
        capturedCwd = opts.cwd;
        assert.equal(opts.cwd, fs.realpathSync(opts.cwd));
        assert.equal(fs.existsSync(opts.cwd), true);
        const { callbacks, events, approvals } = createProbeCallbacks(async () => ({ action: "deny", message: "" }));
        const gate = permissionOnlyGate({ cb: callbacks, signal: opts.signal, permissionMode: "default" });
        const params = minimalTurnParams({
          cwd: opts.cwd,
          prompt: PROBE_PROMPTS.coreApproval,
          permissionMode: "default",
          gate,
          tools: [server.coreEndpoint],
        });
        assert.equal(params.tools?.length, 1);
        assert.equal(approvals.length, 0);
        assert.equal(events.length, 0);
        assert.match(PROBE_PROMPTS.externalDefault, new RegExp(EXPECTED_EXTERNAL.path));
        assert.match(PROBE_PROMPTS.externalPlan, new RegExp(EXPECTED_EXTERNAL_PLAN.path));
        assert.match(PROBE_PROMPTS.coreApproval, new RegExp(EXPECTED_MANUAL.reason));

        return {
          provider: "codex",
          testedVersion: "0.177.4",
          cliVersion: "0.177.4",
          model: opts.model,
          status: "ok",
          cases: [
            finalizeCase(
              "core_auto",
              "コア自動許可",
              [{ name: "auth_redaction", status: "ok", detail: "ok" }],
              { header: server.coreEndpoint.headers.Authorization },
            ),
          ],
          durationMs: 10,
        };
      },
    },
  });

  onTestFinished(() => {
    if (capturedCwd && fs.existsSync(capturedCwd)) fs.rmSync(capturedCwd, { recursive: true, force: true });
  });

  assert.equal(code, EXIT_OK);
  assert.equal(fs.existsSync(capturedCwd), false);
  const jsonText = fs.readFileSync(outPath, "utf8");
  for (const s of capturedSecrets) {
    assert.equal(stdout.includes(s), false);
    assert.equal(jsonText.includes(s), false);
  }
  assert.match(formatReport([sampleResult("agy", "ok")], capturedSecrets), /総合判定: すべて合格 \(0\)/);
  assert.match(buildJsonReport([sampleResult("agy", "ok")], capturedSecrets), /"exitCode": 0/);
});

test("runProbeCli は起動/停止失敗時の一時フォルダ後片付け・中断 EXIT_ENV・--out 失敗時 stdout を保つ", async () => {
  const tmpRoot = fs.realpathSync(os.tmpdir());
  const beforeTmp = new Set(fs.readdirSync(tmpRoot).filter((n) => n.startsWith("kickoff-mcp-probe-")));
  await assert.rejects(
    runProbeCli(parseProbeArgs(["codex"]), {
      registerSignals: false,
      startServer: async () => {
        throw new Error("bind failed");
      },
    }),
    /bind failed/,
  );
  const afterTmp = fs.readdirSync(tmpRoot).filter((n) => n.startsWith("kickoff-mcp-probe-"));
  assert.deepEqual(afterTmp.filter((n) => !beforeTmp.has(n)), []);

  // server.close() 失敗時でも cwd を消し、--out 先書込失敗でも stdout が出力済みで、raceWithSignal 中断が EXIT_ENV になる
  const dir = tempDir({ real: true });
  let capturedCwd = "";
  let stdout = "";
  await assert.rejects(
    runProbeCli(parseProbeArgs(["codex", "--out", dir]), {
      registerSignals: false,
      writeStdout: (t) => { stdout += t; },
      startServer: async () => {
        const s = await startProbeServer();
        return {
          ...s,
          async close() {
            await s.close();
            throw new Error("close failed");
          },
        };
      },
      runners: {
        codex: async (_s, opts) => {
          capturedCwd = opts.cwd;
          const ac = new AbortController();
          ac.abort();
          await raceWithSignal(new Promise(() => {}), ac.signal, 1000, "test");
          return sampleResult("codex", "ok");
        },
      },
    }),
    /close failed/,
  );
  assert.equal(fs.existsSync(capturedCwd), false);
  assert.match(stdout, /総合判定: 環境要因により未完了またはスキップあり \(2\)/);

  const envCode = await runProbeCli(parseProbeArgs(["codex"]), {
    registerSignals: false,
    writeStdout: () => {},
    runners: {
      codex: async () => {
        throw new ProbeEnvError("未ログイン");
      },
    },
  });
  assert.equal(envCode, EXIT_ENV);
});
