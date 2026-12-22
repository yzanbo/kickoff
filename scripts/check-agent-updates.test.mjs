import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, vi } from "vitest";
import { tempDir } from "../src/foundation/core/testing/tempDir.ts";
import {
  checkAgentUpdates,
  hookContext,
  hookOutput,
  needsFetch,
  readAgyTestedVersion,
  shouldNotify,
} from "./check-agent-updates.mjs";
import { UNREADABLE_DEPRECATIONS_NOTICE } from "./openai-deprecations.mjs";

const DEPRECATIONS_URL = "https://developers.openai.com/api/docs/deprecations.md";

const SAMPLE_DEPRECATIONS_MD = `## Upcoming deprecations

| Shutdown date | Affected model | Status | Recommended replacement | Notice date |
| --- | --- | --- | --- | --- |
| **Feb 26, 2027** | \`gpt-4o-transcribe\`, \`whisper-1\` | Upcoming | \`gpt-live-transcribe\` or [\`gpt-transcribe\`](/api/docs/models/gpt-transcribe) | Aug 26, 2026 |

## Past deprecations

| Shutdown date | Affected model or feature | Listed replacement | Notice date |
| --- | --- | --- | --- |
| **Mar 26, 2026** | \`gpt-4-0314\` | \`gpt-4o\` | Jun 6, 2024 |
`;

function setupSdkRoot(claudeVersion = "2.1.326") {
  const root = tempDir();
  const sdk = path.join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk");
  mkdirSync(sdk, { recursive: true });
  writeFileSync(path.join(sdk, "package.json"), JSON.stringify({ claudeCodeVersion: claudeVersion }));
  return root;
}

const at = (s) => Date.parse(s);

test("聞き直すのは、覚えがないか 24 時間たったときだけ", () => {
  const now = at("2026-11-10T12:00:00Z");
  assert.equal(needsFetch({}, now), true);
  assert.equal(needsFetch({ latest: "2.1.322", checked_at: "2026-11-10T01:00:00Z" }, now), false);
  assert.equal(needsFetch({ latest: "2.1.322", checked_at: "2026-11-09T11:59:00Z" }, now), true);
});

test("失敗したあとは 1 時間あけて聞き直す。聞く先（Codex の入れ方）が変わったらすぐ聞き直す", () => {
  const now = at("2026-11-10T12:00:00Z");
  assert.equal(needsFetch({ failed_at: "2026-11-10T11:30:00Z" }, now), false);
  assert.equal(needsFetch({ failed_at: "2026-11-10T10:59:00Z" }, now), true);
  const fresh = { key: "brew_cask", latest: "0.169.0", checked_at: "2026-11-10T11:00:00Z" };
  assert.equal(needsFetch(fresh, now, "brew_cask"), false);
  assert.equal(needsFetch(fresh, now, "npm"), true);
});

test("手元より新しい版があるときだけ知らせる", () => {
  const now = at("2026-11-10T12:00:00Z");
  assert.equal(shouldNotify({ local: "2.1.322", latest: "2.1.323", now, hook: true }), true);
  assert.equal(shouldNotify({ local: "2.1.322", latest: "2.1.322", now, hook: true }), false);
  assert.equal(shouldNotify({ local: "2.1.323", latest: "2.1.322", now, hook: true }), false);
  assert.equal(shouldNotify({ local: "2.1.322", latest: undefined, now, hook: true }), false);
});

test("フックでは同じ版を 1 日 1 回まで。翌日・別の版ならまた知らせる。ターミナルではいつも知らせる", () => {
  const notified = { version: "2.1.323", at: new Date(2026, 10, 10, 9, 0).toISOString() };
  const later = new Date(2026, 10, 10, 9, 30).getTime();
  const nextDay = new Date(2026, 10, 11, 9, 0).getTime();
  assert.equal(shouldNotify({ local: "2.1.322", latest: "2.1.323", notified, now: later, hook: true }), false);
  assert.equal(shouldNotify({ local: "2.1.322", latest: "2.1.323", notified, now: nextDay, hook: true }), true);
  assert.equal(shouldNotify({ local: "2.1.322", latest: "2.1.324", notified, now: later, hook: true }), true);
  assert.equal(shouldNotify({ local: "2.1.322", latest: "2.1.323", notified, now: later, hook: false }), true);
});

