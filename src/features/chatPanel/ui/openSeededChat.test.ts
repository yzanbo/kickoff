import assert from "node:assert/strict";
import { test, vi } from "vitest";
import type { WorktreeBase } from "@shared/foundation/worktreeBase";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { configureRouter } from "@/foundation/ui/navigation/router";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { panelStateOf } from "@/features/panel/ui";
import { draftOfPanelTab } from "./drafts/panelDrafts";
import { openSeededChat, seededChatMessage } from "./openSeededChat";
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

test("別ウィンドウの「AI に渡す」: その場では開かずメインのウィンドウに頼み、頼んだ中身から、選んだ元の下書きを開ける", () => {
  useChatPanelTestStore();
  useTestContributions([popoutKinds.item({ kind: "sidebar", fields: {}, label: "", Page: () => null })]);
  const focusMain = vi.fn(async () => {});
  vi.stubGlobal("window", { kickoff: { windows: { focusMain } } });
  vi.stubGlobal("location", { hash: "#/popout/sidebar" });
  const base: WorktreeBase = { kind: "branch", ref: "refs/heads/base" };
  const place = { kind: "new", branch: "feat/x", base } as const;
  const seed = { text: "直して", group: 4, task: { number: 126, name: "一覧の直し" } };
  openSeededChat(8, place, seed);
  assert.deepEqual([panelStateOf("kanban:8").tabs.length, focusMain.mock.calls.length], [0, 1]);

  // ウィンドウをまたぐと写しになる
  const message = structuredClone(seededChatMessage(8, place, seed));
  vi.stubGlobal("location", { hash: "" });
  openSeededChat(message.projectId, message.place, message);
  const [tab] = panelStateOf("kanban:8").tabs;
  const draft = draftOfPanelTab("", { kind: "new", key: tab.key });
  assert.deepEqual([draft?.text, draft?.newWorktree, draft?.group, draft?.task], ["直して", { branch: "feat/x", base }, 4, seed.task]);
});
