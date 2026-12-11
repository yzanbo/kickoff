import assert from "node:assert/strict";
import { test } from "vitest";
import { actionLabel, bannerActions, bannerText, blockReason, mcpNames, trustRequestOf } from "./banner";
import { claudeMcp, foundConfig } from "./testing";

const found = foundConfig({ places: [".mcp.json"], mcps: [claudeMcp("db"), claudeMcp("web"), claudeMcp("db", { file: ".claude/settings.json" })] });

test("帯の文: 信頼の帯は見つけたものの要約と MCP の名前（同じ名前は 1 つ）・まだ動かしていない旨", () => {
  const text = bannerText({ kind: "ask" }, found, "Claude Code");
  assert.equal(text.title, "このプロジェクトには AI の設定があります（MCP サーバー 3 つ）");
  assert.equal(text.mcps, "MCP サーバー: db・web");
  assert.match(text.note ?? "", /まだ動かしていない/);
  // MCP がなければ MCP の行と注意を出さない
  const hooksOnly = bannerText({ kind: "ask" }, foundConfig({ places: [".claude"] }), "Claude Code");
  assert.equal(hooksOnly.mcps, null);
  assert.doesNotMatch(hooksOnly.note ?? "", /まだ動かしていない/);
});

test("帯の文: 増えた MCP・止めて始めた・使わないにした MCP（AI の名前を入れる）", () => {
  const mcps = [claudeMcp("db")];
  assert.equal(bannerText({ kind: "new_mcps", mcps, started: false }, found, "Claude Code").title, "このプロジェクトの MCP が増えました（db）");
  assert.equal(bannerText({ kind: "new_mcps", mcps, started: true }, found, "Claude Code").title, "増えた MCP（db）を止めて始めました");
  assert.equal(bannerText({ kind: "skipped_mcps", mcps }, found, "Gemini").title, "使わないにした MCP（db）があるので、この作業場所では Gemini を使えません");
  assert.equal(mcpNames([]), "");
});

test("帯のボタンと送れない理由: 止めて始めた MCP の帯だけは送れる", () => {
  assert.deepEqual(bannerActions({ kind: "ask" }), ["trust", "distrust"]);
  assert.deepEqual(bannerActions({ kind: "untrusted" }), ["trust"]);
  assert.equal(actionLabel("use", { kind: "skipped_mcps", mcps: [] }), "使うに変える");
  assert.equal(actionLabel("skip", { kind: "new_mcps", mcps: [], started: false }), "使わない");
  assert.equal(blockReason(null, "Claude Code"), undefined);
  assert.match(blockReason({ kind: "ask" }, "Claude Code") ?? "", /決めるまで/);
  assert.equal(blockReason({ kind: "new_mcps", mcps: [], started: true }, "Claude Code"), undefined);
  assert.match(blockReason({ kind: "skipped_mcps", mcps: [] }, "Gemini") ?? "", /Gemini を使えません/);
});

test("押したボタンで送るもの: 信頼すると見つけた MCP を全部覚え、増えた MCP には帯に並べたものに同じ答え", () => {
  assert.deepEqual(trustRequestOf("trust", { kind: "ask" }, found), {
    kind: "decide",
    body: { trust: "trusted", mcps: [{ file: ".mcp.json", name: "db" }, { file: ".mcp.json", name: "web" }, { file: ".claude/settings.json", name: "db" }] },
  });
  assert.deepEqual(trustRequestOf("distrust", { kind: "ask" }, found), { kind: "decide", body: { trust: "untrusted", mcps: [] } });
  assert.deepEqual(trustRequestOf("skip", { kind: "new_mcps", mcps: [claudeMcp("web")], started: false }, found), { kind: "answer", answers: [{ file: ".mcp.json", name: "web", answer: "skip" }] });
});