test("フックの出力は SessionStart の additionalContext で、知らせる AI の文をつなぐ（3 AI とも probe:mcp と TESTED_VERSION を案内）", () => {
  const out = JSON.parse(
    hookOutput([
      hookContext("claude", "2.1.322", "2.1.323"),
      hookContext("codex", "0.169.0", "0.170.0", "brew upgrade --cask codex", "Homebrew の cask"),
      hookContext("agy", "1.5.24", "1.5.25", "brew upgrade --cask antigravity-cli", "Homebrew の cask"),
    ]),
  );
  assert.equal(out.hookSpecificOutput.hookEventName, "SessionStart");
  assert.match(out.hookSpecificOutput.additionalContext, /2\.1\.322 → 最新 2\.1\.323.*npm install.*npm run probe:mcp -- claude.*npm run probe:compact.*claude\/wire\.ts.*TESTED_VERSION/);
  assert.match(out.hookSpecificOutput.additionalContext, /Codex に新しい版.*0\.169\.0 → 最新 0\.170\.0.*brew upgrade --cask codex.*npm run probe:mcp -- codex.*npm run probe:sessions -- codex.*codex\/protocol\.ts.*TESTED_VERSION/);
  assert.match(out.hookSpecificOutput.additionalContext, /agy）に.*確かめた 1\.5\.24 → 最新 1\.5\.25.*npm run probe:mcp -- agy.*npm run probe:sessions -- agy.*gemini\/provider\.ts.*TESTED_VERSION/);
});

test("Codex: 入れ方の聞く先に問い合わせ、新しい版があればフックで知らせて 1 日 1 回までに覚える", async () => {
  const root = tempDir();
  const sdk = path.join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk");
  mkdirSync(sdk, { recursive: true });
  writeFileSync(path.join(sdk, "package.json"), JSON.stringify({ claudeCodeVersion: "2.1.326" }));
  const codex = path.join(root, "Caskroom", "codex", "0.169.0", "bin", "codex");
  mkdirSync(path.dirname(codex), { recursive: true });
  writeFileSync(codex, "#!/bin/sh\necho 'codex-cli 0.169.0'\n");
  chmodSync(codex, 0o755);
  const asked = [];
  vi.stubGlobal("fetch", async (url) => {
    asked.push(String(url));
    const body = String(url).includes("formulae.brew.sh") ? { version: "0.170.0" } : { claudeCodeVersion: "2.1.326" };
    return new Response(JSON.stringify(body), { status: 200 });
  });
  const now = at("2026-11-18T03:00:00Z");
  const out = await checkAgentUpdates({ hook: true, start: root, now, codexPath: codex, deprecationsUrl: null });
  assert.ok(out);
  const context = JSON.parse(out).hookSpecificOutput.additionalContext;
  assert.match(context, /Codex に新しい版.*0\.169\.0 → 最新 0\.170\.0/);
  assert.doesNotMatch(context, /Claude Code/);
  assert.ok(asked.includes("https://formulae.brew.sh/api/cask/codex.json"));
  // 同じ日の 2 回目のフックは黙る（ターミナルの 1 行は出す）
  assert.equal(await checkAgentUpdates({ hook: true, start: root, now: now + 60_000, codexPath: codex, deprecationsUrl: null }), null);
  assert.match(await checkAgentUpdates({ start: root, now: now + 60_000, codexPath: codex, deprecationsUrl: null }), /Codex 0\.170\.0 が出ています（いま 0\.169\.0）/);
});

test("agy: Kickoff で確かめた版（TESTED_VERSION）より新しい版が Homebrew の cask に出たら、手元の入れ方の上げ方で知らせる", async () => {
  const root = tempDir();
  const sdk = path.join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk");
  mkdirSync(sdk, { recursive: true });
  writeFileSync(path.join(sdk, "package.json"), JSON.stringify({ claudeCodeVersion: "2.1.326" }));
  const agy = path.join(root, "Caskroom", "antigravity-cli", "1.5.24,1", ".homebrew-command-wrappers", "agy");
  mkdirSync(path.dirname(agy), { recursive: true });
  writeFileSync(agy, "");
  const asked = [];
  vi.stubGlobal("fetch", async (url) => {
    asked.push(String(url));
    const body = String(url).includes("antigravity-cli") ? { version: "1.5.25,5270640559783936" } : { claudeCodeVersion: "2.1.326" };
    return new Response(JSON.stringify(body), { status: 200 });
  });
  const now = at("2026-12-05T03:00:00Z");
  const out = await checkAgentUpdates({ hook: true, start: root, now, codexPath: null, agyPath: agy, agyTested: "1.5.24", deprecationsUrl: null });
  assert.ok(out);
  const context = JSON.parse(out).hookSpecificOutput.additionalContext;
  assert.match(context, /agy）に、Kickoff で確かめた版より新しい版.*確かめた 1\.5\.24 → 最新 1\.5\.25.*brew upgrade --cask antigravity-cli.*TESTED_VERSION を直す/);
  assert.ok(asked.includes("https://formulae.brew.sh/api/cask/antigravity-cli.json"));
  // 確かめた版が最新なら黙る。ターミナルの 1 行は確かめた版と比べる
  assert.equal(await checkAgentUpdates({ start: root, now: now + 60_000, codexPath: null, agyPath: agy, agyTested: "1.5.25", deprecationsUrl: null }), null);
  assert.match(await checkAgentUpdates({ start: root, now: now + 60_000, codexPath: null, agyPath: null, agyTested: "1.5.24", deprecationsUrl: null }), /Antigravity CLI（agy）1\.5\.25 が出ています（Kickoff で確かめたのは 1\.5\.24）.*brew upgrade --cask antigravity-cli/);
});

