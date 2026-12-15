import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, vi } from "vitest";
import { tempDir } from "../src/foundation/core/testing/tempDir.ts";
import { checkAgentUpdates, hookContext, hookOutput, needsFetch, readAgyTestedVersion, shouldNotify } from "./check-agent-updates.mjs";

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
  assert.match(out.hookSpecificOutput.additionalContext, /2\.1\.322 → 最新 2\.1\.323.*npm install.*npm run probe:mcp -- claude.*claude\/wire\.ts.*TESTED_VERSION/);
  assert.match(out.hookSpecificOutput.additionalContext, /Codex に新しい版.*0\.169\.0 → 最新 0\.170\.0.*brew upgrade --cask codex.*npm run probe:mcp -- codex.*codex\/protocol\.ts.*TESTED_VERSION/);
  assert.match(out.hookSpecificOutput.additionalContext, /agy）に.*確かめた 1\.5\.24 → 最新 1\.5\.25.*npm run probe:mcp -- agy.*gemini\/provider\.ts.*TESTED_VERSION/);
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
  const out = await checkAgentUpdates({ hook: true, start: root, now, codexPath: codex });
  assert.ok(out);
  const context = JSON.parse(out).hookSpecificOutput.additionalContext;
  assert.match(context, /Codex に新しい版.*0\.169\.0 → 最新 0\.170\.0/);
  assert.doesNotMatch(context, /Claude Code/);
  assert.ok(asked.includes("https://formulae.brew.sh/api/cask/codex.json"));
  // 同じ日の 2 回目のフックは黙る（ターミナルの 1 行は出す）
  assert.equal(await checkAgentUpdates({ hook: true, start: root, now: now + 60_000, codexPath: codex }), null);
  assert.match(await checkAgentUpdates({ start: root, now: now + 60_000, codexPath: codex }), /Codex 0\.170\.0 が出ています（いま 0\.169\.0）/);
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
  const out = await checkAgentUpdates({ hook: true, start: root, now, codexPath: null, agyPath: agy, agyTested: "1.5.24" });
  assert.ok(out);
  const context = JSON.parse(out).hookSpecificOutput.additionalContext;
  assert.match(context, /agy）に、Kickoff で確かめた版より新しい版.*確かめた 1\.5\.24 → 最新 1\.5\.25.*brew upgrade --cask antigravity-cli.*TESTED_VERSION を直す/);
  assert.ok(asked.includes("https://formulae.brew.sh/api/cask/antigravity-cli.json"));
  // 確かめた版が最新なら黙る。ターミナルの 1 行は確かめた版と比べる
  assert.equal(await checkAgentUpdates({ start: root, now: now + 60_000, codexPath: null, agyPath: agy, agyTested: "1.5.25" }), null);
  assert.match(await checkAgentUpdates({ start: root, now: now + 60_000, codexPath: null, agyPath: null, agyTested: "1.5.24" }), /Antigravity CLI（agy）1\.5\.25 が出ています（Kickoff で確かめたのは 1\.5\.24）.*brew upgrade --cask antigravity-cli/);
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
