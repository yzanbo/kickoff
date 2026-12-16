// SubagentSteps の中身が空のときの案内文が、実行中→入れ子→通常完了の順に判定されることを確かめる
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";
import type { SubagentEntry } from "@shared/chat/subagents";
import type { ProviderId } from "@shared/settings/types";
import type { RenderScope } from "@/features/chat/ui";
import { subagentTree } from "@/features/subagents/ui/model/subagentTree";
import { SubagentSteps } from "./subagentBody";
import type { SubagentsView } from "./subagentsContext";

const baseView = (provider: ProviderId, busy: boolean, entries: readonly SubagentEntry[]): SubagentsView => ({
  chatId: 1,
  projectId: 1,
  worktree: null,
  provider,
  rel: (s) => s,
  busy,
  events: [],
  loaded: [],
  tailStart: 0,
  hasEarlier: false,
  tree: subagentTree(entries),
  hues: new Map(),
  waiting: new Set(),
  askers: new Map(),
});

const renderEmpty = (entry: SubagentEntry, provider: ProviderId): string => {
  const view = baseView(provider, entry.status === "running", [entry]);
  const renderScope: RenderScope = (_events, _scope, _active, empty) => empty;
  return renderToStaticMarkup(createElement(SubagentSteps, { entry, view, steps: { events: [], scope: [entry.key] }, renderScope }));
};

test("SubagentSteps: 空文言は実行中を最優先にし、終了後のみ入れ子の非対応案内・通常記録なし案内を出す", () => {
  const runningNested: SubagentEntry = { key: "gc-1", parentKey: "p1", description: "孫", status: "running" };
  const runningHtml = renderEmpty(runningNested, "gemini");
  assert.match(runningHtml, /まだ動きがありません…/);
  assert.doesNotMatch(runningHtml, /送ってこないため出せません/);

  const completedNested: SubagentEntry = { key: "gc-2", parentKey: "p1", description: "孫", status: "completed" };
  assert.match(renderEmpty(completedNested, "claude"), /Claude Code が送ってこないため出せません/);

  const completedTop: SubagentEntry = { key: "top-1", description: "子", status: "completed" };
  assert.match(renderEmpty(completedTop, "gemini"), /このサブエージェントの中身は記録されていません/);
});