test("agy の確かめた版は gemini/provider.ts の TESTED_VERSION の行から読む（読めなければ知らせない）", () => {
  // 機能の中は入口からしか読めないので、宣言の行そのものと見比べる
  const root = path.join(import.meta.dirname, "..");
  const tested = readAgyTestedVersion(root);
  assert.ok(tested);
  const source = readFileSync(path.join(root, "src/features/ai/core/providers/gemini/provider.ts"), "utf8");
  assert.ok(source.includes(`export const TESTED_VERSION = "${tested}";`));
  assert.equal(readAgyTestedVersion(tempDir()), null);
});

test("Claude と Codex の TESTED_VERSION 宣言ファイルが存在し、宣言行と通知先パスが一致する", () => {
  const root = path.join(import.meta.dirname, "..");
  const claudeRel = "src/features/ai/core/providers/claude/wire.ts";
  const codexRel = "src/features/ai/core/providers/codex/protocol.ts";
  for (const rel of [claudeRel, codexRel]) {
    const source = readFileSync(path.join(root, rel), "utf8");
    assert.match(source, /^export const TESTED_VERSION = "[^"]+";$/m);
  }
  assert.ok(hookContext("claude", "1", "2").includes(claudeRel));
  assert.ok(hookContext("codex", "1", "2", "cmd", "src").includes(codexRel));
});

test("OpenAI 停止日: 表の行を覚え、同じ日の 2 回目のフックは黙り、ターミナルの 1 行・翌日・モデル差し替え後に正しく動く", async () => {
  const root = setupSdkRoot();
  vi.stubGlobal("fetch", async (url) => {
    if (String(url) === DEPRECATIONS_URL) return new Response(SAMPLE_DEPRECATIONS_MD, { status: 200 });
    return new Response(JSON.stringify({ claudeCodeVersion: "2.1.326" }), { status: 200 });
  });
  const day1 = new Date(2026, 11, 15, 9, 0).getTime();
  const base = { start: root, codexPath: null, agyTested: null };

  const out = await checkAgentUpdates({ ...base, hook: true, now: day1, openaiModels: ["gpt-4o-transcribe"] });
  assert.ok(out);
  const context = JSON.parse(out).hookSpecificOutput.additionalContext;
  assert.match(context, /gpt-4o-transcribe.*2027-02-26 に止まります（あと 73 日。後継: gpt-live-transcribe or gpt-transcribe/);
  assert.match(context, /src\/shared\/voice\/openaiModels\.ts/);

  // 覚えには表の全行が入るため、同じキャッシュのまま gpt-transcribe に替えれば即座に黙る
  assert.equal(
    await checkAgentUpdates({ ...base, hook: true, now: day1 + 60_000, openaiModels: ["gpt-transcribe"] }),
    null,
  );
  // 同じ日の 2 回目のフックは黙り、ターミナル（hook: false）は 1 行で出す
  assert.equal(
    await checkAgentUpdates({ ...base, hook: true, now: day1 + 60_000, openaiModels: ["gpt-4o-transcribe"] }),
    null,
  );
  const line = await checkAgentUpdates({ ...base, hook: false, now: day1 + 60_000, openaiModels: ["gpt-4o-transcribe"] });
  assert.match(line, /^`gpt-4o-transcribe`（OpenAI の文字起こし）は 2027-02-26 に止まります（あと 73 日。後継: gpt-live-transcribe or gpt-transcribe）。/);

  // 翌日はフックでも再び知らせる
  const day2 = new Date(2026, 11, 16, 9, 0).getTime();
  const nextOut = await checkAgentUpdates({ ...base, hook: true, now: day2, openaiModels: ["gpt-4o-transcribe"] });
  assert.ok(nextOut);
  assert.match(JSON.parse(nextOut).hookSpecificOutput.additionalContext, /あと 72 日/);
});

