import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { WorktreeBaseChoices } from "@shared/foundation/worktreeBase";
import { setAskHost } from "@/foundation/ui/kit/ask";
import { writeSetting } from "@/foundation/ui/storage";
import { answerChoices } from "@/foundation/ui/testing/askHost";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { worktreeSources, type WorktreeSource } from "@/foundation/ui/workplace/worktreesStore";
import { storage } from "@/features/chat/ui/storage";
import { loadActiveChats } from "@/features/chat/ui/testing";
import { BUSY_WORKPLACE_ACTIONS, checkBusyWorkplace } from "./busyWorkplace";
import { busyNamesAt } from "./useBusyPlaces";

installMemoryStorage();

const PROJECT = 1;
const setAction = (action: (typeof BUSY_WORKPLACE_ACTIONS)[number]) => writeSetting(storage.settings.busyWorkplaceAction, action);

test("busyNamesAt: その場所で作業中のほかのチャットの名前だけを返す", () => {
  const chats = [
    makeChat(1, { title: "いまのチャット", worktree_path: "/wt/run", status: "running" }),
    makeChat(2, { title: "となり", worktree_path: "/wt/run", status: "running" }),
    makeChat(3, { title: "止まっている", worktree_path: "/wt/run", status: "completed" }),
    makeChat(4, { title: "本体", status: "running" }),
  ];
  assert.deepEqual(busyNamesAt(chats, "/wt/run", 1), ["「となり」"]);
  assert.deepEqual(busyNamesAt(chats, null), ["「本体」"]);
  assert.deepEqual(busyNamesAt(chats, "/wt/idle"), []);
});

test("checkBusyWorkplace: 作業中でなければ聞かずに「このまま」、毎回聞くなら選ばせ、やめたら null", async () => {
  await loadActiveChats([makeChat(3, { project_id: PROJECT, worktree_path: "/wt/busy", status: "running" })]);
  setAction("ask");
  const asked = answerChoices("here", null);
  assert.equal(await checkBusyWorkplace(PROJECT, "/wt/none", { onExisting: "checkout" }), "here");
  assert.equal(asked.length, 0);
  assert.equal(await checkBusyWorkplace(PROJECT, "/wt/busy", { onExisting: "checkout" }), "here");
  assert.equal(await checkBusyWorkplace(PROJECT, "/wt/busy", { onExisting: "checkout" }), null);
  assert.equal(asked.length, 2);
});

test("checkBusyWorkplace: 新しいワークツリーで始めるなら、送ろうとした場所のブランチをはじめの元にして、名前と元を聞く（既定がそれでも、元は聞く）", async () => {
  await loadActiveChats([makeChat(4, { project_id: PROJECT, worktree_path: "/wt/0136", status: "running" })]);
  setAction("worktree");
  const bases = vi.fn(async (_projectId: number, _from: string | null): Promise<WorktreeBaseChoices> => ({ refs: ["refs/heads/main", "refs/heads/task/0136"], initial: { kind: "branch", ref: "refs/heads/task/0136" }, in_use: [], planned: [] }));
  useTestContributions([worktreeSources.item({ bases } as unknown as WorktreeSource)]);
  const names: (string | undefined)[] = [];
  setAskHost((req) => {
    if (req.kind !== "prompt") return;
    names.push(req.initial);
    req.resolve("task/0137", [], req.select?.initial ?? "");
  });
  onTestFinished(() => setAskHost(undefined));
  assert.deepEqual(await checkBusyWorkplace(PROJECT, "/wt/0136", { initialBranch: "task/0137", onExisting: "refuse" }), {
    branch: "task/0137",
    base: { kind: "branch", ref: "refs/heads/task/0136" },
  });
  assert.deepEqual(bases.mock.calls, [[PROJECT, "/wt/0136"]]);
  assert.deepEqual(names, ["task/0137"]);
});
