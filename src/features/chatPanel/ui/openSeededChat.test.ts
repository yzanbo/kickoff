import assert from "node:assert/strict";
import { test, vi } from "vitest";
import type { WorktreeBase } from "@shared/foundation/worktreeBase";
import { configureRouter } from "@/foundation/ui/navigation/router";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { panelStateOf } from "@/features/panel/ui";
import { draftOfPanelTab } from "./drafts/panelDrafts";
import { openSeededChat } from "./openSeededChat";
import { useChatPanelTestStore } from "./testing";

installMemoryStorage();
// タブを開くとその画面へ移るので、知っている画面を入れておく（本物は app/renderer/registry.ts が入れる）
configureRouter({ projectViews: ["board"], defaultView: "board", allViews: ["projects"], defaultAllView: "projects" });

test("「AI に渡す」: 新しいワークツリーを選んだら、名前と元を下書きに入れて開く", () => {
  // メインのウィンドウ（別ウィンドウなら、メインのウィンドウに頼むだけになる）
  vi.stubGlobal("location", { hash: "" });
  useChatPanelTestStore();
  const base: WorktreeBase = { kind: "branch", ref: "refs/heads/base" };
  openSeededChat(7, { kind: "new", branch: "feat/x", base }, { text: "直して" });
  const [tab] = panelStateOf("kanban:7").tabs;
  const draft = draftOfPanelTab("", { kind: "new", key: tab.key });
  assert.deepEqual([draft?.projectId, draft?.text, draft?.newWorktree], [7, "直して", { branch: "feat/x", base }]);
});