test("OpenAI 停止日: 初回取得失敗は黙り、2 日目に取れなくても前の行で知らせ続けて 1 時間後に聞き直す", async () => {
  const emptyRoot = setupSdkRoot();
  vi.stubGlobal("fetch", async (url) => {
    if (String(url) === DEPRECATIONS_URL) return new Response("error", { status: 503 });
    return new Response(JSON.stringify({ claudeCodeVersion: "2.1.326" }), { status: 200 });
  });
  const day1 = new Date(2026, 11, 15, 9, 0).getTime();
  assert.equal(await checkAgentUpdates({ hook: true, start: emptyRoot, now: day1, codexPath: null, agyTested: null, openaiModels: ["gpt-4o-transcribe"] }), null);

  const root = setupSdkRoot();
  let failDeprecations = false;
  let depFetchCount = 0;
  vi.stubGlobal("fetch", async (url) => {
    if (String(url) === DEPRECATIONS_URL) {
      depFetchCount++;
      if (failDeprecations) return new Response("unavailable", { status: 503 });
      return new Response(SAMPLE_DEPRECATIONS_MD, { status: 200 });
    }
    return new Response(JSON.stringify({ claudeCodeVersion: "2.1.326" }), { status: 200 });
  });
  const base = { start: root, codexPath: null, agyTested: null, openaiModels: ["gpt-4o-transcribe"] };
  assert.ok(await checkAgentUpdates({ ...base, hook: true, now: day1 }));
  assert.equal(depFetchCount, 1);

  failDeprecations = true;
  const day2 = new Date(2026, 11, 16, 10, 0).getTime();
  const fallbackOut = await checkAgentUpdates({ ...base, hook: true, now: day2 });
  assert.equal(depFetchCount, 2);
  assert.ok(fallbackOut);
  const ctx = JSON.parse(fallbackOut).hookSpecificOutput.additionalContext;
  assert.match(ctx, /gpt-4o-transcribe.*2027-02-26/);
  assert.doesNotMatch(ctx, /読めなくなりました/);

  // 失敗から 1 時間未満は聞き直さず、1 時間を過ぎたら聞き直す
  await checkAgentUpdates({ ...base, hook: false, now: day2 + 30 * 60_000 });
  assert.equal(depFetchCount, 2);
  failDeprecations = false;
  await checkAgentUpdates({ ...base, hook: false, now: day2 + 61 * 60_000 });
  assert.equal(depFetchCount, 3);
});

test("OpenAI 停止日: 表が読めないときは警告を 24 時間覚え、停止日当日は止まりましたの文になる", async () => {
  const root = setupSdkRoot();
  let depFetchCount = 0;
  vi.stubGlobal("fetch", async (url) => {
    if (String(url) === DEPRECATIONS_URL) {
      depFetchCount++;
      return new Response("<html>changed</html>", { status: 200 });
    }
    return new Response(JSON.stringify({ claudeCodeVersion: "2.1.326" }), { status: 200 });
  });
  const day1 = new Date(2026, 11, 15, 9, 0).getTime();
  const base = { start: root, codexPath: null, agyTested: null, openaiModels: ["gpt-transcribe"] };
  const warnHook = await checkAgentUpdates({ ...base, hook: true, now: day1 });
  assert.equal(JSON.parse(warnHook).hookSpecificOutput.additionalContext, UNREADABLE_DEPRECATIONS_NOTICE);
  assert.equal(await checkAgentUpdates({ ...base, hook: true, now: day1 + 2 * 3600_000 }), null);
  assert.equal(await checkAgentUpdates({ ...base, hook: false, now: day1 + 2 * 3600_000 }), UNREADABLE_DEPRECATIONS_NOTICE);
  assert.equal(depFetchCount, 1);

  const rootStopped = setupSdkRoot();
  vi.stubGlobal("fetch", async (url) => {
    if (String(url) === DEPRECATIONS_URL) return new Response(SAMPLE_DEPRECATIONS_MD, { status: 200 });
    return new Response(JSON.stringify({ claudeCodeVersion: "2.1.326" }), { status: 200 });
  });
  const shutdownDay = new Date(2027, 1, 26, 9, 0).getTime();
  const stoppedHook = await checkAgentUpdates({
    hook: true,
    start: rootStopped,
    now: shutdownDay,
    codexPath: null,
    agyTested: null,
    openaiModels: ["gpt-4o-transcribe"],
  });
  assert.match(
    JSON.parse(stoppedHook).hookSpecificOutput.additionalContext,
    /^`gpt-4o-transcribe` は 2027-02-26 に止まりました。OpenAI の音声入力は失敗します/,
  );
  const stoppedLine = await checkAgentUpdates({
    hook: false,
    start: rootStopped,
    now: shutdownDay,
    codexPath: null,
    agyTested: null,
    openaiModels: ["gpt-4o-transcribe"],
  });
  assert.match(stoppedLine, /^`gpt-4o-transcribe`（OpenAI の文字起こし）は 2027-02-26 に止まりました。OpenAI の音声入力は失敗します/);
});

