import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import type { WorktreeBaseChoices } from "@shared/foundation/worktreeBase";
import { setAskHost, type AskRequest } from "@/foundation/ui/kit/ask";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { askNewWorktree } from "./newWorktreeAsk";
import { worktreeSources, type WorktreeSource } from "./worktreesStore";

/** 元の一覧の答えを差し替え、聞いた作業場所を返す */
function stubBases(bases: () => Promise<WorktreeBaseChoices>) {
  const ask = vi.fn((_projectId: number, _from: string | null) => bases());
  useTestContributions([worktreeSources.item({ bases: ask } as unknown as WorktreeSource)]);
  return ask;
}

/** 出たダイアログに answer で答える */
function answerWith(answer: (req: AskRequest) => void): AskRequest[] {
  const asked: AskRequest[] = [];
  setAskHost((req) => {
    asked.push(req);
    answer(req);
  });
  onTestFinished(() => setAskHost(undefined));
  return asked;
}

test("渡した作業場所のはじめの元を選んでおき、選んだ元を返す。もうあるブランチの名前なら「取り出す」を返す", async () => {
  const bases = stubBases(async () => ({ refs: ["refs/heads/main", "refs/heads/base"], initial: { kind: "branch", ref: "refs/heads/main" }, in_use: ["refs/heads/main"], planned: [] }));
  let typed = "feat/x";
  const asked = answerWith((req) => req.kind === "prompt" && req.resolve(typed, [], "refs/heads/base"));
  assert.deepEqual(await askNewWorktree(1, { from: "/wt", onExisting: "refuse" }), { branch: "feat/x", base: { kind: "branch", ref: "refs/heads/base" } });
  assert.deepEqual(bases.mock.calls, [[1, "/wt"]]);
  const [req] = asked;
  assert.ok(req?.kind === "prompt" && req.select);
  assert.equal(req.select.initial, "refs/heads/main");
  assert.equal(req.select.stateFor?.("base").blocked, true);
  typed = "base";
  assert.deepEqual(await askNewWorktree(1, { from: null, onExisting: "checkout" }), { branch: "base", base: { kind: "checkout" } });
});

test("はじめの名前が手元のブランチと重なれば、空いている名前に替える", async () => {
  stubBases(async () => ({ refs: ["refs/heads/main", "refs/heads/task/0139", "refs/remotes/origin/feat/y"], initial: { kind: "branch", ref: "refs/heads/main" }, in_use: [], planned: [] }));
  const asked = answerWith((req) => req.kind === "prompt" && req.resolve(null, [], ""));
  for (const initial of ["task/0139", "feat/y", undefined]) await askNewWorktree(1, { from: null, initial, onExisting: "checkout" });
  assert.deepEqual(asked.map((req) => req.kind === "prompt" && req.initial), ["task/0139-2", "feat/y", undefined]);
});

test("やめたら null。まだコミットがなく選ぶものもなければ、元の欄を出さない", async () => {
  stubBases(async () => ({ refs: [], initial: null, in_use: [], planned: [] }));
  const asked = answerWith((req) => req.kind === "prompt" && req.resolve(null, [], ""));
  assert.equal(await askNewWorktree(1, { from: null, onExisting: "checkout" }), null);
  assert.ok(asked[0]?.kind === "prompt" && asked[0].select === undefined);
});

test("元の一覧を読めなければ、名前を聞かずに知らせる", async () => {
  stubBases(() => Promise.reject(new Error("読めない")));
  const asked = answerWith((req) => req.kind === "confirm" && req.resolve(true, [], ""));
  assert.equal(await askNewWorktree(1, { from: null, onExisting: "checkout" }), null);
  assert.deepEqual(asked.map((r) => [r.kind, r.message]), [["confirm", "読めない"]]);
});
