import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { configureRouter } from "@/foundation/ui/navigation/router";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { panelStateOf } from "@/features/panel/ui";
import { draftOfPanelTab } from "./drafts/panelDrafts";
import { newChatTarget } from "./openTargets";
import { useChatPanelTestStore } from "./testing";

installMemoryStorage();
// タブを開くとその画面へ移るので、知っている画面を入れておく（本物は app/renderer/registry.ts が入れる）
configureRouter({ projectViews: ["board"], defaultView: "board", allViews: ["projects"], defaultAllView: "projects" });

test("新しいチャットを始める行き先: 始めるグループ・作業場所は URL に入れて、その画面で始める", () => {
  const location = { hash: "" };
  vi.stubGlobal("location", location);
  assert.equal(newChatTarget.open({ kind: "newChat", projectId: 7, groupId: 4, worktree: "/wt/a" }, {}), true);
  assert.equal(location.hash, "#/projects/7/new?group=4&worktree=%2Fwt%2Fa");
});

test("新しいチャットを始める行き先: つなぐタスクがあれば、そのタスク・グループ・作業場所を入れた下書きを開く（送ったらつながる）", () => {
  vi.stubGlobal("location", { hash: "" });
  useChatPanelTestStore();
  const task = { number: 126, name: "一覧の直し" };
  assert.equal(newChatTarget.open({ kind: "newChat", projectId: 7, groupId: 4, worktree: "/wt/a", task }, {}), true);
  assert.equal(newChatTarget.open({ kind: "newChat", projectId: 8, task }, {}), true);
  const drafts = [7, 8].map((projectId) => {
    const [tab] = panelStateOf(`kanban:${projectId}`).tabs;
    const draft = draftOfPanelTab("", { kind: "new", key: tab.key });
    return [draft?.projectId, draft?.group, draft?.worktree, draft?.task, draft?.seed];
  });
  assert.deepEqual(drafts, [
    [7, 4, "/wt/a", task, undefined],
    [8, undefined, undefined, task, undefined],
  ]);
});
