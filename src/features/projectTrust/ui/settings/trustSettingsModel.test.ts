import assert from "node:assert/strict";
import { test } from "vitest";
import { claudeMcp, decision, foundConfig } from "@shared/projectTrust/testing";
import type { ProjectTrust } from "@shared/projectTrust/types";
import { trustSettingsOf, trustSettingsRequest } from "./trustSettingsModel";

const trustOf = (trust: ProjectTrust["trust"], mcps: ProjectTrust["mcps"] = []): ProjectTrust => ({ project_id: 1, trust, decided_at: trust ? "2026-01-01T00:00:00.000Z" : null, mcps });

test("状態とボタン: 未確認は置き場があれば信頼する・しない、なければ聞かずに使えると書いてボタンなし。信頼済みは取り消す、信頼していないは信頼する", () => {
  const withPlace = foundConfig({ places: [".mcp.json"], mcps: [claudeMcp("db")] });
  const unconfirmed = trustSettingsOf(trustOf(null), withPlace);
  assert.equal(unconfirmed.state, "未確認");
  assert.deepEqual(unconfirmed.actions, ["trust", "distrust"]);
  const empty = trustSettingsOf(trustOf(null), foundConfig());
  assert.deepEqual(empty.actions, []);
  assert.match(empty.note, /聞かずに AI を使えます/);
  assert.deepEqual([trustSettingsOf(trustOf("trusted"), withPlace), trustSettingsOf(trustOf("untrusted"), withPlace)].map((v) => [v.state, v.actions]), [
    ["信頼済み", ["revoke"]],
    ["信頼していない", ["trust"]],
  ]);
});

test("MCP の行: 信頼しているときはまだ答えていないものを先に、覚えた答えはファイルと名前の順に。いまの設定にないものは present が false で AI も分からない", () => {
  const found = foundConfig({ places: [".mcp.json", ".codex"], mcps: [claudeMcp("web"), claudeMcp("db"), claudeMcp("x", { file: ".codex/config.toml", provider: "codex" })] });
  const view = trustSettingsOf(trustOf("trusted", [decision(claudeMcp("web"), "skip"), decision(claudeMcp("gone")), decision(claudeMcp("db"))]), found);
  assert.deepEqual(
    view.mcps.map((m) => [m.file, m.name, m.answer, m.present, m.ai]),
    [
      [".codex/config.toml", "x", null, true, "Codex"],
      [".mcp.json", "db", "use", true, "Claude Code"],
      [".mcp.json", "gone", "use", false, null],
      [".mcp.json", "web", "skip", true, "Claude Code"],
    ],
  );
  // 信頼を取り消したあとは、覚えた答えだけを並べる（信頼し直したときに使う）
  const revoked = trustSettingsOf(trustOf("untrusted", [decision(claudeMcp("web"), "skip")]), found);
  assert.deepEqual(revoked.mcps.map((m) => [m.name, m.answer]), [["web", "skip"]]);
});

test("送るもの: 信頼するは見つけた MCP を使うと覚え、信頼しない・取り消すは信頼していないにする", () => {
  const found = foundConfig({ places: [".mcp.json"], mcps: [claudeMcp("db"), claudeMcp("db")] });
  assert.deepEqual(trustSettingsRequest("trust", found), { kind: "decide", body: { trust: "trusted", mcps: [{ file: ".mcp.json", name: "db" }] } });
  assert.deepEqual(trustSettingsRequest("revoke", found), { kind: "decide", body: { trust: "untrusted", mcps: [] } });
  assert.deepEqual(trustSettingsRequest("distrust", found), trustSettingsRequest("revoke", found));
});