test("OpenAI 停止日: 停止日が延びたら同じ日でも別件として再通知し、CLI 更新とも結合して出せる", async () => {
  // A6: 同じ日に停止日が延びたとき、新キー model@新日付 でフック再通知される
  const root = setupSdkRoot();
  const extendedMd = SAMPLE_DEPRECATIONS_MD.replace("**Feb 26, 2027**", "**Jun 1, 2027**");
  const cacheDir = path.join(root, "node_modules", ".cache", "kickoff");
  mkdirSync(cacheDir, { recursive: true });
  const day1 = new Date(2026, 11, 15, 9, 0).getTime();
  writeFileSync(
    path.join(cacheDir, "openai-deprecations.json"),
    JSON.stringify({
      checked_at: new Date(day1 - 25 * 3600_000).toISOString(),
      failed_at: null,
      unreadable: false,
      rows: [{ model: "gpt-4o-transcribe", shutdown: "2027-02-26", replacement: "gpt-transcribe", notice: "2026-08-26" }],
      notified: { "gpt-4o-transcribe@2027-02-26": new Date(day1).toISOString() },
    }),
  );
  vi.stubGlobal("fetch", async (url) => {
    if (String(url) === DEPRECATIONS_URL) return new Response(extendedMd, { status: 200 });
    return new Response(JSON.stringify({ claudeCodeVersion: "2.1.326" }), { status: 200 });
  });
  const extendedOut = await checkAgentUpdates({
    hook: true,
    start: root,
    now: day1 + 60_000,
    codexPath: null,
    agyTested: null,
    openaiModels: ["gpt-4o-transcribe"],
  });
  assert.ok(extendedOut);
  assert.match(JSON.parse(extendedOut).hookSpecificOutput.additionalContext, /2027-06-01 に止まります/);

  // 既存 CLI（Codex）と OpenAI 停止日が同時に該当すると、フック・1 行出力の両方に両方が出る
  const bothRoot = setupSdkRoot();
  const codex = path.join(bothRoot, "Caskroom", "codex", "0.169.0", "bin", "codex");
  mkdirSync(path.dirname(codex), { recursive: true });
  writeFileSync(codex, "#!/bin/sh\necho 'codex-cli 0.169.0'\n");
  chmodSync(codex, 0o755);
  vi.stubGlobal("fetch", async (url) => {
    if (String(url) === DEPRECATIONS_URL) return new Response(SAMPLE_DEPRECATIONS_MD, { status: 200 });
    const body = String(url).includes("formulae.brew.sh") ? { version: "0.170.0" } : { claudeCodeVersion: "2.1.326" };
    return new Response(JSON.stringify(body), { status: 200 });
  });
  const combinedHook = await checkAgentUpdates({
    hook: true,
    start: bothRoot,
    now: day1,
    codexPath: codex,
    agyTested: null,
    openaiModels: ["gpt-4o-transcribe"],
  });
  const combinedCtx = JSON.parse(combinedHook).hookSpecificOutput.additionalContext;
  assert.match(combinedCtx, /Codex に新しい版.*\nOpenAI の文字起こしのモデル `gpt-4o-transcribe` は 2027-02-26/);
  const combinedLines = await checkAgentUpdates({
    hook: false,
    start: bothRoot,
    now: day1 + 60_000,
    codexPath: codex,
    agyTested: null,
    openaiModels: ["gpt-4o-transcribe"],
  });
  assert.match(combinedLines, /Codex 0\.170\.0 が出ています.*\n`gpt-4o-transcribe`（OpenAI の文字起こし）は 2027-02-26/);
});
