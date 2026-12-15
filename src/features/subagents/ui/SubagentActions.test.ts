// サブエージェントの操作（SubagentActions）が SendMessage 対応 AI だけに「止める」「再開」を出し、他 AI で誤って出さないことを確かめる
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";
import type { SubagentEntry } from "@shared/chat/subagents";
import { SubagentActions } from "./SubagentActions";

const stalledEntry = (status: SubagentEntry["status"]): SubagentEntry => ({
  key: "tu-1",
  description: "調査",
  status,
  agentId: "th-1",
  lastActivityAt: "2020-01-01T00:00:00.000Z",
});

test("SubagentActions: Codex・Antigravity に agentId があっても「止める」「再開」を出さない（Claude Code だけ出す）", () => {
  const runningHtml = (provider: "claude" | "codex" | "gemini") =>
    renderToStaticMarkup(createElement(SubagentActions, { chatId: 1, provider, entry: stalledEntry("running"), busy: true }));
  assert.match(runningHtml("claude"), /止める/);
  assert.equal(runningHtml("codex"), "");
  assert.equal(runningHtml("gemini"), "");

  const stoppedHtml = (provider: "claude" | "codex" | "gemini") =>
    renderToStaticMarkup(createElement(SubagentActions, { chatId: 1, provider, entry: stalledEntry("stopped"), busy: false }));
  assert.match(stoppedHtml("claude"), /再開.*やり直す/);
  assert.doesNotMatch(stoppedHtml("codex"), /再開/);
  assert.match(stoppedHtml("codex"), /やり直す/);
  assert.doesNotMatch(stoppedHtml("gemini"), /再開/);
  assert.match(stoppedHtml("gemini"), /やり直す/);
});
