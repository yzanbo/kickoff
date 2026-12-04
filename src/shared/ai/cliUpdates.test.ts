import assert from "node:assert/strict";
import { test } from "vitest";
import { cliInstallOf, cliLatestOf, compareVersions, isNewer, parseCliVersion } from "./cliUpdates";

test("版の比べ方: 数字の段ごとに比べる（文字の順ではない）", () => {
  assert.ok(compareVersions("0.170.0", "0.169.0") > 0);
  assert.ok(compareVersions("0.99.0", "0.169.0") < 0);
  assert.equal(compareVersions("2.1.326", "2.1.326"), 0);
  assert.ok(compareVersions("2.1.326.1", "2.1.326") > 0);
});

test("Codex の入れ方: 実体のパスで Homebrew の cask・npm を見分け、分からなければ null", () => {
  assert.equal(cliInstallOf("codex", "/opt/homebrew/Caskroom/codex/0.169.0/bin/codex")?.command, "brew upgrade --cask codex");
  assert.equal(cliInstallOf("codex", "/Users/a/.volta/tools/image/packages/@openai/codex/lib/node_modules/@openai/codex/bin/codex.js")?.command, "npm install -g @openai/codex@latest");
  assert.equal(cliInstallOf("codex", "/usr/local/bin/codex"), null);
});

test("agy の入れ方: Homebrew の cask（起動の包みも Caskroom の中）は brew で上げ、ほかは agy update で上げる（聞く先がないので知らせない）", () => {
  const brew = cliInstallOf("agy", "/opt/homebrew/Caskroom/antigravity-cli/1.5.24,5270640559783936/.homebrew-command-wrappers/agy");
  assert.deepEqual(brew && { id: brew.id, command: brew.command, latestUrl: brew.latestUrl }, {
    id: "brew_cask",
    command: "brew upgrade --cask antigravity-cli",
    latestUrl: "https://formulae.brew.sh/api/cask/antigravity-cli.json",
  });
  const self = cliInstallOf("agy", "/Users/a/.local/bin/agy");
  assert.equal(self?.command, "agy update");
  assert.equal(self?.latestUrl, null);
});

test("CLI の版: --version の出力と、聞いた先ごとの答えから読む（cask の , の後ろは版に入れない）", () => {
  assert.equal(parseCliVersion("codex-cli 0.169.0\n"), "0.169.0");
  assert.equal(parseCliVersion("WARNING: something\ncodex-cli 0.170.0-alpha.1"), "0.170.0-alpha.1");
  assert.equal(parseCliVersion("1.5.24\n"), "1.5.24");
  assert.equal(parseCliVersion("codex"), null);
  assert.equal(cliLatestOf({ version: "0.170.0" }), "0.170.0");
  assert.equal(cliLatestOf({ version: "1.5.25,5270640559783936" }), "1.5.25");
  assert.equal(cliLatestOf({ version: "latest" }), null);
  assert.equal(cliLatestOf(null), null);
});

test("新しい版があるか: どちらかが読めなければ知らせない", () => {
  assert.equal(isNewer("0.170.0", "0.169.0"), true);
  assert.equal(isNewer("0.169.0", "0.169.0"), false);
  assert.equal(isNewer(null, "0.169.0"), false);
  assert.equal(isNewer("0.170.0", null), false);
});
