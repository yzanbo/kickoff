import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { WorktreeBaseChoices } from "@shared/foundation/worktreeBase";
import { setAskHost } from "@/foundation/ui/kit/ask";
import { writeSetting } from "@/foundation/ui/storage";
import { answerChoices, answerConfirm } from "@/foundation/ui/testing/askHost";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { worktreeSources, type WorktreeSource } from "@/foundation/ui/workplace/worktreesStore";
import { storage } from "@/features/chat/ui/storage";
import { loadActiveChats } from "@/features/chat/ui/testing";
import { BUSY_WORKPLACE_ACTIONS, checkBusyWorkplace, confirmBusyWorkplace } from "./busyWorkplace";

installMemoryStorage();

const PROJECT = 1;
const setAction = (action: (typeof BUSY_WORKPLACE_ACTIONS)[number]) => writeSetting(storage.settings.busyWorkplaceAction, action);

test("confirmBusyWorkplace: ほかのチャットが作業中のときだけ［このまま送る］を聞く。既定が「このまま送る」なら聞かず、「新しいワークツリーで始める」でも替えずに聞く", async () => {
  await loadActiveChats([
    makeChat(1, { project_id: PROJECT, worktree_path: "/wt/run", status: "running" }),
    makeChat(2, { project_id: PROJECT, worktree_path: "/wt/idle", status: "completed" }),
  ]);

  // 作業中でない・自分だけが作業中なら聞かない
  const quiet = answerConfirm(null);
  assert.equal(await confirmBusyWorkplace(PROJECT, "/wt/idle"), true);
  assert.equal(await confirmBusyWorkplace(PROJECT, "/wt/run", { except: 1 }), true);
  setAction("here");
  assert.equal(await confirmBusyWorkplace(PROJECT, "/wt/run"), true);
  assert.equal(quiet.length, 0);

  for (const action of ["ask", "worktree"] as const) {
    setAction(action);
    const asked = answerConfirm(false);
    assert.equal(await confirmBusyWorkplace(PROJECT, "/wt/run"), true, action);
    const req = asked[0];
    assert.equal(req?.kind, "confirm");
    if (req?.kind === "confirm") {
      assert.equal(req.confirmLabel, "このまま送る");
      // 既定を変えるチェックは出さない
      assert.equal(req.checks, undefined);
    }
    answerConfirm(null);
    assert.equal(await confirmBusyWorkplace(PROJECT, "/wt/run"), false, action);
  }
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
  const bases = vi.fn(async (_projectId: number, _from: string | null): Promise<WorktreeBaseChoices> => ({ refs: ["refs/heads/main", "refs/heads/task/0136"], initial: { kind: "branch", ref: "refs/heads/task/0136" }, in_use: [] }));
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
